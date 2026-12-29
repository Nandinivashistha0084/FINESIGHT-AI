import { pool } from '../db/pool.js';
import { DEFAULT_NOTIFICATION_PREFERENCES } from '../finance/constants.js';
import { generateInsights } from '../finance/analysis.js';
import { addDays, monthLabel } from '../utils/dates.js';

const inr = value => `₹${Math.round(Number(value) || 0).toLocaleString('en-IN')}`;

const PREFERENCE_BY_TYPE = {
  budget_warning: 'budgetAlerts',
  budget_exceeded: 'budgetAlerts',
  daily_limit: 'budgetAlerts',
  monthly_budget_exceeded: 'budgetAlerts',
  goal_achieved: 'goalAlerts',
  goal_behind: 'goalAlerts',
  bill_upcoming: 'billAlerts',
  bill_overdue: 'billAlerts',
  monthly_summary: 'monthlySummary',
  ai_recommendation: 'aiRecommendations',
  gmail_import: 'gmailAlerts',
  gmail_review: 'gmailAlerts',
  payment_received: 'paymentAlerts',
  advance_received: 'paymentAlerts',
  advance_paid: 'paymentAlerts',
  payment_pending: 'paymentAlerts',
  payment_overdue: 'paymentAlerts',
  payment_due_tomorrow: 'paymentAlerts',
  partial_payment: 'paymentAlerts',
  invoice_paid: 'paymentAlerts',
  bill_payment: 'paymentAlerts',
  vendor_payment_pending: 'paymentAlerts',
  duplicate_payment: 'paymentAlerts',
};

export function preferenceEnabled(preferences, type) {
  const key = PREFERENCE_BY_TYPE[type];
  return !key || preferences?.[key] !== false;
}

export async function createNotification({
  userId,
  mode,
  type,
  severity = 'info',
  title,
  message,
  dedupeKey,
  preferences,
  client = pool,
}) {
  if (preferences && !preferenceEnabled(preferences, type)) return false;
  if (preferences === undefined) {
    const result = await client.query('SELECT preferences FROM fs_users WHERE id = $1', [userId]);
    preferences = { ...DEFAULT_NOTIFICATION_PREFERENCES, ...(result.rows[0]?.preferences || {}) };
    if (!preferenceEnabled(preferences, type)) return false;
  }
  const inserted = await client.query(
    `INSERT INTO fs_notifications (user_id, mode, type, severity, title, message, dedupe_key)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (user_id, dedupe_key) DO NOTHING
     RETURNING id`,
    [userId, mode, type, severity, title.slice(0, 160), message, dedupeKey.slice(0, 200)]
  );
  return inserted.rowCount > 0;
}

async function userPreferences(userId) {
  const result = await pool.query('SELECT preferences FROM fs_users WHERE id = $1', [userId]);
  return { ...DEFAULT_NOTIFICATION_PREFERENCES, ...(result.rows[0]?.preferences || {}) };
}

function weekBucket(today) {
  return `${today.slice(0, 7)}-w${Math.ceil(Number(today.slice(8, 10)) / 7)}`;
}

/** Generate deterministic, timely alerts from the current financial snapshot. */
export async function syncAlerts(userId, mode, { snapshot, preferences } = {}) {
  const prefs = preferences || await userPreferences(userId);
  const { finance, raw, today } = snapshot;
  const monthKey = today.slice(0, 7);
  const monthName = monthLabel(monthKey, { short: false });
  const alerts = [];

  const push = alert => alerts.push(alert);
  const budgetRows = mode === 'personal' ? finance.budgetRows : finance.expenseBudgets;
  const currentExpenses = raw.transactions.filter(tx => tx.type === 'expense' && tx.date.startsWith(monthKey));
  const totalBudget = budgetRows.reduce((total, row) => total + (row.id ? row.monthlyLimit : 0), 0);
  const totalSpent = currentExpenses.reduce((total, tx) => total + tx.amount, 0);

  if (totalBudget > 0) {
    for (const row of budgetRows) {
      if (!row.id || row.monthlyLimit <= 0) continue;
      if (row.status === 'warning') {
        push({
          type: 'budget_warning',
          severity: 'warning',
          title: `${row.category} budget ${row.percent}% used`,
          message: `You have spent ${inr(row.spent)} of your ${inr(row.monthlyLimit)} ${row.category} budget in ${monthName}. ${inr(Math.max(0, row.remaining))} remains.`,
          dedupeKey: `${mode}:budget_warning:${row.category}:${monthKey}`,
        });
      } else if (row.status === 'limit_reached' || row.status === 'exceeded') {
        push({
          type: 'budget_exceeded',
          severity: row.status === 'exceeded' ? 'critical' : 'warning',
          title: row.status === 'exceeded'
            ? `${row.category} budget exceeded`
            : `${row.category} budget fully consumed`,
          message: row.status === 'exceeded'
            ? `You have spent ${inr(row.spent)} against a ${inr(row.monthlyLimit)} budget — ${inr(Math.abs(row.remaining))} over.`
            : `You have used all ${inr(row.monthlyLimit)} of your ${row.category} budget for ${monthName}.`,
          dedupeKey: `${mode}:budget_exceeded:${row.category}:${monthKey}`,
        });
      }
    }
    if (totalSpent > totalBudget) {
      push({
        type: 'monthly_budget_exceeded',
        severity: 'critical',
        title: `Monthly budget exceeded by ${inr(totalSpent - totalBudget)}`,
        message: `${monthName} spending is ${inr(totalSpent)} against a total budget of ${inr(totalBudget)}. Pause flexible spending or revise your plan.`,
        dedupeKey: `${mode}:monthly_budget_exceeded:${monthKey}`,
      });
    }
  }

  if (mode === 'personal') {
    const { totals, today: todayFinance, predictions, goals, upcomingBills } = finance;

    if (todayFinance.isDailyLimitReached) {
      const over = Math.max(0, todayFinance.flexibleToday - todayFinance.dailyAllowance);
      push({
        type: 'daily_limit',
        severity: todayFinance.isOverDailyLimit ? 'warning' : 'info',
        title: todayFinance.isOverDailyLimit ? "Today's spending limit exceeded" : "Today's spending limit reached",
        message: todayFinance.isOverDailyLimit
          ? `You have spent ${inr(todayFinance.flexibleToday)} today — ${inr(over)} above your ${inr(todayFinance.dailyAllowance)} allowance. Tomorrow's allowance recalculates automatically.`
          : `You have used today's full flexible allowance of ${inr(todayFinance.dailyAllowance)}.`,
        dedupeKey: `personal:daily_limit:${today}`,
      });
    }

    for (const goal of goals) {
      if (goal.status === 'achieved') {
        push({
          type: 'goal_achieved',
          severity: 'success',
          title: `Savings goal achieved: ${goal.name}`,
          message: `You have reached ${inr(goal.targetAmount)} for “${goal.name}”. Well done — consider setting your next goal.`,
          dedupeKey: `personal:goal_achieved:${goal.id}`,
        });
      } else if (goal.status === 'behind') {
        push({
          type: 'goal_behind',
          severity: 'warning',
          title: `Savings goal falling behind: ${goal.name}`,
          message: `At ${inr(goal.monthlyContribution)} per month, “${goal.name}” is projected to miss its ${goal.targetDate || 'target date'}. ${inr(goal.remaining)} still remains. Increase the monthly contribution or move the target date.`,
          dedupeKey: `personal:goal_behind:${goal.id}:${monthKey}`,
        });
      }
    }

    for (const bill of upcomingBills) {
      if (bill.isOverdue) {
        push({
          type: 'bill_overdue',
          severity: 'critical',
          title: `Bill overdue: ${bill.name}`,
          message: `${inr(bill.amount)} was due on ${bill.nextDueDate} (${Math.abs(bill.daysUntilDue)} day(s) ago). Pay it and mark the bill as paid.`,
          dedupeKey: `personal:bill_overdue:${bill.id}:${bill.nextDueDate}`,
        });
      } else if (bill.daysUntilDue <= 7) {
        push({
          type: 'bill_upcoming',
          severity: bill.daysUntilDue <= 2 ? 'warning' : 'info',
          title: `Upcoming bill: ${bill.name}`,
          message: `${inr(bill.amount)} is due on ${bill.nextDueDate}${bill.daysUntilDue === 0 ? ' (today)' : ` — in ${bill.daysUntilDue} day(s)`}.`,
          dedupeKey: `personal:bill_upcoming:${bill.id}:${bill.nextDueDate}`,
        });
      }
    }

    const hasData = totals.totalIncome > 0 || totals.totalExpenses > 0 || budgetRows.some(row => row.id) || goals.length > 0;
    if (hasData) {
      push({
        type: 'monthly_summary',
        severity: 'info',
        title: `Your ${monthName} financial summary is ready`,
        message: `Income ${inr(totals.totalIncome)} · Spending ${inr(totals.totalExpenses)} · Net ${inr(totals.availableBalance)}. Predicted savings: ${inr(Math.max(0, predictions.expectedSavings))} against a ${inr(totals.savingsAllocation)} target.`,
        dedupeKey: `personal:monthly_summary:${monthKey}`,
      });
    }
  } else {
    const { metrics, invoiceRows, billRows, upcomingObligations } = finance;

    for (const invoice of invoiceRows) {
      if (invoice.remainingAmount <= 0) continue;
      if (invoice.status === 'overdue') {
        push({
          type: 'payment_overdue',
          severity: 'critical',
          title: `Client payment overdue: ${invoice.clientName}`,
          message: `${invoice.invoiceNumber} has ${inr(invoice.remainingAmount)} outstanding, due ${invoice.dueDate} (${invoice.overdueDays} day(s) overdue).`,
          dedupeKey: `business:payment_overdue:${invoice.id}:${invoice.dueDate}`,
        });
      } else if (invoice.dueInDays === 1) {
        push({
          type: 'payment_due_tomorrow',
          severity: 'warning',
          title: `Payment due tomorrow: ${invoice.clientName}`,
          message: `${invoice.invoiceNumber} for ${inr(invoice.remainingAmount)} is due tomorrow (${invoice.dueDate}).`,
          dedupeKey: `business:payment_due_tomorrow:${invoice.id}:${invoice.dueDate}`,
        });
      } else if (invoice.dueInDays === 0) {
        push({
          type: 'payment_due_tomorrow',
          severity: 'warning',
          title: `Payment due today: ${invoice.clientName}`,
          message: `${invoice.invoiceNumber} for ${inr(invoice.remainingAmount)} is due today.`,
          dedupeKey: `business:payment_due_tomorrow:${invoice.id}:${invoice.dueDate}`,
        });
      }
    }

    for (const bill of billRows) {
      if (bill.remainingAmount <= 0) continue;
      const days = bill.dueInDays;
      if (bill.status === 'overdue' || (days >= 0 && days <= 7)) {
        push({
          type: 'vendor_payment_pending',
          severity: bill.status === 'overdue' ? 'critical' : 'warning',
          title: bill.status === 'overdue'
            ? `Vendor payment overdue: ${bill.vendorName}`
            : `Vendor payment due soon: ${bill.vendorName}`,
          message: `${bill.billNumber} — ${inr(bill.remainingAmount)} remains ${bill.status === 'overdue' ? `overdue by ${bill.overdueDays} day(s)` : `due on ${bill.dueDate}`}.`,
          dedupeKey: `business:vendor_payment_pending:${bill.id}:${bill.dueDate}`,
        });
      }
    }

    for (const obligation of upcomingObligations.filter(item => item.kind === 'recurring')) {
      if (obligation.isOverdue) {
        push({
          type: 'payment_overdue',
          severity: 'critical',
          title: `Business payment overdue: ${obligation.name}`,
          message: `${inr(obligation.amount)} was due on ${obligation.dueDate}. Settle it and mark the recurring payment as paid.`,
          dedupeKey: `business:recurring_overdue:${obligation.id}:${obligation.dueDate}`,
        });
      } else if (obligation.daysUntilDue <= 7) {
        push({
          type: 'payment_pending',
          severity: 'warning',
          title: `Upcoming business payment: ${obligation.name}`,
          message: `${inr(obligation.amount)} is due on ${obligation.dueDate} (in ${obligation.daysUntilDue} day(s)).`,
          dedupeKey: `business:recurring_upcoming:${obligation.id}:${obligation.dueDate}`,
        });
      }
    }

    const hasData = metrics.revenue > 0 || metrics.operatingExpenses > 0 || invoiceRows.length > 0 || billRows.length > 0;
    if (hasData) {
      push({
        type: 'monthly_summary',
        severity: 'info',
        title: `Your ${monthName} business summary is ready`,
        message: `Revenue ${inr(metrics.revenue)} · Expenses ${inr(metrics.operatingExpenses)} · Profit ${inr(metrics.profit)}. Receivables ${inr(metrics.totalReceivables)} · Payables ${inr(metrics.totalPayables)}.`,
        dedupeKey: `business:monthly_summary:${monthKey}`,
      });
    }
  }

  // One AI recommendation per week, only when there is a real warning to act on.
  const hasAiData = mode === 'personal'
    ? finance.totals.totalIncome > 0 || finance.totals.totalExpenses > 0
    : finance.metrics.revenue > 0 || finance.metrics.operatingExpenses > 0;
  if (hasAiData) {
    const analysis = generateInsights({
      mode,
      finance,
      transactions: raw.transactions,
      budgets: raw.budgets,
      goals: raw.goals || [],
      bills: raw.recurringBills || raw.bills || [],
    });
    const top = analysis.insights.find(insight => insight.severity === 'critical' || insight.severity === 'warning');
    if (top) {
      push({
        type: 'ai_recommendation',
        severity: top.severity === 'critical' ? 'warning' : 'info',
        title: `FinSight suggests: ${top.title}`,
        message: top.body,
        dedupeKey: `${mode}:ai_recommendation:${weekBucket(today)}`,
      });
    }
  }

  let created = 0;
  for (const alert of alerts) {
    const inserted = await createNotification({
      userId,
      mode,
      preferences: prefs,
      ...alert,
    });
    if (inserted) created += 1;
  }
  return created;
}

/** Refresh derived alerts after a mutation without changing the API response shape. */
export async function refreshAlerts(userId, mode, { snapshot } = {}) {
  try {
    if (!snapshot) {
      const { getFinanceSnapshot } = await import('./financeData.js');
      snapshot = await getFinanceSnapshot(userId, mode);
    }
    return await syncAlerts(userId, mode, { snapshot });
  } catch (error) {
    console.error('Alert refresh failed:', error.message);
    return 0;
  }
}

export { addDays };
