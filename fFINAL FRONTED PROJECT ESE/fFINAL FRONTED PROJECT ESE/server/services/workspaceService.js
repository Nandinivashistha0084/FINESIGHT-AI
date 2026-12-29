import bcrypt from 'bcryptjs';
import { pool } from '../db/pool.js';
import { getFinanceSnapshot } from './financeData.js';
import { syncAlerts } from './notificationService.js';
import { getGmailStatus, isDemoMailboxEnabled } from './gmailService.js';
import { mapFinancialEmail } from '../utils/serializers.js';
import { badRequest, httpError } from '../utils/http.js';
import { resolveGeminiKey } from './aiKeyService.js';

/**
 * The single read model behind both dashboards. A new account gets empty arrays
 * and zero totals; data is only present after the user records or imports it.
 */
export async function getWorkspace(userId, mode, preferences) {
  const snapshot = await getFinanceSnapshot(userId, mode);
  await syncAlerts(userId, mode, { snapshot, preferences }).catch(error => {
    console.error('Unable to sync alerts while loading workspace:', error.message);
  });

  const [gmail, mailResult, geminiKey] = await Promise.all([
    getGmailStatus(userId, mode),
    pool.query(
      `SELECT * FROM fs_financial_emails
       WHERE user_id = $1 AND mode = $2
       ORDER BY received_at DESC, created_at DESC
       LIMIT 80`,
      [userId, mode]
    ),
    resolveGeminiKey(userId).catch(() => ''),
  ]);

  const mailMessages = mailResult.rows.map(mapFinancialEmail);
  const base = {
    mode,
    today: snapshot.today,
    gmail,
    mailMessages,
    meta: {
      currency: 'INR',
      generatedAt: new Date().toISOString(),
      aiConfigured: Boolean(String(geminiKey || '').trim()),
      demoMailboxAvailable: true,
      demoMailboxEnabled: isDemoMailboxEnabled(),
    },
  };

  if (mode === 'personal') {
    const { incomeSources, transactions, budgets, goals, bills } = snapshot.raw;
    return {
      ...base,
      personal: {
        incomeSources,
        transactions,
        budgets,
        goals,
        bills,
        finance: snapshot.finance,
      },
    };
  }

  return {
    ...base,
    business: {
      transactions: snapshot.raw.transactions,
      budgets: snapshot.raw.budgets,
      bills: snapshot.raw.recurringBills,
      finance: snapshot.finance,
    },
  };
}

/**
 * Tables cleared by a workspace reset, in foreign-key-safe delete order.
 * `modeScoped` tables store personal and business rows side by side and are
 * filtered by mode so clearing one workspace never touches the other.
 * `unscoped` tables belong to only one mode (income sources are personal;
 * clients, vendors and documents are business) and are filtered by user only.
 */
const WORKSPACE_CLEAR_PLAN = {
  personal: {
    modeScoped: [
      ['fs_transactions', 'transactions'],
      ['fs_budgets', 'budgets'],
      ['fs_goals', 'goals'],
      ['fs_recurring_bills', 'bills'],
      ['fs_notifications', 'notifications'],
      ['fs_financial_emails', 'emails'],
      ['fs_gmail_connections', 'gmailConnections'],
    ],
    unscoped: [
      ['fs_income_sources', 'incomeSources'],
    ],
  },
  business: {
    unscoped: [
      ['fs_invoice_payments', 'invoicePayments'],
      ['fs_bill_payments', 'billPayments'],
      ['fs_advances', 'advances'],
      ['fs_invoices', 'invoices'],
      ['fs_vendor_bills', 'vendorBills'],
      ['fs_clients', 'clients'],
      ['fs_vendors', 'vendors'],
    ],
    modeScoped: [
      ['fs_transactions', 'transactions'],
      ['fs_budgets', 'budgets'],
      ['fs_goals', 'goals'],
      ['fs_recurring_bills', 'bills'],
      ['fs_notifications', 'notifications'],
      ['fs_financial_emails', 'emails'],
      ['fs_gmail_connections', 'gmailConnections'],
    ],
  },
};

/**
 * Clear one or both workspaces for an account without deleting the login.
 * Requires the account password and an explicit CLEAR confirmation. Everything
 * runs in a single transaction, so a failure leaves the workspace untouched.
 */
export async function clearWorkspaceData(userId, { mode, password, confirm } = {}) {
  const target = ['personal', 'business', 'all'].includes(mode) ? mode : null;
  if (!target) throw badRequest('Choose which workspace to clear: personal, business or all.');
  if (typeof confirm !== 'string' || confirm.trim() !== 'CLEAR') {
    throw badRequest('Type CLEAR to confirm that you want to clear workspace data.');
  }
  if (typeof password !== 'string' || !password) {
    throw badRequest('Enter your password to clear workspace data.');
  }
  const account = await pool.query('SELECT password_hash FROM fs_users WHERE id = $1', [userId]);
  if (!account.rowCount) throw httpError(404, 'Account not found.');
  const valid = await bcrypt.compare(password, account.rows[0].password_hash);
  if (!valid) throw badRequest('Password is incorrect.');

  const modes = target === 'all' ? ['personal', 'business'] : [target];
  const client = await pool.connect();
  const deleted = {};
  try {
    await client.query('BEGIN');
    for (const currentMode of modes) {
      const plan = WORKSPACE_CLEAR_PLAN[currentMode];
      for (const [table, key] of plan.unscoped) {
        const result = await client.query(`DELETE FROM ${table} WHERE user_id = $1`, [userId]);
        deleted[key] = (deleted[key] || 0) + result.rowCount;
      }
      for (const [table, key] of plan.modeScoped) {
        const result = await client.query(`DELETE FROM ${table} WHERE user_id = $1 AND mode = $2`, [userId, currentMode]);
        deleted[key] = (deleted[key] || 0) + result.rowCount;
      }
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }

  return {
    cleared: true,
    modes,
    deleted,
    kept: 'Your account, password, preferences and theme are unchanged. You stay signed in.',
  };
}
