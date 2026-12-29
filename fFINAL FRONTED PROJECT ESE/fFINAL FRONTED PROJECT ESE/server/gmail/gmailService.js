/**
 * Gmail-based automatic transaction fetching.
 *
 * Indian banks email an alert for every card/UPI/NEFT transaction. This
 * service connects a user's Gmail (read-only OAuth consent), scans recent
 * inbox messages for those alerts, parses them into transactions and inserts
 * them. Only Gmail REST endpoints via fetch are used — no extra packages.
 *
 * Requires GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in .env and the OAuth
 * redirect URI http://<host>/api/oauth/callback registered in Google Cloud.
 */
import { pool } from '../db/pool.js';

const GMAIL_SCOPE = 'https://www.googleapis.com/auth/gmail.readonly';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const GMAIL_API = 'https://gmail.googleapis.com/gmail/v1/users/me';

export function isGmailConfigured() {
  return Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
}

function buildRedirectUri(req) {
  return `${req.protocol}://${req.get('host')}/api/oauth/callback`;
}

export function buildAuthUrl(req) {
  const params = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID,
    redirect_uri: buildRedirectUri(req),
    response_type: 'code',
    scope: GMAIL_SCOPE,
    access_type: 'offline',          // get a refresh token for background sync
    prompt: 'consent',
    include_granted_scopes: 'true',
  });
  return `${AUTH_URL}?${params.toString()}`;
}

export async function exchangeCodeForTokens(code, redirectUri) {
  const response = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: process.env.GOOGLE_CLIENT_ID,
      client_secret: process.env.GOOGLE_CLIENT_SECRET,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code',
    }),
  });
  const tokens = await response.json();
  if (!response.ok || !tokens.refresh_token) {
    throw new Error(tokens.error_description || tokens.error || 'Google authorization failed.');
  }
  return tokens;
}

async function getAccessToken(refreshToken) {
  const response = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      refresh_token: refreshToken,
      client_id: process.env.GOOGLE_CLIENT_ID,
      client_secret: process.env.GOOGLE_CLIENT_SECRET,
      grant_type: 'refresh_token',
    }),
  });
  const payload = await response.json();
  if (!response.ok) throw new Error(payload.error_description || 'Gmail token refresh failed.');
  return payload.access_token;
}

export async function getGmailProfile(accessToken) {
  const response = await fetch(`${GMAIL_API}/profile`, { headers: { Authorization: `Bearer ${accessToken}` } });
  if (!response.ok) throw new Error('Could not read the Gmail profile.');
  return response.json();
}

/* ------------------------------------------------------------------ */
/* Bank alert parsing                                                  */
/* ------------------------------------------------------------------ */

const AMOUNT_PATTERN = /(?:rs\.?|inr|₹)\s*([\d,]+(?:\.\d{1,2})?)/i;
const DEBIT_WORDS = /\b(debited|debit|spent|purchase|withdrawn|withdrawal|paid|payment|used your card|autopay|auto pay)\b/i;
const CREDIT_WORDS = /\b(credited|deposited|deposit|received|salary|refund|cashback|reversal)\b/i;
const IGNORE_WORDS = /\b(otp|one time password|verification|verify your|kyc|statement available|welcome|congratulations on your new card)\b/i;

function decodeBase64Url(data) {
  return Buffer.from(String(data).replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
}

function findHeaderValue(headers, name) {
  const header = headers.find(item => item.name.toLowerCase() === name.toLowerCase());
  return header ? header.value : '';
}

function extractBodyText(payload) {
  if (!payload) return '';
  if (payload.body?.data && (!payload.mimeType || payload.mimeType === 'text/plain')) {
    return decodeBase64Url(payload.body.data);
  }
  const parts = payload.parts || [];
  for (const part of parts) {
    if (part.mimeType === 'text/plain' && part.body?.data) return decodeBase64Url(part.body.data);
  }
  for (const part of parts) {
    if (part.mimeType === 'text/html' && part.body?.data) {
      return decodeBase64Url(part.body.data).replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ');
    }
  }
  if (payload.body?.data) return decodeBase64Url(payload.body.data);
  return '';
}

export function parseBankAlert(emailText) {
  if (IGNORE_WORDS.test(emailText)) return null;
  const amountMatch = emailText.match(AMOUNT_PATTERN);
  if (!amountMatch) return null;
  const amount = Number.parseFloat(amountMatch[1].replace(/,/g, ''));
  if (!(amount > 0)) return null;

  const isDebit = DEBIT_WORDS.test(emailText);
  const isCredit = CREDIT_WORDS.test(emailText);
  if (isDebit === isCredit) return null;
  const type = isDebit ? 'expense' : 'income';

  const upiMatch = emailText.match(/UPI\/[A-Z0-9]{2,}\/([A-Za-z0-9][A-Za-z0-9 &.'-]{1,30})/i) || emailText.match(/UPI\/(?!CR\b|DR\b|PAID\b|P2A\b|P2M\b)([A-Za-z0-9][A-Za-z0-9 &.'-]{2,30})/i);
  let description;
  if (upiMatch) {
    description = upiMatch[1].trim().replace(/\s+/g, ' ');
  } else {
    const merchantMatches = [...emailText.matchAll(/(?:\b(?:at|to|towards|for)\b)\s+([A-Za-z0-9][A-Za-z0-9 &.'\/-]{2,42}?)(?=\s+(?:on|dated|using|via|with|towards|toward|debited|credited)\b|\s*[.,;]|$)/gi)];
    const merchantCandidates = merchantMatches
      .map(match => match[1].trim().replace(/\s+/g, ' '))
      .filter(candidate => candidate && !/^(your|a\/c|account|card|the|my|no|this)\b/i.test(candidate));
    description = merchantCandidates[merchantCandidates.length - 1];
  }
  if (!description || /^(a\/c|account|card|your|the|upi|no)$/i.test(description)) {
    description = emailText.replace(/\s+/g, ' ').trim().slice(0, 100);
  }

  const text = emailText.toLowerCase();
  const paymentMethod = /upi/.test(text) ? 'UPI'
    : /atm|cash wdl/.test(text) ? 'Cash'
    : /credit card|\bcc\b/.test(text) ? 'Credit Card'
    : /debit card/.test(text) ? 'Debit Card'
    : /imps|neft|rtgs/.test(text) ? 'Bank Transfer'
    : 'Bank Transfer';

  return { amount, type, description: description.replace(/\s+/g, ' ').slice(0, 180), paymentMethod };
}

export function guessCategory(text) {
  const lower = text.toLowerCase();
  if (/salary|payroll|stipend|pension/.test(lower)) return 'Salary & Income';
  if (/interest|dividend|cashback|refund/.test(lower)) return 'Salary & Income';
  if (/swiggy|zomato|restaurant|cafe|coffee|domino|pizza|food/.test(lower)) return 'Food & Dining';
  if (/bigbasket|blinkit|zepto|grocer|dmart|instamart|jiomart/.test(lower)) return 'Groceries';
  if (/uber|ola|rapido|petrol|fuel|irctc|metro|fastag/.test(lower)) return 'Transportation';
  if (/netflix|spotify|bookmyshow|pvr|cinema|hotstar/.test(lower)) return 'Entertainment';
  if (/amazon|flipkart|myntra|ajio|zara|croma|meesho|nykaa/.test(lower)) return 'Shopping';
  if (/electricity|water bill|gas bill|billpay|recharge|airtel|jio|vodafone|broadband/.test(lower)) return 'Utilities';
  if (/pharmacy|apollo|hospital|clinic|gym|cult|pharmeasy|1mg/.test(lower)) return 'Health & Fitness';
  if (/rent|maintenance|society|landlord/.test(lower)) return 'Housing';
  if (/school|college|tuition|udemy|coursera|unacademy|fees/.test(lower)) return 'Education';
  if (/insurance|lic |policybazaar/.test(lower)) return 'Insurance';
  return 'Other';
}

/* ------------------------------------------------------------------ */
/* Sync                                                                */
/* ------------------------------------------------------------------ */

function dateKeyFromInternalDate(internalDate) {
  const date = new Date(Number(internalDate));
  const key = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return key.toISOString().slice(0, 10);
}

/**
 * Scan a connected user's Gmail for new bank alerts and insert them.
 * Returns { added, scanned }.
 */
export async function syncGmailForUser(userId) {
  const connection = await pool.query(
    'SELECT refresh_token, gmail_email FROM gmail_connections WHERE user_id = $1',
    [userId]
  );
  if (connection.rowCount === 0) throw new Error('Gmail is not connected for this account.');

  const accessToken = await getAccessToken(connection.rows[0].refresh_token);

  // Recent inbox messages; alerts usually arrive within minutes, so three
  // days of coverage with a small window is enough for each poll.
  const listResponse = await fetch(`${GMAIL_API}/messages?q=in:inbox newer_than:3d&maxResults=50`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!listResponse.ok) throw new Error('Gmail message list request failed.');
  const list = await listResponse.json();
  const messages = list.messages || [];
  if (messages.length === 0) {
    await pool.query('UPDATE gmail_connections SET last_synced_at = NOW() WHERE user_id = $1', [userId]);
    return { added: 0, scanned: 0 };
  }

  const recent = await pool.query(
    `SELECT date::text, amount, description FROM transactions
     WHERE user_id = $1 AND created_at > NOW() - INTERVAL '30 days'`,
    [userId]
  );
  const existingKeys = new Set(recent.rows.map(row =>
    `${row.date}|${Number(row.amount)}|${String(row.description).slice(0, 60)}`.toLowerCase()
  ));

  let added = 0;
  let scanned = 0;

  for (const message of messages) {
    const claim = await pool.query(
      'INSERT INTO processed_alerts (user_id, message_id) VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING message_id',
      [userId, message.id]
    );
    if (claim.rowCount === 0) continue; // already handled in an earlier sync

    try {
      const detailResponse = await fetch(`${GMAIL_API}/messages/${message.id}?format=full`, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (!detailResponse.ok) continue;
      const detail = await detailResponse.json();
      scanned += 1;

      const headers = detail.payload?.headers || [];
      const from = findHeaderValue(headers, 'From');
      const subject = findHeaderValue(headers, 'Subject');
      const body = extractBodyText(detail.payload);
      const emailText = `${subject}\n${body}`;

      const parsed = parseBankAlert(emailText);
      if (!parsed) continue;

      const date = dateKeyFromInternalDate(detail.internalDate);
      const key = `${date}|${parsed.amount}|${parsed.description.slice(0, 60)}`.toLowerCase();
      if (existingKeys.has(key)) continue;

      const category = guessCategory(`${parsed.description} ${emailText}`);
      await pool.query(
        `INSERT INTO transactions
           (user_id, description, amount, type, category, date, payment_method, notes, tags)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, '["auto-fetched"]'::jsonb)`,
        [userId, parsed.description, parsed.amount, parsed.type, category, date, parsed.paymentMethod, `Auto-fetched from Gmail (${from})`]
      );
      existingKeys.add(key);
      added += 1;
    } catch (error) {
      console.error('Gmail alert processing failed:', error.message);
    }
  }

  await pool.query('UPDATE gmail_connections SET last_synced_at = NOW() WHERE user_id = $1', [userId]);
  return { added, scanned };
}

/** Sync every account that opted into background auto-sync. */
export async function syncAllAutoUsers() {
  if (!isGmailConfigured()) return;
  const users = await pool.query('SELECT user_id FROM gmail_connections WHERE auto_sync = TRUE');
  for (const row of users.rows) {
    try {
      const result = await syncGmailForUser(row.user_id);
      if (result.added > 0) console.log(`Auto-fetch: added ${result.added} transaction(s) for user ${row.user_id}`);
    } catch (error) {
      console.error(`Auto-fetch sync failed for user ${row.user_id}:`, error.message);
    }
  }
}
