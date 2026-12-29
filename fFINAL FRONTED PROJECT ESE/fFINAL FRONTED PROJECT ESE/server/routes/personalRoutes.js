import { Router } from 'express';
import { pool } from '../db/pool.js';
import {
  asyncRoute,
  badRequest,
  cleanAmount,
  cleanBoolean,
  cleanDate,
  cleanEnum,
  cleanInt,
  cleanMode,
  cleanText,
  cleanUuid,
  notFound,
} from '../utils/http.js';
import {
  FREQUENCIES,
  PERSONAL_INCOME_CATEGORIES,
  PAYMENT_METHODS,
  categoryColor,
  categoriesFor,
  isKnownCategory,
} from '../finance/constants.js';
import { addDays, addMonths, todayInTimeZone } from '../utils/dates.js';
import { mapGoal, mapIncomeSource, mapRecurringBill } from '../utils/serializers.js';
import { refreshAlerts } from '../services/notificationService.js';

const router = Router();

const incomeCategoryNames = PERSONAL_INCOME_CATEGORIES.map(item => item.name);

function cleanIncomeCategory(value, fallback) {
  if (value === undefined && fallback) return fallback;
  if (!incomeCategoryNames.includes(value)) {
    throw badRequest(`Income category must be one of: ${incomeCategoryNames.join(', ')}.`);
  }
  return value;
}

function cleanColor(value, fallback) {
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? value : fallback;
}

// ---------------------------------------------------------------------------
// Income sources
// ---------------------------------------------------------------------------
router.post('/income', asyncRoute(async (req, res) => {
  const name = cleanText(req.body?.name, 'Income source name', 120);
  const category = cleanIncomeCategory(req.body?.category, 'Salary');
  const amount = cleanAmount(req.body?.amount);
  const creditDay = cleanInt(req.body?.creditDay ?? 1, 'Credit day', { min: 1, max: 31 });
  const result = await pool.query(
    `INSERT INTO fs_income_sources (user_id, name, category, amount, credit_day)
     VALUES ($1,$2,$3,$4,$5) RETURNING *`,
    [req.user.id, name, category, amount, creditDay]
  );
  await refreshAlerts(req.user.id, 'personal');
  res.status(201).json({ incomeSource: mapIncomeSource(result.rows[0]) });
}));

router.put('/income/:id', asyncRoute(async (req, res) => {
  const id = cleanUuid(req.params.id, 'Income source ID');
  const existing = await pool.query('SELECT * FROM fs_income_sources WHERE id = $1 AND user_id = $2', [id, req.user.id]);
  if (!existing.rowCount) throw notFound('Income source not found.');
  const row = existing.rows[0];
  const name = req.body?.name !== undefined ? cleanText(req.body.name, 'Income source name', 120) : row.name;
  const category = req.body?.category !== undefined ? cleanIncomeCategory(req.body.category) : row.category;
  const amount = req.body?.amount !== undefined ? cleanAmount(req.body.amount) : Number(row.amount);
  const creditDay = req.body?.creditDay !== undefined
    ? cleanInt(req.body.creditDay, 'Credit day', { min: 1, max: 31 })
    : row.credit_day;
  const result = await pool.query(
    `UPDATE fs_income_sources
     SET name = $1, category = $2, amount = $3, credit_day = $4, updated_at = NOW()
     WHERE id = $5 AND user_id = $6 RETURNING *`,
    [name, category, amount, creditDay, id, req.user.id]
  );
  await refreshAlerts(req.user.id, 'personal');
  res.json({ incomeSource: mapIncomeSource(result.rows[0]) });
}));

router.delete('/income/:id', asyncRoute(async (req, res) => {
  const id = cleanUuid(req.params.id, 'Income source ID');
  const result = await pool.query('DELETE FROM fs_income_sources WHERE id = $1 AND user_id = $2 RETURNING id', [id, req.user.id]);
  if (!result.rowCount) throw notFound('Income source not found.');
  await refreshAlerts(req.user.id, 'personal');
  res.json({ deleted: true });
}));

// ---------------------------------------------------------------------------
// Savings goals
// ---------------------------------------------------------------------------
function goalPayload(body, existing = null) {
  const targetAmount = body.targetAmount !== undefined
    ? cleanAmount(body.targetAmount)
    : Number(existing?.target_amount);
  const savedAmount = body.savedAmount !== undefined
    ? cleanAmount(body.savedAmount, { allowZero: true })
    : Number(existing?.saved_amount || 0);
  const monthlyContribution = body.monthlyContribution !== undefined
    ? cleanAmount(body.monthlyContribution, { allowZero: true })
    : Number(existing?.monthly_contribution || 0);
  const name = body.name !== undefined ? cleanText(body.name, 'Goal name', 120) : existing.name;
  const targetDate = body.targetDate !== undefined
    ? cleanDate(body.targetDate, 'Target date', { optional: true })
    : (existing?.target_date || null);
  const color = cleanColor(body.color, existing?.color || '#10b981');
  if (targetDate && targetDate < todayInTimeZone()) {
    throw badRequest('Target date cannot be in the past.');
  }
  return { name, targetAmount, savedAmount, monthlyContribution, targetDate, color };
}

router.post('/goals', asyncRoute(async (req, res) => {
  const payload = goalPayload(req.body || {});
  const result = await pool.query(
    `INSERT INTO fs_goals (user_id, mode, name, target_amount, saved_amount, monthly_contribution, target_date, color)
     VALUES ($1,'personal',$2,$3,$4,$5,$6,$7) RETURNING *`,
    [req.user.id, payload.name, payload.targetAmount, payload.savedAmount, payload.monthlyContribution, payload.targetDate, payload.color]
  );
  await refreshAlerts(req.user.id, 'personal');
  res.status(201).json({ goal: mapGoal(result.rows[0]) });
}));

router.put('/goals/:id', asyncRoute(async (req, res) => {
  const id = cleanUuid(req.params.id, 'Goal ID');
  const existing = await pool.query("SELECT * FROM fs_goals WHERE id = $1 AND user_id = $2 AND mode = 'personal'", [id, req.user.id]);
  if (!existing.rowCount) throw notFound('Savings goal not found.');
  const payload = goalPayload(req.body || {}, existing.rows[0]);
  const result = await pool.query(
    `UPDATE fs_goals
     SET name = $1, target_amount = $2, saved_amount = $3, monthly_contribution = $4,
         target_date = $5, color = $6, updated_at = NOW()
     WHERE id = $7 AND user_id = $8 RETURNING *`,
    [payload.name, payload.targetAmount, payload.savedAmount, payload.monthlyContribution, payload.targetDate, payload.color, id, req.user.id]
  );
  await refreshAlerts(req.user.id, 'personal');
  res.json({ goal: mapGoal(result.rows[0]) });
}));

router.post('/goals/:id/funds', asyncRoute(async (req, res) => {
  const id = cleanUuid(req.params.id, 'Goal ID');
  const amount = cleanAmount(req.body?.amount);
  const existing = await pool.query("SELECT * FROM fs_goals WHERE id = $1 AND user_id = $2 AND mode = 'personal'", [id, req.user.id]);
  if (!existing.rowCount) throw notFound('Savings goal not found.');
  const result = await pool.query(
    'UPDATE fs_goals SET saved_amount = saved_amount + $1, updated_at = NOW() WHERE id = $2 AND user_id = $3 RETURNING *',
    [amount, id, req.user.id]
  );
  await refreshAlerts(req.user.id, 'personal');
  res.json({ goal: mapGoal(result.rows[0]) });
}));

router.delete('/goals/:id', asyncRoute(async (req, res) => {
  const id = cleanUuid(req.params.id, 'Goal ID');
  const result = await pool.query("DELETE FROM fs_goals WHERE id = $1 AND user_id = $2 AND mode = 'personal' RETURNING id", [id, req.user.id]);
  if (!result.rowCount) throw notFound('Savings goal not found.');
  await refreshAlerts(req.user.id, 'personal');
  res.json({ deleted: true });
}));

// ---------------------------------------------------------------------------
// Recurring bills / upcoming obligations (shared by both modes)
// ---------------------------------------------------------------------------
function billPayload(body, mode, existing = null) {
  const name = body.name !== undefined ? cleanText(body.name, 'Bill name', 120) : existing.name;
  const amount = body.amount !== undefined ? cleanAmount(body.amount) : Number(existing.amount);
  const category = body.category !== undefined
    ? cleanText(body.category, 'Category', 80)
    : existing.category;
  if (!isKnownCategory(mode, 'expense', category)) {
    throw badRequest(`Bill category must be one of: ${categoriesFor(mode, 'expense').map(item => item.name).join(', ')}.`);
  }
  const nextDueDate = body.nextDueDate !== undefined
    ? cleanDate(body.nextDueDate, 'Next due date')
    : existing.next_due_date;
  const frequency = body.frequency !== undefined
    ? cleanEnum(body.frequency, 'Frequency', FREQUENCIES)
    : (existing?.frequency || 'monthly');
  const autoPay = cleanBoolean(body.autoPay, existing ? Boolean(existing.auto_pay) : false);
  return { name, amount, category, nextDueDate, frequency, autoPay };
}

router.post('/bills', asyncRoute(async (req, res) => {
  const mode = cleanMode(req.body?.mode || req.user.mode || 'personal');
  const payload = billPayload(req.body || {}, mode);
  const result = await pool.query(
    `INSERT INTO fs_recurring_bills (user_id, mode, name, amount, category, next_due_date, frequency, auto_pay)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
    [req.user.id, mode, payload.name, payload.amount, payload.category, payload.nextDueDate, payload.frequency, payload.autoPay]
  );
  await refreshAlerts(req.user.id, mode);
  res.status(201).json({ bill: mapRecurringBill(result.rows[0]) });
}));

router.put('/bills/:id', asyncRoute(async (req, res) => {
  const id = cleanUuid(req.params.id, 'Bill ID');
  const existing = await pool.query('SELECT * FROM fs_recurring_bills WHERE id = $1 AND user_id = $2', [id, req.user.id]);
  if (!existing.rowCount) throw notFound('Recurring bill not found.');
  const row = existing.rows[0];
  const payload = billPayload(req.body || {}, row.mode, row);
  const result = await pool.query(
    `UPDATE fs_recurring_bills
     SET name = $1, amount = $2, category = $3, next_due_date = $4, frequency = $5, auto_pay = $6, updated_at = NOW()
     WHERE id = $7 AND user_id = $8 RETURNING *`,
    [payload.name, payload.amount, payload.category, payload.nextDueDate, payload.frequency, payload.autoPay, id, req.user.id]
  );
  await refreshAlerts(req.user.id, row.mode);
  res.json({ bill: mapRecurringBill(result.rows[0]) });
}));

router.post('/bills/:id/pay', asyncRoute(async (req, res) => {
  const id = cleanUuid(req.params.id, 'Bill ID');
  const existing = await pool.query('SELECT * FROM fs_recurring_bills WHERE id = $1 AND user_id = $2', [id, req.user.id]);
  if (!existing.rowCount) throw notFound('Recurring bill not found.');
  const bill = existing.rows[0];
  const today = todayInTimeZone();
  const method = bill.auto_pay ? 'Auto Debit' : 'Other';
  if (!PAYMENT_METHODS.includes(method)) throw badRequest('Invalid payment method.');
  const inserted = await pool.query(
    `INSERT INTO fs_transactions
       (user_id, mode, type, amount, category, description, date, payment_method, notes, source)
     VALUES ($1,$2,'expense',$3,$4,$5,$6,$7,$8,'recurring_bill') RETURNING *`,
    [
      req.user.id,
      bill.mode,
      Number(bill.amount),
      bill.category,
      `${bill.name} (recurring bill)`.slice(0, 200),
      today,
      method,
      `Marked paid from recurring bills. Previous due date: ${bill.next_due_date}.`,
    ]
  );
  let nextDueDate = bill.next_due_date;
  if (bill.frequency === 'weekly') nextDueDate = addDays(bill.next_due_date, 7);
  else if (bill.frequency === 'monthly') nextDueDate = addMonths(bill.next_due_date, 1);
  else if (bill.frequency === 'quarterly') nextDueDate = addMonths(bill.next_due_date, 3);
  else if (bill.frequency === 'yearly') nextDueDate = addMonths(bill.next_due_date, 12);
  if (bill.frequency !== 'one-time') {
    await pool.query('UPDATE fs_recurring_bills SET next_due_date = $1, updated_at = NOW() WHERE id = $2 AND user_id = $3', [nextDueDate, id, req.user.id]);
  } else {
    await pool.query('DELETE FROM fs_recurring_bills WHERE id = $1 AND user_id = $2', [id, req.user.id]);
  }
  await refreshAlerts(req.user.id, bill.mode);
  res.json({ paid: true, transactionId: inserted.rows[0].id, nextDueDate: bill.frequency === 'one-time' ? null : nextDueDate });
}));

router.delete('/bills/:id', asyncRoute(async (req, res) => {
  const id = cleanUuid(req.params.id, 'Bill ID');
  const result = await pool.query('DELETE FROM fs_recurring_bills WHERE id = $1 AND user_id = $2 RETURNING id, mode', [id, req.user.id]);
  if (!result.rowCount) throw notFound('Recurring bill not found.');
  await refreshAlerts(req.user.id, result.rows[0].mode);
  res.json({ deleted: true });
}));

export default router;
