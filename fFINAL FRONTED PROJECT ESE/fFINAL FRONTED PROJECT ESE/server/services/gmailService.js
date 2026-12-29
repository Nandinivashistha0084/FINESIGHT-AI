import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { pool } from '../db/pool.js';
import { decryptSecret, encryptSecret } from '../utils/crypto.js';
import { badRequest, cleanUuid, httpError, notFound } from '../utils/http.js';
import { todayInTimeZone } from '../utils/dates.js';
import {
  isLikelyFinancialEmail,
  normalizeEmailText,
  parseFinancialEmail,
} from './emailParser.js';
import { getDemoEmails } from './demoMailbox.js';
import { categoriseWithAI, isGeminiConfigured } from './aiService.js';
import { resolveGeminiKey } from './aiKeyService.js';
import { createNotification, refreshAlerts } from './notificationService.js';
import { getFinanceSnapshot } from './financeData.js';
import { recordBillPayment, recordInvoicePayment } from './businessService.js';
import { mapFinancialEmail } from '../utils/serializers.js';
import { categoriesFor, isKnownCategory } from '../finance/constants.js';

const GMAIL_SCOPES = [
  'openid',
  'email',
  'https://www.googleapis.com/auth/gmail.readonly',
].join(' ');

// Only inbox messages that look financially relevant are fetched and parsed.
const GMAIL_QUERY = 'newer_than:30d (debited OR credited OR "payment successful" OR "payment received" OR "transaction alert" OR "order confirmed" OR invoice OR receipt OR refund OR subscription) -category:promotions -category:social';

const inr = value => `₹${Math.round(Number(value) || 0).toLocaleString('en-IN')}`;

export function isGmailConfigured() {
  return Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
}

export function isPubSubConfigured() {
  return Boolean(process.env.GMAIL_PUBSUB_TOPIC);
}

function appUrl() {
  return (process.env.APP_URL || `http://localhost:${process.env.PORT || 3000}`).replace(/\/$/, '');
}

function redirectUri() {
  return process.env.GOOGLE_OAUTH_REDIRECT_URI || `${appUrl()}/api/oauth/gmail/callback`;
}

/** The sample mailbox is an opt-in offline sandbox; set DEMO_MAILBOX_ENABLED=false to hide it. */
export function isDemoMailboxEnabled() {
  return process.env.DEMO_MAILBOX_ENABLED !== 'false';
}

export async function getGmailStatus(userId, mode) {
  const result = await pool.query(
    `SELECT gmail_email, auto_sync, last_sync_at, last_error, watch_expiration, connected_at, scope
     FROM fs_gmail_connections WHERE user_id = $1 AND mode = $2`,
    [userId, mode]
  );
  const row = result.rows[0];
  return {
    configured: isGmailConfigured(),
    pubsubConfigured: isPubSubConfigured(),
    connected: Boolean(row),
    email: row?.gmail_email || null,
    autoSync: row ? Boolean(row.auto_sync) : false,
    lastSyncAt: row?.last_sync_at || null,
    lastError: row?.last_error || null,
    watchExpiration: row?.watch_expiration || null,
    connectedAt: row?.connected_at || null,
    scope: row?.scope || '',
    redirectUri: redirectUri(),
    demoAvailable: true,
    demoMailboxEnabled: isDemoMailboxEnabled(),
  };
}

export function buildGmailAuthUrl(userId, mode) {
  if (!isGmailConfigured()) {
    throw httpError(503, 'Gmail integration is not configured on this server yet. Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET to .env and restart.');
  }
  const state = jwt.sign(
    { sub: userId, mode, purpose: 'gmail_connect' },
    process.env.JWT_SECRET,
    { expiresIn: '10m', algorithm: 'HS256' }
  );
  const params = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID,
    redirect_uri: redirectUri(),
    response_type: 'code',
    scope: GMAIL_SCOPES,
    access_type: 'offline',
    prompt: 'consent',
    include_granted_scopes: 'true',
    state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

async function exchangeCode(code) {
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: process.env.GOOGLE_CLIENT_ID,
      client_secret: process.env.GOOGLE_CLIENT_SECRET,
      redirect_uri: redirectUri(),
      grant_type: 'authorization_code',
    }),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw httpError(400, payload.error_description || 'Google rejected the authorization code. Please try connecting again.');
  }
  return payload;
}

async function gmailApi(path, accessToken, { method = 'GET', body } = {}) {
  const response = await fetch(`https://gmail.googleapis.com/gmail/v1/${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  if (!response.ok) {
    const payload = await response.json().catch(() => ({}));
    const message = payload?.error?.message || `Gmail API request failed (${response.status}).`;
    const error = httpError(response.status === 401 ? 401 : 502, message);
    throw error;
  }
  return response.json();
}

async function getAccessToken(userId, mode) {
  const result = await pool.query(
    'SELECT * FROM fs_gmail_connections WHERE user_id = $1 AND mode = $2',
    [userId, mode]
  );
  const connection = result.rows[0];
  if (!connection) throw notFound('Gmail is not connected for this workspace.');
  if (!isGmailConfigured()) throw httpError(503, 'Gmail integration is not configured on this server.');

  let refreshToken;
  try {
    refreshToken = decryptSecret(connection.encrypted_refresh_token);
  } catch {
    await pool.query("UPDATE fs_gmail_connections SET last_error = $1, updated_at = NOW() WHERE user_id = $2 AND mode = $3", ['Stored Gmail token could not be decrypted. Reconnect Gmail.', userId, mode]);
    throw httpError(409, 'Stored Gmail authorization is unreadable. Please reconnect Gmail.');
  }

  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: process.env.GOOGLE_CLIENT_ID,
      client_secret: process.env.GOOGLE_CLIENT_SECRET,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    }),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || !payload.access_token) {
    const expired = payload.error === 'invalid_grant';
    const message = expired
      ? 'Google authorization expired or was revoked. Please reconnect Gmail.'
      : (payload.error_description || 'Could not refresh Google access.');
    await pool.query('UPDATE fs_gmail_connections SET last_error = $1, updated_at = NOW() WHERE user_id = $2 AND mode = $3', [message.slice(0, 500), userId, mode]);
    throw httpError(expired ? 409 : 502, message);
  }
  const expiresAt = new Date(Date.now() + Number(payload.expires_in || 3600) * 1000);
  await pool.query(
    `UPDATE fs_gmail_connections
     SET encrypted_access_token = $1, access_token_expires_at = $2, updated_at = NOW()
     WHERE user_id = $3 AND mode = $4`,
    [encryptSecret(payload.access_token), expiresAt, userId, mode]
  );
  return payload.access_token;
}

async function registerWatch(userId, mode, accessToken) {
  const topicName = process.env.GMAIL_PUBSUB_TOPIC;
  if (!topicName) return null;
  try {
    const watch = await gmailApi('users/me/watch', accessToken, {
      method: 'POST',
      body: { topicName, labelIds: ['INBOX'] },
    });
    const expiration = watch.expiration ? new Date(Number(watch.expiration)) : null;
    await pool.query(
      `UPDATE fs_gmail_connections
       SET history_id = COALESCE($1, history_id), watch_expiration = $2, last_error = NULL, updated_at = NOW()
       WHERE user_id = $3 AND mode = $4`,
      [watch.historyId || null, expiration, userId, mode]
    );
    return { historyId: watch.historyId || null, expiration };
  } catch (error) {
    await pool.query(
      'UPDATE fs_gmail_connections SET last_error = $1, updated_at = NOW() WHERE user_id = $2 AND mode = $3',
      [`Mailbox watch could not be registered: ${error.message}`.slice(0, 500), userId, mode]
    ).catch(() => {});
    console.error('Gmail watch registration failed:', error.message);
    return null;
  }
}

export async function handleGmailCallback({ code, state, error: oauthError }) {
  if (oauthError) throw badRequest('Google consent was cancelled or denied.');
  if (!code || !state) throw badRequest('Google did not return an authorization code.');
  if (!isGmailConfigured()) throw httpError(503, 'Gmail integration is not configured.');

  let decoded;
  try {
    decoded = jwt.verify(state, process.env.JWT_SECRET, { algorithms: ['HS256'] });
  } catch {
    throw badRequest('This Google sign-in link expired. Return to FinSight and connect Gmail again.');
  }
  if (decoded.purpose !== 'gmail_connect' || !['personal', 'business'].includes(decoded.mode)) {
    throw badRequest('Invalid Google sign-in state.');
  }
  const userId = cleanUuid(decoded.sub, 'Account');
  const mode = decoded.mode;

  const tokens = await exchangeCode(code);
  if (!tokens.refresh_token) {
    throw badRequest('Google did not return offline access. Remove FinSight from your Google permissions and connect again.');
  }
  // Google's granular consent lets a user untick individual permissions. Without
  // gmail.readonly the connection would "succeed" and then every Sync would fail,
  // so refuse to store it and tell the user exactly what to fix.
  const grantedScopes = String(tokens.scope || '').split(/\s+/).filter(Boolean);
  if (!grantedScopes.includes('https://www.googleapis.com/auth/gmail.readonly')) {
    throw badRequest('Gmail permission was not granted. Connect Gmail again and tick the Gmail read-only checkbox on Google\'s consent screen before clicking Continue.');
  }

  let profile = null;
  try {
    profile = await gmailApi('users/me/profile', tokens.access_token);
  } catch {
    profile = null;
  }
  let gmailEmail = profile?.emailAddress || '';
  if (!gmailEmail) {
    try {
      const response = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
        headers: { Authorization: `Bearer ${tokens.access_token}` },
      });
      if (response.ok) gmailEmail = (await response.json()).email || '';
    } catch {
      gmailEmail = '';
    }
  }
  if (!gmailEmail) throw httpError(502, 'Could not read the connected Google account email.');

  const expiresAt = new Date(Date.now() + Number(tokens.expires_in || 3600) * 1000);
  await pool.query(
    `INSERT INTO fs_gmail_connections
       (user_id, mode, gmail_email, encrypted_refresh_token, encrypted_access_token, access_token_expires_at,
        scope, history_id, watch_expiration, auto_sync, last_error, connected_at, updated_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,NULL,TRUE,NULL,NOW(),NOW())
     ON CONFLICT (user_id, mode) DO UPDATE SET
       gmail_email = EXCLUDED.gmail_email,
       encrypted_refresh_token = EXCLUDED.encrypted_refresh_token,
       encrypted_access_token = EXCLUDED.encrypted_access_token,
       access_token_expires_at = EXCLUDED.access_token_expires_at,
       scope = EXCLUDED.scope,
       history_id = EXCLUDED.history_id,
       watch_expiration = NULL,
       auto_sync = TRUE,
       last_error = NULL,
       connected_at = NOW(),
       updated_at = NOW()`,
    [
      userId,
      mode,
      gmailEmail.toLowerCase(),
      encryptSecret(tokens.refresh_token),
      encryptSecret(tokens.access_token),
      expiresAt,
      tokens.scope || GMAIL_SCOPES,
      profile?.historyId || null,
    ]
  );

  await registerWatch(userId, mode, tokens.access_token);
  return { userId, mode, email: gmailEmail };
}

function decodeBase64Url(data) {
  try {
    return Buffer.from(data, 'base64url').toString('utf8');
  } catch {
    return '';
  }
}

function findBodyPart(part, mimeType) {
  if (!part) return '';
  if (part.mimeType === mimeType && part.body?.data) return decodeBase64Url(part.body.data);
  for (const child of part.parts || []) {
    const found = findBodyPart(child, mimeType);
    if (found) return found;
  }
  return '';
}

function extractGmailBody(payload) {
  if (!payload) return '';
  let body = findBodyPart(payload, 'text/plain');
  if (!body) body = findBodyPart(payload, 'text/html');
  if (!body && payload.body?.data) body = decodeBase64Url(payload.body.data);
  // Limit body size before parsing; only extracted facts are stored.
  return body.slice(0, 20000);
}

function headerValue(payload, name) {
  return (payload?.headers || []).find(header => header.name.toLowerCase() === name.toLowerCase())?.value || '';
}

function gmailMessageToEmail(message) {
  const payload = message.payload || {};
  const receivedMs = Number(message.internalDate);
  const receivedAt = Number.isFinite(receivedMs) && receivedMs > 0
    ? new Date(receivedMs).toISOString()
    : new Date(headerValue(payload, 'Date') || Date.now()).toISOString();
  return {
    id: String(message.id),
    from: headerValue(payload, 'From').slice(0, 250),
    subject: headerValue(payload, 'Subject').slice(0, 250),
    body: extractGmailBody(payload),
    receivedAt,
  };
}

async function fetchGmailEmails(accessToken, maxResults = 25) {
  const query = encodeURIComponent(GMAIL_QUERY);
  const list = await gmailApi(
    `users/me/messages?maxResults=${maxResults}&q=${query}`,
    accessToken
  );
  const ids = (list.messages || []).map(item => item.id).slice(0, maxResults);
  const emails = [];
  for (const id of ids) {
    try {
      const message = await gmailApi(`users/me/messages/${encodeURIComponent(id)}?format=full`, accessToken);
      emails.push(gmailMessageToEmail(message));
    } catch (error) {
      console.error(`Could not read Gmail message ${id}:`, error.message);
    }
  }
  return emails;
}

async function isDuplicateTransaction({ userId, mode, parsed }) {
  if (parsed.reference) {
    const byReference = await pool.query(
      `SELECT id FROM fs_transactions
       WHERE user_id = $1 AND mode = $2 AND type = $3 AND amount = $4 AND reference = $5
       LIMIT 1`,
      [userId, mode, parsed.txnType, parsed.amount, parsed.reference]
    );
    if (byReference.rowCount) return { id: byReference.rows[0].id, reason: 'same payment reference' };
  }
  if (parsed.merchant) {
    const fallback = await pool.query(
      `SELECT id FROM fs_transactions
       WHERE user_id = $1 AND mode = $2 AND type = $3 AND amount = $4 AND date = $5
         AND source IN ('gmail', 'demo_mail') AND LOWER(description) = LOWER($6)
       LIMIT 1`,
      [userId, mode, parsed.txnType, parsed.amount, parsed.date, parsed.merchant]
    );
    if (fallback.rowCount) return { id: fallback.rows[0].id, reason: 'same merchant, amount and date' };
  }
  return null;
}

function matchOpenDocument({ parsed, email, rows, numberField, partyNameField, kind }) {
  const haystack = normalizeEmailText(`${email.subject || ''} ${email.body || ''}`).toLowerCase();
  const reference = String(parsed.reference || '').toUpperCase();
  const openRows = rows.filter(row => row.remainingAmount > 0);
  let best = null;

  for (const row of openRows) {
    let score = 0;
    const reasons = [];
    const number = String(row[numberField] || '').toUpperCase();
    const partyName = String(row[partyNameField] || '').toLowerCase();
    const documentMentioned = (reference && reference === number) || (number && haystack.includes(number.toLowerCase()));
    if (documentMentioned) {
      score += 60;
      reasons.push(`mentions ${row[numberField]}`);
    }
    const partyMentioned = (partyName.length >= 4 && haystack.includes(partyName))
      || (row.clientCompany && haystack.includes(String(row.clientCompany).toLowerCase()))
      || (row.vendorName && haystack.includes(String(row.vendorName).toLowerCase()));
    if (partyMentioned) {
      score += 25;
      reasons.push(`matches ${kind === 'invoice' ? 'client' : 'vendor'} ${row[partyNameField]}`);
    }
    if (parsed.amount !== null && Math.abs(parsed.amount - row.remainingAmount) < 0.01) {
      score += 15;
      reasons.push('amount equals the remaining balance');
      if (openRows.length === 1 && !documentMentioned && !partyMentioned) {
        score += 20;
        reasons.push('it is the only open document with this exact balance');
      }
    } else if (parsed.amount !== null && parsed.amount < row.remainingAmount) {
      score += 5;
    }

    if (score >= 50 && (!best || score > best.score)) {
      best = { row, score, reasons };
    }
  }

  if (!best) return null;
  return {
    kind,
    [`${kind}Id`]: best.row.id,
    number: best.row[numberField],
    partyId: best.row[kind === 'invoice' ? 'clientId' : 'vendorId'],
    partyName: best.row[partyNameField],
    remainingAmount: best.row.remainingAmount,
    confidence: Math.min(97, 55 + Math.round(best.score / 2)),
    reason: best.reasons.join(', '),
  };
}

function invoiceReferenceLike(reference) {
  return Boolean(reference && /^INV[-/ ]?\d/i.test(String(reference)));
}

/** Find an invoice number mentioned in the email body, e.g. "against invoice INV-2026-004". */
function mentionedInvoice(email) {
  const text = normalizeEmailText(`${email.subject || ''} ${email.body || ''}`);
  const direct = text.match(/\b(INV[-/ ]?\d[A-Z0-9]*(?:[-/][A-Z0-9]+)*)\b/i);
  if (direct) return direct[1].toUpperCase();
  return null;
}

function parseCategory(mode, type, category) {
  if (category && isKnownCategory(mode, type, category)) return category;
  if (category) return category;
  return type === 'income'
    ? (mode === 'business' ? 'Other Income' : 'Other Income')
    : (mode === 'business' ? 'Other Expense' : 'Other');
}

async function createImportedTransaction({
  userId,
  mode,
  provider,
  parsed,
  emailRowId,
  email,
  category,
}) {
  const id = crypto.randomUUID();
  const source = provider === 'demo' ? 'demo_mail' : 'gmail';
  const description = (parsed.merchant || (parsed.txnType === 'income' ? 'Income received' : 'Imported payment')).slice(0, 200);
  const result = await pool.query(
    `INSERT INTO fs_transactions
       (id, user_id, mode, type, amount, category, description, date, payment_method, reference, notes, source, source_ref)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
     ON CONFLICT (user_id, source_ref) WHERE source_ref IS NOT NULL DO NOTHING
     RETURNING id`,
    [
      id,
      userId,
      mode,
      parsed.txnType,
      parsed.amount,
      parseCategory(mode, parsed.txnType, category),
      description,
      parsed.date,
      parsed.paymentMethod || 'Other',
      parsed.reference || null,
      `Detected from ${provider === 'gmail' ? 'Gmail' : 'sample mailbox'}: ${(email.subject || '').slice(0, 160)}`,
      source,
      `mail:${emailRowId}`,
    ]
  );
  return result.rows[0]?.id || null;
}

async function insertFinancialEmail(client, row) {
  const result = await client.query(
    `INSERT INTO fs_financial_emails
       (id, user_id, mode, provider, message_id, sender, subject, body_snippet, received_at,
        status_label, txn_type, amount, txn_date, merchant, payment_method, reference, category,
        confidence, decision, reason, duplicate_of, transaction_id, suggested_match)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23)
     RETURNING *`,
    [
      row.id, row.userId, row.mode, row.provider, row.messageId, row.sender, row.subject,
      row.snippet, row.receivedAt, row.statusLabel, row.txnType, row.amount, row.txnDate,
      row.merchant, row.paymentMethod, row.reference, row.category, row.confidence,
      row.decision, row.reason.slice(0, 300), row.duplicateOf, row.transactionId,
      row.suggestedMatch ? JSON.stringify(row.suggestedMatch) : null,
    ]
  );
  return result.rows[0];
}

async function processEmails(userId, mode, provider, emails) {
  const summary = {
    provider,
    fetched: emails.length,
    processed: 0,
    autoImported: 0,
    needsReview: 0,
    duplicates: 0,
    ignored: 0,
    alreadyProcessed: 0,
    skippedUnrelated: 0,
    imported: [],
  };

  const messageIds = emails.map(email => String(email.id));
  const existing = messageIds.length
    ? await pool.query(
      `SELECT message_id FROM fs_financial_emails
       WHERE user_id = $1 AND mode = $2 AND provider = $3 AND message_id = ANY($4::text[])`,
      [userId, mode, provider, messageIds]
    )
    : { rows: [] };
  const existingIds = new Set(existing.rows.map(row => row.message_id));
  let finance = mode === 'business' ? (await getFinanceSnapshot(userId, 'business')).finance : null;
  // The user's own Gemini key (if saved) or the server `.env` key; blank means
  // Gmail import simply keeps the rule-based categories.
  const aiKey = await resolveGeminiKey(userId).catch(() => '');

  for (const email of emails) {
    const messageId = String(email.id);
    if (existingIds.has(messageId)) {
      summary.alreadyProcessed += 1;
      continue;
    }
    if (!isLikelyFinancialEmail(email)) {
      summary.skippedUnrelated += 1;
      continue;
    }

    const receivedDate = email.receivedAt ? new Date(email.receivedAt) : new Date();
    const receivedAt = Number.isNaN(receivedDate.getTime()) ? new Date() : receivedDate;
    const emailDate = todayInTimeZone(process.env.APP_TIME_ZONE || 'Asia/Kolkata', receivedAt);
    const parsed = parseFinancialEmail(email, { mode, today: emailDate });

    let category = parsed.category;
    const genericCategory = ['Other', 'Other Expense', 'Other Income'].includes(category);
    if (genericCategory && parsed.amount !== null && parsed.txnType && isGeminiConfigured(aiKey) && ['success', 'received'].includes(parsed.statusLabel)) {
      const aiCategory = await categoriseWithAI({
        mode,
        type: parsed.txnType,
        merchant: parsed.merchant || '',
        description: `${parsed.subject} ${parsed.snippet}`,
        apiKey: aiKey,
      });
      if (aiCategory) category = aiCategory;
    }

    const emailRowId = crypto.randomUUID();
    const confirmedStatus = ['success', 'received'].includes(parsed.statusLabel);
    let decision = 'ignored';
    let reason = parsed.reason;
    let transactionId = null;
    let duplicateOf = null;
    let suggestedMatch = null;

    if (!confirmedStatus) {
      decision = 'ignored';
      const labels = {
        failed: 'Failed payments are not imported. No money moved.',
        pending: 'Payment is still pending. FinSight only imports confirmed payments.',
        initiated: 'Payment was only initiated, not confirmed.',
        request: 'A payment request is not a transaction.',
        invoice: 'An invoice or bill document is not proof of payment. Record it from Payables if you owe it.',
      };
      reason = labels[parsed.statusLabel] || parsed.reason;
    } else if (parsed.amount === null || !parsed.txnType) {
      decision = 'needs_review';
      reason = parsed.amount === null
        ? 'Payment looks confirmed, but the amount could not be extracted reliably.'
        : 'Payment looks confirmed, but income/expense direction is unclear.';
    } else {
      const duplicate = await isDuplicateTransaction({ userId, mode, parsed });
      if (duplicate) {
        decision = 'duplicate';
        duplicateOf = duplicate.id;
        reason = `Possible duplicate (${duplicate.reason}). The original transaction was kept.`;
      } else if (mode === 'business') {
        if (parsed.txnType === 'income') {
          const match = matchOpenDocument({
            parsed,
            email,
            rows: finance.invoiceRows,
            numberField: 'invoiceNumber',
            partyNameField: 'clientName',
            kind: 'invoice',
          });
          if (match) {
            decision = 'needs_review';
            suggestedMatch = match;
            reason = `Possible client payment for ${match.number} (${match.reason}). Confirm before marking the invoice paid.`;
          } else if (invoiceReferenceLike(parsed.reference) || mentionedInvoice(email)) {
            const mentioned = mentionedInvoice(email) || String(parsed.reference).toUpperCase();
            decision = 'needs_review';
            suggestedMatch = {
              kind: 'invoice',
              invoiceId: null,
              number: mentioned,
              reason: `Email mentions invoice ${mentioned}, but no matching open invoice was found.`,
            };
            reason = `Mentions invoice ${mentioned}, but no matching open invoice exists. Confirm as income or ignore.`;
          } else if (parsed.confidence >= 70) {
            decision = 'auto_imported';
          } else {
            decision = 'needs_review';
            reason = 'Payment looks confirmed, but details are not clear enough for automatic import.';
          }
        } else {
          const match = matchOpenDocument({
            parsed,
            email,
            rows: finance.billRows,
            numberField: 'billNumber',
            partyNameField: 'vendorName',
            kind: 'vendor_bill',
          });
          if (match) {
            decision = 'needs_review';
            suggestedMatch = match;
            reason = `Possible payment for vendor bill ${match.number} (${match.reason}). Confirm before marking the bill paid.`;
          } else if (parsed.confidence >= 70) {
            decision = 'auto_imported';
          } else {
            decision = 'needs_review';
            reason = 'Payment looks confirmed, but details are not clear enough for automatic import.';
          }
        }
      } else if (parsed.confidence >= 70) {
        decision = 'auto_imported';
      } else {
        decision = 'needs_review';
        reason = 'Payment looks confirmed, but details are not clear enough for automatic import.';
      }
    }

    if (decision === 'auto_imported') {
      transactionId = await createImportedTransaction({
        userId,
        mode,
        provider,
        parsed,
        emailRowId,
        email,
        category,
      });
      if (!transactionId) {
        decision = 'duplicate';
        duplicateOf = null;
        reason = 'This email was already imported as a transaction.';
      } else {
        summary.autoImported += 1;
        summary.imported.push({
          id: transactionId,
          type: parsed.txnType,
          amount: parsed.amount,
          category: parseCategory(mode, parsed.txnType, category),
          merchant: parsed.merchant,
        });
      }
    }

    const row = await insertFinancialEmail(pool, {
      id: emailRowId,
      userId,
      mode,
      provider,
      messageId,
      sender: (email.from || '').slice(0, 240),
      subject: parsed.subject,
      snippet: parsed.snippet,
      receivedAt,
      statusLabel: parsed.statusLabel,
      txnType: parsed.txnType,
      amount: parsed.amount,
      txnDate: parsed.amount !== null ? parsed.date : null,
      merchant: parsed.merchant,
      paymentMethod: parsed.paymentMethod,
      reference: parsed.reference,
      category: category || null,
      confidence: parsed.confidence,
      decision,
      reason,
      duplicateOf,
      transactionId,
      suggestedMatch,
    });
    existingIds.add(messageId);
    summary.processed += 1;
    if (decision === 'needs_review') summary.needsReview += 1;
    if (decision === 'duplicate') summary.duplicates += 1;
    if (decision === 'ignored') summary.ignored += 1;

    if (decision === 'auto_imported') {
      await createNotification({
        userId,
        mode,
        type: 'gmail_import',
        severity: 'info',
        title: provider === 'gmail' ? 'Transaction imported from Gmail' : 'Sample mailbox: transaction imported',
        message: `${parsed.txnType === 'income' ? 'Income' : 'Expense'} of ${inr(parsed.amount)} · ${parsed.merchant || category || 'Imported transaction'} (${row.category || 'Other'}).`,
        dedupeKey: `gmail:${provider}:${emailRowId}`,
      }).catch(error => console.error('Gmail import notification failed:', error.message));
    } else if (decision === 'needs_review') {
      await createNotification({
        userId,
        mode,
        type: 'gmail_review',
        severity: 'warning',
        title: 'Payment needs review',
        message: parsed.amount !== null
          ? `${parsed.merchant || 'A payment'} of ${inr(parsed.amount)} needs your confirmation. Open Gmail Sync to review it.`
          : `${parsed.merchant || 'A payment email'} looks financial but needs your review. Open Gmail Sync to confirm or ignore it.`,
        dedupeKey: `gmail:${provider}:${emailRowId}`,
      }).catch(error => console.error('Gmail review notification failed:', error.message));
    }
  }

  if (summary.processed > 0) {
    await refreshAlerts(userId, mode).catch(() => {});
  }
  return summary;
}

export async function syncGmail(userId, mode) {
  if (!isGmailConfigured()) {
    throw httpError(503, 'Gmail integration is not configured on this server.');
  }
  let accessToken;
  try {
    accessToken = await getAccessToken(userId, mode);
    const emails = await fetchGmailEmails(accessToken);
    const summary = await processEmails(userId, mode, 'gmail', emails);
    await pool.query(
      'UPDATE fs_gmail_connections SET last_sync_at = NOW(), last_error = NULL, updated_at = NOW() WHERE user_id = $1 AND mode = $2',
      [userId, mode]
    );
    return summary;
  } catch (error) {
    await pool.query(
      'UPDATE fs_gmail_connections SET last_error = $1, updated_at = NOW() WHERE user_id = $2 AND mode = $3',
      [String(error.message || 'Gmail sync failed.').slice(0, 500), userId, mode]
    ).catch(() => {});
    throw error;
  }
}

export async function syncDemoMailbox(userId, mode) {
  const emails = getDemoEmails(mode);
  const summary = await processEmails(userId, mode, 'demo', emails);
  summary.demo = true;
  return summary;
}

export async function resolveFinancialEmail({
  userId,
  mode,
  emailId,
  action,
  invoiceId = null,
  billId = null,
  category = null,
  txnType = null,
}) {
  const id = cleanUuid(emailId, 'Email record');
  if (!['confirm', 'ignore'].includes(action)) throw badRequest('Review action must be confirm or ignore.');
  const result = await pool.query(
    'SELECT * FROM fs_financial_emails WHERE id = $1 AND user_id = $2 AND mode = $3',
    [id, userId, mode]
  );
  const row = result.rows[0];
  if (!row) throw notFound('Email record not found.');
  if (row.decision !== 'needs_review') throw badRequest('This email has already been reviewed.');

  if (action === 'ignore') {
    const updated = await pool.query(
      `UPDATE fs_financial_emails
       SET decision = 'ignored', reason = $1
       WHERE id = $2 AND user_id = $3 RETURNING *`,
      [`Ignored by user. ${row.reason || ''}`.slice(0, 300), id, userId]
    );
    return { email: mapFinancialEmail(updated.rows[0]), ignored: true };
  }

  const amount = Number(row.amount);
  if (!Number.isFinite(amount) || amount <= 0) {
    throw badRequest('This email does not contain a reliable amount, so it cannot be confirmed as a transaction. Choose Ignore instead.');
  }

  const suggested = row.suggested_match || {};
  const resolvedInvoiceId = invoiceId ? cleanUuid(invoiceId, 'Invoice') : (suggested.invoiceId || null);
  const resolvedBillId = billId ? cleanUuid(billId, 'Vendor bill') : (suggested.billId || null);
  if (resolvedInvoiceId && resolvedBillId) throw badRequest('Choose either an invoice or a vendor bill, not both.');
  if ((resolvedInvoiceId || resolvedBillId) && mode !== 'business') {
    throw badRequest('Invoices and vendor bills are only available in Business Mode.');
  }

  const source = row.provider === 'demo' ? 'demo_mail' : 'gmail';
  const sourceRef = `mail:${id}`;
  const paymentDate = row.txn_date || todayInTimeZone();
  const finalType = resolvedInvoiceId ? 'income' : resolvedBillId ? 'expense' : (txnType || row.txn_type || 'expense');
  if (!['income', 'expense'].includes(finalType)) throw badRequest('Transaction type must be income or expense.');
  if (!['success', 'received'].includes(row.status_label)) {
    throw badRequest('Only confirmed payments can be imported. Ignore pending, failed or request emails.');
  }

  let transactionId;
  let matchedDocument = null;

  if (resolvedInvoiceId) {
    const payment = await recordInvoicePayment({
      userId,
      invoiceId: resolvedInvoiceId,
      amount,
      paymentDate,
      method: row.payment_method || 'Bank Transfer',
      reference: row.reference || null,
      notes: `Confirmed from ${row.provider === 'gmail' ? 'Gmail' : 'sample mailbox'}: ${row.subject}`.slice(0, 400),
      source,
      sourceRef,
    });
    transactionId = payment.transactionId;
    matchedDocument = { kind: 'invoice', id: resolvedInvoiceId, number: payment.invoiceNumber };
  } else if (resolvedBillId) {
    const payment = await recordBillPayment({
      userId,
      billId: resolvedBillId,
      amount,
      paymentDate,
      method: row.payment_method || 'Bank Transfer',
      reference: row.reference || null,
      notes: `Confirmed from ${row.provider === 'gmail' ? 'Gmail' : 'sample mailbox'}: ${row.subject}`.slice(0, 400),
      source,
      sourceRef,
    });
    transactionId = payment.transactionId;
    matchedDocument = { kind: 'vendor_bill', id: resolvedBillId, number: payment.billNumber };
  } else {
    const finalCategory = parseCategory(mode, finalType, category || row.category);
    if (category && !isKnownCategory(mode, finalType, category)) {
      throw badRequest('Choose a valid category for this transaction.');
    }
    transactionId = crypto.randomUUID();
    const inserted = await pool.query(
      `INSERT INTO fs_transactions
         (id, user_id, mode, type, amount, category, description, date, payment_method, reference, notes, source, source_ref)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
       ON CONFLICT (user_id, source_ref) WHERE source_ref IS NOT NULL DO NOTHING
       RETURNING id`,
      [
        transactionId,
        userId,
        mode,
        finalType,
        amount,
        finalCategory,
        (row.merchant || row.subject || 'Reviewed email transaction').slice(0, 200),
        paymentDate,
        row.payment_method || 'Other',
        row.reference || null,
        `Confirmed from ${row.provider === 'gmail' ? 'Gmail' : 'sample mailbox'} review: ${row.subject}`.slice(0, 400),
        source,
        sourceRef,
      ]
    );
    if (!inserted.rowCount) throw badRequest('This email payment was already imported.');
  }

  const updated = await pool.query(
    `UPDATE fs_financial_emails
     SET decision = 'confirmed', transaction_id = $1, txn_type = $2,
         category = $3, reason = $4
     WHERE id = $5 AND user_id = $6 RETURNING *`,
    [
      transactionId,
      finalType,
      matchedDocument?.kind === 'invoice' ? 'Client Payments' : parseCategory(mode, finalType, category || row.category),
      matchedDocument
        ? `Confirmed by user and matched to ${matchedDocument.kind === 'invoice' ? 'invoice' : 'vendor bill'} ${matchedDocument.number}.`
        : 'Confirmed by user as a ledger transaction.',
      id,
      userId,
    ]
  );

  await refreshAlerts(userId, mode).catch(() => {});
  return {
    email: mapFinancialEmail(updated.rows[0]),
    transactionId,
    matchedDocument,
  };
}

export async function disconnectGmail({ userId, mode, deleteData = false, deleteImported = false }) {
  const result = await pool.query(
    'SELECT encrypted_refresh_token FROM fs_gmail_connections WHERE user_id = $1 AND mode = $2',
    [userId, mode]
  );
  if (result.rows[0]) {
    try {
      const refreshToken = decryptSecret(result.rows[0].encrypted_refresh_token);
      await fetch('https://oauth2.googleapis.com/revoke', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ token: refreshToken }),
      }).catch(() => {});
    } catch {
      // Even if the token cannot be revoked, local disconnection must still work.
    }
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    let deletedMail = 0;
    let deletedTransactions = 0;
    await client.query('DELETE FROM fs_gmail_connections WHERE user_id = $1 AND mode = $2', [userId, mode]);
    if (deleteData) {
      const mailDelete = await client.query(
        "DELETE FROM fs_financial_emails WHERE user_id = $1 AND mode = $2 AND provider = 'gmail'",
        [userId, mode]
      );
      deletedMail = mailDelete.rowCount;
    }
    if (deleteImported) {
      const txDelete = await client.query(
        "DELETE FROM fs_transactions WHERE user_id = $1 AND mode = $2 AND source = 'gmail'",
        [userId, mode]
      );
      deletedTransactions = txDelete.rowCount;
    }
    await client.query('COMMIT');
    return { disconnected: true, deletedMail, deletedTransactions };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export async function handleGmailPush({ emailAddress, historyId }) {
  if (!emailAddress || !isGmailConfigured()) return { synced: 0 };
  const connections = await pool.query(
    'SELECT user_id, mode FROM fs_gmail_connections WHERE LOWER(gmail_email) = LOWER($1) AND auto_sync = TRUE',
    [String(emailAddress).trim()]
  );
  let synced = 0;
  for (const connection of connections.rows) {
    try {
      const summary = await syncGmail(connection.user_id, connection.mode);
      synced += 1;
      if (summary.processed > 0) {
        console.log(`Gmail push (history ${historyId || 'n/a'}) processed ${summary.processed} new message(s) for mode ${connection.mode}.`);
      }
    } catch (error) {
      console.error(`Gmail push sync failed for ${connection.mode}:`, error.message);
    }
  }
  return { synced };
}

export async function syncAllAutoUsers() {
  if (!isGmailConfigured()) return { synced: 0 };
  const connections = await pool.query('SELECT user_id, mode FROM fs_gmail_connections WHERE auto_sync = TRUE');
  let synced = 0;
  for (const connection of connections.rows) {
    try {
      await syncGmail(connection.user_id, connection.mode);
      synced += 1;
    } catch (error) {
      console.error(`Scheduled Gmail sync failed (${connection.mode}):`, error.message);
    }
  }
  return { synced };
}

/** Re-register Gmail Pub/Sub watches that are missing or expire within two days. */
export async function renewExpiringWatches() {
  if (!isGmailConfigured() || !isPubSubConfigured()) return { renewed: 0 };
  const connections = await pool.query(
    `SELECT user_id, mode FROM fs_gmail_connections
     WHERE auto_sync = TRUE AND (watch_expiration IS NULL OR watch_expiration < NOW() + INTERVAL '2 days')`
  );
  let renewed = 0;
  for (const connection of connections.rows) {
    try {
      const token = await getAccessToken(connection.user_id, connection.mode);
      const watch = await registerWatch(connection.user_id, connection.mode, token);
      if (watch) renewed += 1;
    } catch (error) {
      console.error(`Watch renewal failed (${connection.mode}):`, error.message);
    }
  }
  return { renewed };
}

export { GMAIL_QUERY };
