import pg from 'pg';

const { Pool, types } = pg;

// DATE stays a calendar string; NUMERIC becomes a JS number for the API layer.
types.setTypeParser(1082, value => value);
types.setTypeParser(1700, value => Number(value));

if (!process.env.DATABASE_URL) {
  throw new Error(
    'DATABASE_URL is required. Create a PostgreSQL database and add its connection string to .env.'
  );
}

const databaseHost = (() => {
  try {
    return new URL(process.env.DATABASE_URL).hostname;
  } catch {
    return '';
  }
})();
const isLocalDatabase = ['localhost', '127.0.0.1', '::1'].includes(databaseHost);

export const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DB_SSL === 'disable'
    ? false
    : isLocalDatabase
      ? false
      : process.env.NODE_ENV === 'production'
        ? { rejectUnauthorized: process.env.DB_SSL_REJECT_UNAUTHORIZED !== 'false' }
        : undefined,
  max: Number(process.env.DB_POOL_MAX || 10),
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 5_000,
});

pool.on('error', error => {
  console.error('Unexpected PostgreSQL pool error:', error);
});

/**
 * FinSight tables use an `fs_` prefix so the new product can live safely in
 * the same database as the earlier prototype without touching its records.
 */
const MIGRATIONS = [
  {
    version: 'fin_001_finsight_core',
    sql: `
      CREATE TABLE IF NOT EXISTS fs_users (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        name VARCHAR(100) NOT NULL,
        email VARCHAR(255) NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        selected_mode VARCHAR(12) CHECK (selected_mode IN ('personal', 'business')),
        reset_token_hash VARCHAR(64),
        reset_expires_at TIMESTAMPTZ,
        preferences JSONB NOT NULL DEFAULT '{
          "budgetAlerts": true,
          "goalAlerts": true,
          "billAlerts": true,
          "paymentAlerts": true,
          "gmailAlerts": true,
          "aiRecommendations": true,
          "monthlySummary": true,
          "browserNotifications": false
        }'::jsonb,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS fs_income_sources (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL REFERENCES fs_users(id) ON DELETE CASCADE,
        name VARCHAR(120) NOT NULL,
        category VARCHAR(60) NOT NULL DEFAULT 'Other Income',
        amount NUMERIC(14,2) NOT NULL CHECK (amount > 0),
        credit_day INTEGER NOT NULL DEFAULT 1 CHECK (credit_day BETWEEN 1 AND 31),
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS fs_transactions (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL REFERENCES fs_users(id) ON DELETE CASCADE,
        mode VARCHAR(12) NOT NULL CHECK (mode IN ('personal', 'business')),
        type VARCHAR(10) NOT NULL CHECK (type IN ('income', 'expense')),
        amount NUMERIC(14,2) NOT NULL CHECK (amount > 0),
        category VARCHAR(80) NOT NULL,
        description VARCHAR(200) NOT NULL,
        date DATE NOT NULL,
        payment_method VARCHAR(60) NOT NULL DEFAULT 'Other',
        reference VARCHAR(140),
        notes TEXT NOT NULL DEFAULT '',
        source VARCHAR(32) NOT NULL DEFAULT 'manual',
        source_ref VARCHAR(180),
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS fs_budgets (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL REFERENCES fs_users(id) ON DELETE CASCADE,
        mode VARCHAR(12) NOT NULL DEFAULT 'personal' CHECK (mode IN ('personal', 'business')),
        category VARCHAR(80) NOT NULL,
        monthly_limit NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (monthly_limit >= 0),
        is_fixed BOOLEAN NOT NULL DEFAULT FALSE,
        color VARCHAR(20) NOT NULL DEFAULT '#64748b',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (user_id, mode, category)
      );

      CREATE TABLE IF NOT EXISTS fs_goals (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL REFERENCES fs_users(id) ON DELETE CASCADE,
        mode VARCHAR(12) NOT NULL DEFAULT 'personal' CHECK (mode IN ('personal', 'business')),
        name VARCHAR(120) NOT NULL,
        target_amount NUMERIC(14,2) NOT NULL CHECK (target_amount > 0),
        saved_amount NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (saved_amount >= 0),
        monthly_contribution NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (monthly_contribution >= 0),
        target_date DATE,
        color VARCHAR(20) NOT NULL DEFAULT '#10b981',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS fs_recurring_bills (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL REFERENCES fs_users(id) ON DELETE CASCADE,
        mode VARCHAR(12) NOT NULL DEFAULT 'personal' CHECK (mode IN ('personal', 'business')),
        name VARCHAR(120) NOT NULL,
        amount NUMERIC(14,2) NOT NULL CHECK (amount > 0),
        category VARCHAR(80) NOT NULL DEFAULT 'Other',
        next_due_date DATE NOT NULL,
        frequency VARCHAR(12) NOT NULL DEFAULT 'monthly' CHECK (frequency IN ('weekly', 'monthly', 'quarterly', 'yearly', 'one-time')),
        auto_pay BOOLEAN NOT NULL DEFAULT FALSE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS fs_clients (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL REFERENCES fs_users(id) ON DELETE CASCADE,
        name VARCHAR(120) NOT NULL,
        company VARCHAR(140) NOT NULL DEFAULT '',
        email VARCHAR(255) NOT NULL DEFAULT '',
        phone VARCHAR(40) NOT NULL DEFAULT '',
        notes TEXT NOT NULL DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS fs_vendors (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL REFERENCES fs_users(id) ON DELETE CASCADE,
        name VARCHAR(120) NOT NULL,
        category VARCHAR(80) NOT NULL DEFAULT 'General',
        email VARCHAR(255) NOT NULL DEFAULT '',
        phone VARCHAR(40) NOT NULL DEFAULT '',
        notes TEXT NOT NULL DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS fs_invoices (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL REFERENCES fs_users(id) ON DELETE CASCADE,
        client_id UUID NOT NULL REFERENCES fs_clients(id) ON DELETE RESTRICT,
        invoice_number VARCHAR(40) NOT NULL,
        amount NUMERIC(14,2) NOT NULL CHECK (amount > 0),
        issue_date DATE NOT NULL,
        due_date DATE NOT NULL,
        notes TEXT NOT NULL DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (user_id, invoice_number)
      );

      CREATE TABLE IF NOT EXISTS fs_vendor_bills (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL REFERENCES fs_users(id) ON DELETE CASCADE,
        vendor_id UUID NOT NULL REFERENCES fs_vendors(id) ON DELETE RESTRICT,
        bill_number VARCHAR(40) NOT NULL,
        category VARCHAR(80) NOT NULL DEFAULT 'Vendor Payments',
        amount NUMERIC(14,2) NOT NULL CHECK (amount > 0),
        issue_date DATE NOT NULL,
        due_date DATE NOT NULL,
        notes TEXT NOT NULL DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (user_id, bill_number)
      );

      CREATE TABLE IF NOT EXISTS fs_advances (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL REFERENCES fs_users(id) ON DELETE CASCADE,
        direction VARCHAR(10) NOT NULL CHECK (direction IN ('received', 'paid')),
        party_type VARCHAR(10) NOT NULL CHECK (party_type IN ('client', 'vendor')),
        party_id UUID NOT NULL,
        amount NUMERIC(14,2) NOT NULL CHECK (amount > 0),
        allocated_amount NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (allocated_amount >= 0),
        remaining_amount NUMERIC(14,2) NOT NULL CHECK (remaining_amount >= 0),
        linked_invoice_id UUID REFERENCES fs_invoices(id) ON DELETE SET NULL,
        linked_bill_id UUID REFERENCES fs_vendor_bills(id) ON DELETE SET NULL,
        expected_settlement_date DATE,
        payment_date DATE NOT NULL,
        method VARCHAR(60) NOT NULL DEFAULT 'Bank Transfer',
        reference VARCHAR(140),
        status VARCHAR(24) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'partially_settled', 'settled')),
        transaction_id UUID REFERENCES fs_transactions(id) ON DELETE SET NULL,
        notes TEXT NOT NULL DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS fs_invoice_payments (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL REFERENCES fs_users(id) ON DELETE CASCADE,
        invoice_id UUID NOT NULL REFERENCES fs_invoices(id) ON DELETE CASCADE,
        client_id UUID NOT NULL REFERENCES fs_clients(id) ON DELETE RESTRICT,
        amount NUMERIC(14,2) NOT NULL CHECK (amount > 0),
        payment_date DATE NOT NULL,
        method VARCHAR(60) NOT NULL DEFAULT 'Bank Transfer',
        reference VARCHAR(140),
        kind VARCHAR(12) NOT NULL DEFAULT 'partial' CHECK (kind IN ('advance', 'partial', 'final')),
        advance_id UUID REFERENCES fs_advances(id) ON DELETE SET NULL,
        transaction_id UUID REFERENCES fs_transactions(id) ON DELETE SET NULL,
        notes TEXT NOT NULL DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS fs_bill_payments (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL REFERENCES fs_users(id) ON DELETE CASCADE,
        bill_id UUID NOT NULL REFERENCES fs_vendor_bills(id) ON DELETE CASCADE,
        vendor_id UUID NOT NULL REFERENCES fs_vendors(id) ON DELETE RESTRICT,
        amount NUMERIC(14,2) NOT NULL CHECK (amount > 0),
        payment_date DATE NOT NULL,
        method VARCHAR(60) NOT NULL DEFAULT 'Bank Transfer',
        reference VARCHAR(140),
        kind VARCHAR(12) NOT NULL DEFAULT 'partial' CHECK (kind IN ('advance', 'partial', 'final')),
        advance_id UUID REFERENCES fs_advances(id) ON DELETE SET NULL,
        transaction_id UUID REFERENCES fs_transactions(id) ON DELETE SET NULL,
        notes TEXT NOT NULL DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS fs_gmail_connections (
        user_id UUID NOT NULL REFERENCES fs_users(id) ON DELETE CASCADE,
        mode VARCHAR(12) NOT NULL CHECK (mode IN ('personal', 'business')),
        gmail_email VARCHAR(255) NOT NULL,
        encrypted_refresh_token TEXT NOT NULL,
        encrypted_access_token TEXT,
        access_token_expires_at TIMESTAMPTZ,
        scope TEXT NOT NULL DEFAULT '',
        history_id VARCHAR(64),
        watch_expiration TIMESTAMPTZ,
        auto_sync BOOLEAN NOT NULL DEFAULT TRUE,
        last_sync_at TIMESTAMPTZ,
        last_error TEXT,
        connected_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        PRIMARY KEY (user_id, mode)
      );

      CREATE TABLE IF NOT EXISTS fs_financial_emails (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL REFERENCES fs_users(id) ON DELETE CASCADE,
        mode VARCHAR(12) NOT NULL CHECK (mode IN ('personal', 'business')),
        provider VARCHAR(12) NOT NULL CHECK (provider IN ('gmail', 'demo')),
        message_id VARCHAR(160) NOT NULL,
        sender VARCHAR(255) NOT NULL DEFAULT '',
        subject VARCHAR(300) NOT NULL DEFAULT '',
        body_snippet VARCHAR(400) NOT NULL DEFAULT '',
        received_at TIMESTAMPTZ NOT NULL,
        status_label VARCHAR(16) NOT NULL CHECK (status_label IN ('success', 'received', 'failed', 'pending', 'initiated', 'request', 'invoice')),
        txn_type VARCHAR(10) CHECK (txn_type IN ('income', 'expense')),
        amount NUMERIC(14,2),
        txn_date DATE,
        merchant VARCHAR(160),
        payment_method VARCHAR(60),
        reference VARCHAR(140),
        category VARCHAR(80),
        confidence INTEGER NOT NULL DEFAULT 0 CHECK (confidence BETWEEN 0 AND 100),
        decision VARCHAR(16) NOT NULL CHECK (decision IN ('auto_imported', 'needs_review', 'ignored', 'duplicate', 'confirmed')),
        reason VARCHAR(300) NOT NULL DEFAULT '',
        duplicate_of UUID REFERENCES fs_transactions(id) ON DELETE SET NULL,
        transaction_id UUID REFERENCES fs_transactions(id) ON DELETE SET NULL,
        suggested_match JSONB,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (user_id, mode, provider, message_id)
      );

      CREATE TABLE IF NOT EXISTS fs_notifications (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL REFERENCES fs_users(id) ON DELETE CASCADE,
        mode VARCHAR(12) NOT NULL CHECK (mode IN ('personal', 'business')),
        type VARCHAR(40) NOT NULL,
        severity VARCHAR(12) NOT NULL DEFAULT 'info' CHECK (severity IN ('info', 'success', 'warning', 'critical')),
        title VARCHAR(160) NOT NULL,
        message TEXT NOT NULL,
        dedupe_key VARCHAR(200) NOT NULL,
        is_read BOOLEAN NOT NULL DEFAULT FALSE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (user_id, dedupe_key)
      );

      CREATE INDEX IF NOT EXISTS fs_income_sources_user_idx ON fs_income_sources(user_id);
      CREATE INDEX IF NOT EXISTS fs_transactions_user_mode_date_idx ON fs_transactions(user_id, mode, date DESC);
      CREATE INDEX IF NOT EXISTS fs_transactions_user_mode_category_idx ON fs_transactions(user_id, mode, category);
      CREATE UNIQUE INDEX IF NOT EXISTS fs_transactions_source_ref_uq
        ON fs_transactions(user_id, source_ref) WHERE source_ref IS NOT NULL;
      CREATE INDEX IF NOT EXISTS fs_budgets_user_mode_idx ON fs_budgets(user_id, mode);
      CREATE INDEX IF NOT EXISTS fs_goals_user_mode_idx ON fs_goals(user_id, mode);
      CREATE INDEX IF NOT EXISTS fs_recurring_bills_user_mode_due_idx ON fs_recurring_bills(user_id, mode, next_due_date);
      CREATE INDEX IF NOT EXISTS fs_clients_user_idx ON fs_clients(user_id);
      CREATE INDEX IF NOT EXISTS fs_vendors_user_idx ON fs_vendors(user_id);
      CREATE INDEX IF NOT EXISTS fs_invoices_user_due_idx ON fs_invoices(user_id, due_date);
      CREATE INDEX IF NOT EXISTS fs_invoices_user_client_idx ON fs_invoices(user_id, client_id);
      CREATE INDEX IF NOT EXISTS fs_vendor_bills_user_due_idx ON fs_vendor_bills(user_id, due_date);
      CREATE INDEX IF NOT EXISTS fs_vendor_bills_user_vendor_idx ON fs_vendor_bills(user_id, vendor_id);
      CREATE INDEX IF NOT EXISTS fs_invoice_payments_invoice_idx ON fs_invoice_payments(invoice_id);
      CREATE INDEX IF NOT EXISTS fs_invoice_payments_user_date_idx ON fs_invoice_payments(user_id, payment_date DESC);
      CREATE INDEX IF NOT EXISTS fs_bill_payments_bill_idx ON fs_bill_payments(bill_id);
      CREATE INDEX IF NOT EXISTS fs_bill_payments_user_date_idx ON fs_bill_payments(user_id, payment_date DESC);
      CREATE INDEX IF NOT EXISTS fs_advances_user_idx ON fs_advances(user_id, direction, status);
      CREATE INDEX IF NOT EXISTS fs_financial_emails_user_mode_idx ON fs_financial_emails(user_id, mode, received_at DESC);
      CREATE INDEX IF NOT EXISTS fs_financial_emails_user_decision_idx ON fs_financial_emails(user_id, decision);
      CREATE INDEX IF NOT EXISTS fs_notifications_user_created_idx ON fs_notifications(user_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS fs_notifications_user_unread_idx
        ON fs_notifications(user_id, is_read) WHERE is_read = FALSE;
    `,
  },
  {
    version: 'fin_002_notification_cleared',
    sql: `
      ALTER TABLE fs_notifications ADD COLUMN IF NOT EXISTS cleared_at TIMESTAMPTZ;
      CREATE INDEX IF NOT EXISTS fs_notifications_user_mode_active_idx
        ON fs_notifications(user_id, mode, created_at DESC) WHERE cleared_at IS NULL;
    `,
  },
  {
    version: 'fin_003_user_gemini_key',
    sql: `
      ALTER TABLE fs_users ADD COLUMN IF NOT EXISTS gemini_api_key_encrypted TEXT;
      ALTER TABLE fs_users ADD COLUMN IF NOT EXISTS gemini_key_updated_at TIMESTAMPTZ;
    `,
  },
];

export async function runMigrations() {
  const client = await pool.connect();
  const migrationLockId = 72819452;
  let lockAcquired = false;

  try {
    await client.query('SELECT pg_advisory_lock($1)', [migrationLockId]);
    lockAcquired = true;
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version VARCHAR(100) PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);

    for (const migration of MIGRATIONS) {
      const existing = await client.query(
        'SELECT 1 FROM schema_migrations WHERE version = $1',
        [migration.version]
      );
      if (existing.rowCount > 0) continue;

      await client.query('BEGIN');
      try {
        await client.query(migration.sql);
        await client.query(
          'INSERT INTO schema_migrations(version) VALUES ($1)',
          [migration.version]
        );
        await client.query('COMMIT');
        console.log(`Applied database migration ${migration.version}`);
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      }
    }
  } finally {
    try {
      if (lockAcquired) {
        await client.query('SELECT pg_advisory_unlock($1)', [migrationLockId]);
      }
    } finally {
      client.release();
    }
  }
}
