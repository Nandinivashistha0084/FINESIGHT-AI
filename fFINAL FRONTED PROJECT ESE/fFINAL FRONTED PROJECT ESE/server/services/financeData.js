import { pool } from '../db/pool.js';
import { todayInTimeZone } from '../utils/dates.js';
import {
  mapAdvance,
  mapBillPayment,
  mapBudget,
  mapClient,
  mapGoal,
  mapIncomeSource,
  mapInvoice,
  mapInvoicePayment,
  mapRecurringBill,
  mapTransaction,
  mapVendor,
  mapVendorBill,
} from '../utils/serializers.js';
import { computePersonalFinance } from '../finance/personal.js';
import { computeBusinessFinance } from '../finance/business.js';

/**
 * Load every financial record for one user and one workspace mode, then compute
 * the figures. Personal and business records are separated by `mode` in every
 * query so the two dashboards can never leak into one another.
 */
export async function getFinanceSnapshot(userId, mode, { today = todayInTimeZone() } = {}) {
  if (mode === 'personal') {
    const [incomeResult, budgetResult, goalResult, billResult, transactionResult] = await Promise.all([
      pool.query('SELECT * FROM fs_income_sources WHERE user_id = $1 ORDER BY created_at', [userId]),
      pool.query("SELECT * FROM fs_budgets WHERE user_id = $1 AND mode = 'personal' ORDER BY created_at", [userId]),
      pool.query("SELECT * FROM fs_goals WHERE user_id = $1 AND mode = 'personal' ORDER BY created_at", [userId]),
      pool.query("SELECT * FROM fs_recurring_bills WHERE user_id = $1 AND mode = 'personal' ORDER BY next_due_date", [userId]),
      pool.query("SELECT * FROM fs_transactions WHERE user_id = $1 AND mode = 'personal' ORDER BY date DESC, created_at DESC", [userId]),
    ]);

    const incomeSources = incomeResult.rows.map(mapIncomeSource);
    const budgets = budgetResult.rows.map(mapBudget);
    const goals = goalResult.rows.map(mapGoal);
    const bills = billResult.rows.map(mapRecurringBill);
    const transactions = transactionResult.rows.map(mapTransaction);
    const finance = computePersonalFinance({
      today,
      incomeSources,
      transactions,
      budgets,
      goals,
      bills,
    });

    return {
      mode,
      today,
      finance,
      raw: { incomeSources, budgets, goals, bills, transactions },
    };
  }

  const [
    transactionResult,
    budgetResult,
    clientResult,
    vendorResult,
    invoiceResult,
    invoicePaymentResult,
    vendorBillResult,
    billPaymentResult,
    advanceResult,
    recurringResult,
  ] = await Promise.all([
    pool.query("SELECT * FROM fs_transactions WHERE user_id = $1 AND mode = 'business' ORDER BY date DESC, created_at DESC", [userId]),
    pool.query("SELECT * FROM fs_budgets WHERE user_id = $1 AND mode = 'business' ORDER BY created_at", [userId]),
    pool.query('SELECT * FROM fs_clients WHERE user_id = $1 ORDER BY name', [userId]),
    pool.query('SELECT * FROM fs_vendors WHERE user_id = $1 ORDER BY name', [userId]),
    pool.query('SELECT * FROM fs_invoices WHERE user_id = $1 ORDER BY due_date, created_at DESC', [userId]),
    pool.query('SELECT * FROM fs_invoice_payments WHERE user_id = $1 ORDER BY payment_date DESC, created_at DESC', [userId]),
    pool.query('SELECT * FROM fs_vendor_bills WHERE user_id = $1 ORDER BY due_date, created_at DESC', [userId]),
    pool.query('SELECT * FROM fs_bill_payments WHERE user_id = $1 ORDER BY payment_date DESC, created_at DESC', [userId]),
    pool.query('SELECT * FROM fs_advances WHERE user_id = $1 ORDER BY payment_date DESC, created_at DESC', [userId]),
    pool.query("SELECT * FROM fs_recurring_bills WHERE user_id = $1 AND mode = 'business' ORDER BY next_due_date", [userId]),
  ]);

  const transactions = transactionResult.rows.map(mapTransaction);
  const budgets = budgetResult.rows.map(mapBudget);
  const clients = clientResult.rows.map(mapClient);
  const vendors = vendorResult.rows.map(mapVendor);
  const invoices = invoiceResult.rows.map(mapInvoice);
  const invoicePayments = invoicePaymentResult.rows.map(mapInvoicePayment);
  const vendorBills = vendorBillResult.rows.map(mapVendorBill);
  const billPayments = billPaymentResult.rows.map(mapBillPayment);
  const advances = advanceResult.rows.map(mapAdvance);
  const recurringBills = recurringResult.rows.map(mapRecurringBill);

  const clientMap = new Map(clients.map(client => [client.id, client]));
  const vendorMap = new Map(vendors.map(vendor => [vendor.id, vendor]));
  const decoratedInvoices = invoices.map(invoice => {
    const client = clientMap.get(invoice.clientId);
    return {
      ...invoice,
      clientName: client?.name || 'Client',
      clientCompany: client?.company || '',
      clientEmail: client?.email || '',
    };
  });
  const decoratedBills = vendorBills.map(bill => {
    const vendor = vendorMap.get(bill.vendorId);
    return {
      ...bill,
      vendorName: vendor?.name || 'Vendor',
      vendorEmail: vendor?.email || '',
    };
  });

  const finance = computeBusinessFinance({
    today,
    transactions,
    budgets,
    clients,
    vendors,
    invoices: decoratedInvoices,
    invoicePayments,
    vendorBills: decoratedBills,
    billPayments,
    advances,
    recurringBills,
  });

  return {
    mode,
    today,
    finance,
    raw: {
      transactions,
      budgets,
      clients,
      vendors,
      invoices,
      invoicePayments,
      vendorBills,
      billPayments,
      advances,
      recurringBills,
    },
  };
}
