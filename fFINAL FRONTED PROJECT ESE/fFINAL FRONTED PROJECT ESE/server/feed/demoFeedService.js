/**
 * Demo bank-alert feed.
 *
 * Simulates a bank sending SMS/email transaction alerts so the automatic
 * import pipeline can be demonstrated end-to-end without any personal
 * accounts. Alerts are generated on a timer, stored as if they arrived,
 * and processed by the SAME parser, category guesser and deduplication
 * used by the real Gmail integration.
 *
 * Disabled automatically in production (NODE_ENV=production).
 */
import { pool } from '../db/pool.js';
import { parseBankAlert, guessCategory } from '../gmail/gmailService.js';

const CATEGORIES = [
  { merchant: 'SWIGGY', category: 'Food & Dining', min: 180, max: 850, weight: 14, method: 'UPI' },
  { merchant: 'ZOMATO', category: 'Food & Dining', min: 220, max: 1200, weight: 8, method: 'UPI' },
  { merchant: 'THIRD WAVE COFFEE', category: 'Food & Dining', min: 150, max: 480, weight: 5, method: 'UPI' },
  { merchant: 'BIGBASKET', category: 'Groceries', min: 400, max: 2600, weight: 8, method: 'UPI' },
  { merchant: 'BLINKIT', category: 'Groceries', min: 250, max: 1400, weight: 6, method: 'UPI' },
  { merchant: 'DMART', category: 'Groceries', min: 600, max: 3200, weight: 4, method: 'Debit Card' },
  { merchant: 'UBER INDIA', category: 'Transportation', min: 90, max: 620, weight: 8, method: 'UPI' },
  { merchant: 'INDIAN OIL', category: 'Transportation', min: 500, max: 2400, weight: 4, method: 'Credit Card' },
  { merchant: 'AMAZON INDIA', category: 'Shopping', min: 350, max: 3800, weight: 8, method: 'Credit Card' },
  { merchant: 'FLIPKART', category: 'Shopping', min: 450, max: 4200, weight: 4, method: 'Credit Card' },
  { merchant: 'MYNTRA', category: 'Shopping', min: 700, max: 3400, weight: 3, method: 'UPI' },
  { merchant: 'NETFLIX', category: 'Entertainment', min: 199, max: 649, weight: 3, method: 'Auto Pay' },
  { merchant: 'BOOKMYSHOW', category: 'Entertainment', min: 320, max: 1100, weight: 4, method: 'UPI' },
  { merchant: 'JIO RECHARGE', category: 'Utilities', min: 239, max: 799, weight: 5, method: 'UPI' },
  { merchant: 'BESCOM POWER BILL', category: 'Utilities', min: 500, max: 1900, weight: 3, method: 'Bank Transfer' },
  { merchant: 'APOLLO PHARMACY', category: 'Health & Fitness', min: 120, max: 1300, weight: 4, method: 'UPI' },
  { merchant: 'CULT FIT', category: 'Health & Fitness', min: 999, max: 1500, weight: 2, method: 'Auto Pay' },
  { merchant: 'CROMA', category: 'Shopping', min: 900, max: 5200, weight: 2, method: 'Credit Card' },
];

const INCOME_SOURCES = [
  { merchant: 'SALARY ACME TECHNOLOGIES', min: 64000, max: 66000, weight: 3 },
  { merchant: 'FREELANCE PROJECT PAYOUT', min: 3500, max: 14000, weight: 2 },
  { merchant: 'FD INTEREST CREDIT', min: 400, max: 1800, weight: 1 },
];

function pickWeighted(items) {
  const total = items.reduce((sum, item) => sum + item.weight, 0);
  let roll = Math.random() * total;
  for (const item of items) {
    roll -= item.weight;
    if (roll <= 0) return item;
  }
  return items[items.length - 1];
}

function randomAmount(min, max) {
  const value = min + Math.random() * (max - min);
  return Math.random() < 0.3 ? Math.round(value * 2) / 2 : Math.round(value);
}

function localDateKey(date) {
  const shifted = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return shifted.toISOString().slice(0, 10);
}

function formatShortDate(date) {
  const day = String(date.getDate()).padStart(2, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const year = String(date.getFullYear()).slice(2);
  return `${day}-${month}-${year}`;
}

/** Build a realistic bank alert text the same way real banks phrase them. */
function generateAlert() {
  const now = new Date();
  const roll = Math.random();

  if (roll < 0.08) {
    // Occasional income alert.
    const source = pickWeighted(INCOME_SOURCES);
    const amount = randomAmount(source.min, source.max);
    return {
      source: 'sms',
      sender: 'VD-SBIBNK',
      body: `INR ${amount.toLocaleString('en-IN')}.00 credited to your a/c XX9876 on ${formatShortDate(now)} towards ${source.merchant}`,
      expectedType: 'income',
      merchant: source.merchant,
    };
  }

  if (roll < 0.11) {
    // ATM cash withdrawal.
    const amount = randomAmount(500, 4000);
    return {
      source: 'sms',
      sender: 'DM-HDFCBK',
      body: `Rs.${amount.toLocaleString('en-IN')}.00 withdrawn at ATM MG ROAD on ${formatShortDate(now)} from a/c XX1234. Avail bal not updated.`,
      expectedType: 'expense',
      merchant: 'ATM MG ROAD',
    };
  }

  const item = pickWeighted(CATEGORIES);
  const amount = randomAmount(item.min, item.max);
  const style = Math.random();

  if (style < 0.4) {
    // UPI-style SMS.
    return {
      source: 'sms',
      sender: 'DM-HDFCBK',
      body: `Rs.${amount.toLocaleString('en-IN')}.00 debited from a/c XX1234 on ${formatShortDate(now)} for UPI/${item.merchant} payment`,
      expectedType: 'expense',
      merchant: item.merchant,
    };
  }
  if (style < 0.7) {
    // Card-style SMS.
    return {
      source: 'sms',
      sender: 'AM-ICICIB',
      body: `Rs ${amount.toLocaleString('en-IN')} spent on ICICI credit card xx4321 at ${item.merchant} on ${formatShortDate(now)}`,
      expectedType: 'expense',
      merchant: item.merchant,
    };
  }
  // Email-style alert (what the Gmail fetcher would read).
  return {
    source: 'email',
    sender: 'alerts@bankdemo.example',
    body: `Subject: Transaction alert for your HDFC account\n\nDear Customer, Rs ${amount.toLocaleString('en-IN')} debited from your account XX1234 on ${formatShortDate(now)} towards ${item.merchant} (${item.method}). -HDFC Bank`,
    expectedType: 'expense',
    merchant: item.merchant,
  };
}

async function fileAlert(userId, alert) {
  const messageId = `demo-${Date.now()}-${Math.floor(Math.random() * 1e6)}`;

  // Claim the message id so nothing is processed twice.
  const claim = await pool.query(
    'INSERT INTO processed_alerts (user_id, message_id) VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING message_id',
    [userId, messageId]
  );
  if (claim.rowCount === 0) return null;

  const parsed = parseBankAlert(alert.body);
  const receivedAt = new Date();
  let transactionId = null;
  let filed = false;

  if (parsed) {
    const date = localDateKey(receivedAt);
    const recent = await pool.query(
      `SELECT date::text, amount, description FROM transactions
       WHERE user_id = $1 AND created_at > NOW() - INTERVAL '30 days'`,
      [userId]
    );
    const key = `${date}|${parsed.amount}|${parsed.description.slice(0, 60)}`.toLowerCase();
    const duplicate = recent.rows.some(row =>
      `${row.date}|${Number(row.amount)}|${String(row.description).slice(0, 60)}`.toLowerCase() === key
    );

    if (!duplicate) {
      const category = guessCategory(`${parsed.description} ${alert.body}`);
      const inserted = await pool.query(
        `INSERT INTO transactions
           (user_id, description, amount, type, category, date, payment_method, notes, tags)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, '["auto-fetched"]'::jsonb)
         RETURNING id`,
        [userId, parsed.description, parsed.amount, parsed.type, category, date, parsed.paymentMethod, 'Auto-fetched from demo bank alert']
      );
      transactionId = inserted.rows[0].id;
      filed = true;
    }
  }

  const stored = await pool.query(
    `INSERT INTO demo_alerts (user_id, message_id, source, sender, body, filed, transaction_id, received_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     RETURNING id, source, sender, body, filed, received_at`,
    [userId, messageId, alert.source, alert.sender, alert.body, filed, transactionId, receivedAt]
  );
  return stored.rows[0];
}

/** One scheduler tick: generate and file alerts for every opted-in account. */
export async function runDemoFeedCycle() {
  if (process.env.NODE_ENV === 'production') return { generated: 0 };

  const users = await pool.query(
    `SELECT u.id FROM users u
     LEFT JOIN demo_alert_feed f ON f.user_id = u.id
     WHERE COALESCE(f.enabled, TRUE) = TRUE`
  );

  let generated = 0;
  for (const row of users.rows) {
    // 1-2 alerts per cycle, sometimes none — mimics real alert arrival.
    const count = Math.random() < 0.35 ? 0 : Math.random() < 0.7 ? 1 : 2;
    for (let i = 0; i < count; i += 1) {
      const alert = generateAlert();
      const stored = await fileAlert(row.id, alert);
      if (stored) generated += 1;
    }
  }
  return { generated };
}

export async function getRecentAlerts(userId) {
  const result = await pool.query(
    `SELECT id, source, sender, body, filed, received_at, transaction_id
     FROM demo_alerts WHERE user_id = $1
     ORDER BY received_at DESC LIMIT 12`,
    [userId]
  );
  return result.rows.map(row => ({
    id: row.id,
    source: row.source,
    sender: row.sender,
    body: row.body,
    filed: row.filed,
    receivedAt: row.received_at,
    transactionId: row.transaction_id,
  }));
}

export async function setFeedEnabled(userId, enabled) {
  const result = await pool.query(
    `INSERT INTO demo_alert_feed (user_id, enabled) VALUES ($1, $2)
     ON CONFLICT (user_id) DO UPDATE SET enabled = EXCLUDED.enabled, updated_at = NOW()
     RETURNING enabled`,
    [userId, Boolean(enabled)]
  );
  return result.rows[0].enabled;
}
