import { Router } from 'express';
import { pool } from '../db/pool.js';
import {
  asyncRoute,
  cleanAmount,
  cleanDate,
  cleanTags,
  cleanText,
  cleanUuid,
  userId,
  badRequest,
} from '../utils/http.js';
import { billShape, goalShape, transactionShape } from '../utils/serializers.js';

const router = Router();
const FREQUENCIES = new Set(['weekly', 'monthly', 'quarterly', 'yearly']);

function todayDateKey() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: process.env.APP_TIME_ZONE || 'Asia/Kolkata',
    year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date());
  const value = type => parts.find(part => part.type === type)?.value;
  return `${value('year')}-${value('month')}-${value('day')}`;
}

function cleanTransactionFields(body, { partial = false } = {}) {
  const values = {};
  const fields = {
    description: value => cleanText(value, 'Description', 180),
    amount: value => cleanAmount(value),
    type: value => {
      if (!['income', 'expense'].includes(value)) throw badRequest('Transaction type must be income or expense.');
      return value;
    },
    category: value => cleanText(value, 'Category', 60),
    date: value => cleanDate(value),
    paymentMethod: value => cleanText(value, 'Payment method', 60),
    notes: value => cleanText(value, 'Notes', 2000, { required: false }),
    tags: cleanTags,
    isRecurring: value => {
      if (typeof value !== 'boolean') throw badRequest('Recurring status must be true or false.');
      return value;
    },
    isFixedExpense: value => {
      if (typeof value !== 'boolean') throw badRequest('Fixed-expense status must be true or false.');
      return value;
    },
  };

  for (const [key, validate] of Object.entries(fields)) {
    if (body[key] !== undefined) values[key] = validate(body[key]);
    else if (!partial && ['description', 'amount', 'type', 'category'].includes(key)) {
      throw badRequest(`${key[0].toUpperCase()}${key.slice(1)} is required.`);
    }
  }

  if (!partial) {
    values.date ??= todayDateKey();
    values.paymentMethod ??= 'Cash';
    values.notes ??= '';
    values.tags ??= [];
    values.isRecurring ??= false;
    values.isFixedExpense ??= false;
  }
  if (values.type === 'income') values.isFixedExpense = false;
  return values;
}

function cleanGoalFields(body, { partial = false } = {}) {
  const fields = {
    name: value => cleanText(value, 'Goal name', 120),
    targetAmount: value => cleanAmount(value),
    currentAmount: value => cleanAmount(value, { allowZero: true }),
    targetDate: value => cleanDate(value, 'Target date', { optional: true }),
    color: value => cleanText(value, 'Goal color', 20),
    iconName: value => cleanText(value, 'Goal icon', 40),
    notes: value => cleanText(value, 'Goal notes', 1000, { required: false }),
  };
  const output = {};
  for (const [key, validate] of Object.entries(fields)) {
    if (body[key] !== undefined) output[key] = validate(body[key]);
    else if (!partial && ['name', 'targetAmount'].includes(key)) throw badRequest(`${key} is required.`);
  }
  if (!partial) {
    output.currentAmount ??= 0;
    output.targetDate ??= null;
    output.color ??= '#10b981';
    output.iconName ??= 'Target';
    output.notes ??= '';
  }
  return output;
}

function cleanBillFields(body, { partial = false } = {}) {
  const fields = {
    name: value => cleanText(value, 'Bill name', 120),
    amount: value => cleanAmount(value),
    category: value => cleanText(value, 'Category', 60),
    frequency: value => {
      if (!FREQUENCIES.has(value)) throw badRequest('Frequency must be weekly, monthly, quarterly or yearly.');
      return value;
    },
    nextDueDate: value => cleanDate(value, 'Next due date'),
    autoPay: value => {
      if (typeof value !== 'boolean') throw badRequest('Auto-pay must be true or false.');
      return value;
    },
  };
  const output = {};
  for (const [key, validate] of Object.entries(fields)) {
    if (body[key] !== undefined) output[key] = validate(body[key]);
    else if (!partial && ['name', 'amount', 'category'].includes(key)) throw badRequest(`${key} is required.`);
  }
  if (!partial) {
    output.frequency ??= 'monthly';
    output.nextDueDate ??= todayDateKey();
    output.autoPay ??= false;
  }
  return output;
}

router.get('/transactions', asyncRoute(async (req, res) => {
  const { rows } = await pool.query(
    'SELECT * FROM transactions WHERE user_id=$1 ORDER BY date DESC, created_at DESC',
    [userId(req)]
  );
  res.json(rows.map(transactionShape));
}));

router.post('/transactions', asyncRoute(async (req, res) => {
  const b = cleanTransactionFields(req.body || {});
  const { rows } = await pool.query(`
    INSERT INTO transactions
      (user_id,description,amount,type,category,date,payment_method,notes,tags,is_recurring,is_fixed_expense)
    VALUES ($1,$2,$3,$4,$5,$6::date,$7,$8,$9::jsonb,$10,$11)
    RETURNING *`, [
    userId(req), b.description, b.amount, b.type, b.category, b.date,
    b.paymentMethod, b.notes, JSON.stringify(b.tags), b.isRecurring, b.isFixedExpense,
  ]);
  res.status(201).json(transactionShape(rows[0]));
}));

router.put('/transactions/:id', asyncRoute(async (req, res) => {
  const id = cleanUuid(req.params.id, 'Transaction ID');
  const b = cleanTransactionFields(req.body || {}, { partial: true });
  const columns = {
    description: 'description', amount: 'amount', type: 'type', category: 'category',
    date: 'date', paymentMethod: 'payment_method', notes: 'notes', tags: 'tags',
    isRecurring: 'is_recurring', isFixedExpense: 'is_fixed_expense',
  };
  const values = [];
  const assignments = [];
  for (const [key, value] of Object.entries(b)) {
    values.push(key === 'tags' ? JSON.stringify(value) : value);
    assignments.push(`${columns[key]}=$${values.length}${key === 'tags' ? '::jsonb' : ''}`);
  }
  if (!assignments.length) throw badRequest('No changes supplied.');
  values.push(id, userId(req));
  const { rows } = await pool.query(
    `UPDATE transactions SET ${assignments.join(',')} WHERE id=$${values.length - 1} AND user_id=$${values.length} RETURNING *`,
    values
  );
  if (!rows[0]) return res.status(404).json({ error: 'Transaction not found.' });
  res.json(transactionShape(rows[0]));
}));

router.delete('/transactions/:id', asyncRoute(async (req, res) => {
  const id = cleanUuid(req.params.id, 'Transaction ID');
  const result = await pool.query('DELETE FROM transactions WHERE id=$1 AND user_id=$2', [id, userId(req)]);
  if (!result.rowCount) return res.status(404).json({ error: 'Transaction not found.' });
  res.json({ success: true });
}));

router.get('/budgets', asyncRoute(async (req, res) => {
  const { rows } = await pool.query(
    'SELECT category,monthly_limit,color FROM budgets WHERE user_id=$1 ORDER BY category',
    [userId(req)]
  );
  res.json(rows.map(row => ({ category: row.category, monthlyLimit: Number(row.monthly_limit), color: row.color })));
}));

router.put('/budgets/:category', asyncRoute(async (req, res) => {
  const category = cleanText(req.params.category, 'Category', 60);
  const limit = cleanAmount(req.body?.monthlyLimit, { allowZero: true });
  const { rows } = await pool.query(`
    INSERT INTO budgets(user_id,category,monthly_limit)
    VALUES($1,$2,$3)
    ON CONFLICT(user_id,category) DO UPDATE SET monthly_limit=EXCLUDED.monthly_limit
    RETURNING category,monthly_limit,color`, [userId(req), category, limit]);
  res.json({ category: rows[0].category, monthlyLimit: Number(rows[0].monthly_limit), color: rows[0].color });
}));

router.get('/goals', asyncRoute(async (req, res) => {
  const { rows } = await pool.query(
    'SELECT * FROM savings_goals WHERE user_id=$1 ORDER BY target_date NULLS LAST',
    [userId(req)]
  );
  res.json(rows.map(goalShape));
}));

router.post('/goals', asyncRoute(async (req, res) => {
  const b = cleanGoalFields(req.body || {});
  const { rows } = await pool.query(`
    INSERT INTO savings_goals(user_id,name,target_amount,current_amount,target_date,color,icon_name,notes)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`, [
    userId(req), b.name, b.targetAmount, b.currentAmount, b.targetDate,
    b.color, b.iconName, b.notes,
  ]);
  res.status(201).json(goalShape(rows[0]));
}));

router.put('/goals/:id', asyncRoute(async (req, res) => {
  const id = cleanUuid(req.params.id, 'Goal ID');
  const b = cleanGoalFields(req.body || {}, { partial: true });
  const columns = {
    name: 'name', targetAmount: 'target_amount', currentAmount: 'current_amount',
    targetDate: 'target_date', color: 'color', iconName: 'icon_name', notes: 'notes',
  };
  const values = [];
  const assignments = [];
  for (const [key, value] of Object.entries(b)) {
    values.push(value);
    assignments.push(`${columns[key]}=$${values.length}`);
  }
  if (!assignments.length) throw badRequest('No changes supplied.');
  values.push(id, userId(req));
  const { rows } = await pool.query(
    `UPDATE savings_goals SET ${assignments.join(',')} WHERE id=$${values.length - 1} AND user_id=$${values.length} RETURNING *`,
    values
  );
  if (!rows[0]) return res.status(404).json({ error: 'Goal not found.' });
  res.json(goalShape(rows[0]));
}));

router.delete('/goals/:id', asyncRoute(async (req, res) => {
  const id = cleanUuid(req.params.id, 'Goal ID');
  const result = await pool.query('DELETE FROM savings_goals WHERE id=$1 AND user_id=$2', [id, userId(req)]);
  if (!result.rowCount) return res.status(404).json({ error: 'Goal not found.' });
  res.json({ success: true });
}));

router.get('/recurring', asyncRoute(async (req, res) => {
  const { rows } = await pool.query(
    'SELECT * FROM recurring_bills WHERE user_id=$1 ORDER BY next_due_date',
    [userId(req)]
  );
  res.json(rows.map(billShape));
}));

router.post('/recurring', asyncRoute(async (req, res) => {
  const b = cleanBillFields(req.body || {});
  const { rows } = await pool.query(`
    INSERT INTO recurring_bills(user_id,name,amount,category,frequency,next_due_date,auto_pay)
    VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *`, [
    userId(req), b.name, b.amount, b.category, b.frequency,
    b.nextDueDate, b.autoPay,
  ]);
  res.status(201).json(billShape(rows[0]));
}));

router.put('/recurring/:id', asyncRoute(async (req, res) => {
  const id = cleanUuid(req.params.id, 'Bill ID');
  const b = cleanBillFields(req.body || {}, { partial: true });
  const columns = {
    name: 'name', amount: 'amount', category: 'category', frequency: 'frequency',
    nextDueDate: 'next_due_date', autoPay: 'auto_pay',
  };
  const values = [];
  const assignments = [];
  for (const [key, value] of Object.entries(b)) {
    values.push(value);
    assignments.push(`${columns[key]}=$${values.length}`);
  }
  if (!assignments.length) throw badRequest('No changes supplied.');
  values.push(id, userId(req));
  const { rows } = await pool.query(
    `UPDATE recurring_bills SET ${assignments.join(',')} WHERE id=$${values.length - 1} AND user_id=$${values.length} RETURNING *`,
    values
  );
  if (!rows[0]) return res.status(404).json({ error: 'Bill not found.' });
  res.json(billShape(rows[0]));
}));

router.delete('/recurring/:id', asyncRoute(async (req, res) => {
  const id = cleanUuid(req.params.id, 'Bill ID');
  const result = await pool.query('DELETE FROM recurring_bills WHERE id=$1 AND user_id=$2', [id, userId(req)]);
  if (!result.rowCount) return res.status(404).json({ error: 'Bill not found.' });
  res.json({ success: true });
}));

router.get('/salary-plan', asyncRoute(async (req, res) => {
  const { rows } = await pool.query(
    'SELECT monthly_salary,savings_target,fixed_expenses FROM salary_plans WHERE user_id=$1',
    [userId(req)]
  );
  const row = rows[0] || {};
  res.json({
    monthlySalary: Number(row.monthly_salary || 0),
    savingsTarget: Number(row.savings_target || 0),
    fixedExpenses: row.fixed_expenses || [],
  });
}));

router.put('/salary-plan', asyncRoute(async (req, res) => {
  const body = req.body || {};
  const salary = cleanAmount(body.monthlySalary, { allowZero: true });
  const savings = cleanAmount(body.savingsTarget, { allowZero: true });
  if (!Array.isArray(body.fixedExpenses) || body.fixedExpenses.length > 40) {
    throw badRequest('Add no more than 40 mandatory expenses.');
  }

  const expenses = body.fixedExpenses.map((item, index) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw badRequest(`Mandatory expense ${index + 1} is invalid.`);
    }
    const id = typeof item.id === 'string' && item.id.trim() && item.id.length <= 80
      ? item.id.trim()
      : `fixed-${index + 1}`;
    return {
      id,
      name: cleanText(item.name, 'Mandatory expense name', 80),
      amount: cleanAmount(item.amount),
    };
  });
  if (new Set(expenses.map(item => item.id)).size !== expenses.length) {
    throw badRequest('Mandatory expense IDs must be unique.');
  }

  const fixedTotal = expenses.reduce((total, item) => total + item.amount, 0);
  if (savings > salary) throw badRequest('Savings target cannot exceed monthly salary.');
  if (fixedTotal + savings > salary) {
    throw badRequest('Fixed expenses and savings target cannot exceed monthly salary.');
  }

  const { rows } = await pool.query(`
    INSERT INTO salary_plans(user_id,monthly_salary,savings_target,fixed_expenses,updated_at)
    VALUES($1,$2,$3,$4::jsonb,NOW())
    ON CONFLICT(user_id) DO UPDATE SET
      monthly_salary=EXCLUDED.monthly_salary,
      savings_target=EXCLUDED.savings_target,
      fixed_expenses=EXCLUDED.fixed_expenses,
      updated_at=NOW()
    RETURNING monthly_salary,savings_target,fixed_expenses`, [
    userId(req), salary, savings, JSON.stringify(expenses),
  ]);
  res.json({
    monthlySalary: Number(rows[0].monthly_salary),
    savingsTarget: Number(rows[0].savings_target),
    fixedExpenses: rows[0].fixed_expenses,
  });
}));

export default router;
