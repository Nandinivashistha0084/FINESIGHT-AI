import { Router } from 'express';
import { pool } from '../db/pool.js';
import {
  asyncRoute,
  badRequest,
  cleanAmount,
  cleanBoolean,
  cleanDate,
  cleanEnum,
  cleanMode,
  cleanText,
  cleanUuid,
  httpError,
  notFound,
} from '../utils/http.js';
import { PAYMENT_METHODS, categoryColor, categoriesFor, isKnownCategory } from '../finance/constants.js';
import { mapBudget, mapTransaction } from '../utils/serializers.js';
import { refreshAlerts } from '../services/notificationService.js';

const router = Router();

function validatePaymentMethod(value) {
  if (value === undefined || value === null || value === '') return 'Other';
  const method = cleanText(value, 'Payment method', 60);
  if (!PAYMENT_METHODS.includes(method)) {
    throw badRequest(`Payment method must be one of: ${PAYMENT_METHODS.join(', ')}.`);
  }
  return method;
}

function validateCategory(mode, type, value) {
  if (typeof value !== 'string' || !isKnownCategory(mode, type, value.trim())) {
    const allowed = categoriesFor(mode, type).map(item => item.name).join(', ');
    throw badRequest(`Category must be one of: ${allowed}.`);
  }
  return value.trim();
}

router.post('/transactions', asyncRoute(async (req, res) => {
  const mode = cleanMode(req.body?.mode || req.user.mode || 'personal');
  const type = cleanEnum(req.body?.type, 'Transaction type', ['income', 'expense']);
  const amount = cleanAmount(req.body?.amount);
  const category = validateCategory(mode, type, req.body?.category);
  const description = cleanText(req.body?.description, 'Description', 200);
  const date = cleanDate(req.body?.date, 'Transaction date');
  const paymentMethod = validatePaymentMethod(req.body?.paymentMethod);
  const reference = req.body?.reference ? cleanText(req.body.reference, 'Reference', 140) : null;
  const notes = req.body?.notes ? cleanText(req.body.notes, 'Notes', 500) : '';

  const result = await pool.query(
    `INSERT INTO fs_transactions
       (user_id, mode, type, amount, category, description, date, payment_method, reference, notes, source)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'manual')
     RETURNING *`,
    [req.user.id, mode, type, amount, category, description, date, paymentMethod, reference, notes]
  );
  await refreshAlerts(req.user.id, mode);
  res.status(201).json({ transaction: mapTransaction(result.rows[0]) });
}));

router.put('/transactions/:id', asyncRoute(async (req, res) => {
  const id = cleanUuid(req.params.id, 'Transaction ID');
  const existing = await pool.query('SELECT * FROM fs_transactions WHERE id = $1 AND user_id = $2', [id, req.user.id]);
  if (!existing.rowCount) throw notFound('Transaction not found.');
  const row = existing.rows[0];
  const mode = row.mode;
  const type = req.body?.type !== undefined
    ? cleanEnum(req.body.type, 'Transaction type', ['income', 'expense'])
    : row.type;
  const amount = req.body?.amount !== undefined ? cleanAmount(req.body.amount) : Number(row.amount);
  const category = req.body?.category !== undefined
    ? validateCategory(mode, type, req.body.category)
    : (type !== row.type ? validateCategory(mode, type, row.category) : row.category);
  const description = req.body?.description !== undefined
    ? cleanText(req.body.description, 'Description', 200)
    : row.description;
  const date = req.body?.date !== undefined ? cleanDate(req.body.date, 'Transaction date') : row.date;
  const paymentMethod = req.body?.paymentMethod !== undefined
    ? validatePaymentMethod(req.body.paymentMethod)
    : row.payment_method;
  const reference = req.body?.reference !== undefined
    ? (req.body.reference ? cleanText(req.body.reference, 'Reference', 140) : null)
    : row.reference;
  const notes = req.body?.notes !== undefined
    ? cleanText(String(req.body.notes || ''), 'Notes', 500, { required: false })
    : row.notes;

  const result = await pool.query(
    `UPDATE fs_transactions
     SET type = $1, amount = $2, category = $3, description = $4, date = $5,
         payment_method = $6, reference = $7, notes = $8, updated_at = NOW()
     WHERE id = $9 AND user_id = $10
     RETURNING *`,
    [type, amount, category, description, date, paymentMethod, reference, notes, id, req.user.id]
  );
  await refreshAlerts(req.user.id, mode);
  res.json({ transaction: mapTransaction(result.rows[0]) });
}));

router.delete('/transactions/:id', asyncRoute(async (req, res) => {
  const id = cleanUuid(req.params.id, 'Transaction ID');
  const existing = await pool.query('SELECT * FROM fs_transactions WHERE id = $1 AND user_id = $2', [id, req.user.id]);
  if (!existing.rowCount) throw notFound('Transaction not found.');
  const row = existing.rows[0];
  if (['invoice_payment', 'vendor_bill_payment', 'advance'].includes(row.source)) {
    throw httpError(409, 'This ledger entry belongs to an invoice payment, vendor payment or advance and cannot be deleted separately.');
  }
  await pool.query('DELETE FROM fs_transactions WHERE id = $1 AND user_id = $2', [id, req.user.id]);
  await refreshAlerts(req.user.id, row.mode);
  res.json({ deleted: true });
}));

const routerBudgets = Router();

routerBudgets.put('/budgets', asyncRoute(async (req, res) => {
  const mode = cleanMode(req.body?.mode || req.user.mode || 'personal');
  const category = validateCategory(mode, 'expense', req.body?.category);
  const monthlyLimit = cleanAmount(req.body?.monthlyLimit, { allowZero: true });
  const isFixed = cleanBoolean(req.body?.isFixed, false);
  const color = typeof req.body?.color === 'string' && /^#[0-9a-f]{6}$/i.test(req.body.color)
    ? req.body.color
    : categoryColor(category);
  const result = await pool.query(
    `INSERT INTO fs_budgets (user_id, mode, category, monthly_limit, is_fixed, color)
     VALUES ($1,$2,$3,$4,$5,$6)
     ON CONFLICT (user_id, mode, category) DO UPDATE SET
       monthly_limit = EXCLUDED.monthly_limit,
       is_fixed = EXCLUDED.is_fixed,
       color = EXCLUDED.color,
       updated_at = NOW()
     RETURNING *`,
    [req.user.id, mode, category, monthlyLimit, isFixed, color]
  );
  await refreshAlerts(req.user.id, mode);
  res.json({ budget: mapBudget(result.rows[0]) });
}));

routerBudgets.delete('/budgets/:category', asyncRoute(async (req, res) => {
  const mode = cleanMode(req.query.mode || req.user.mode || 'personal');
  const category = cleanText(req.params.category, 'Category', 80);
  const result = await pool.query(
    'DELETE FROM fs_budgets WHERE user_id = $1 AND mode = $2 AND category = $3 RETURNING id',
    [req.user.id, mode, category]
  );
  if (!result.rowCount) throw notFound('Budget not found.');
  await refreshAlerts(req.user.id, mode);
  res.json({ deleted: true });
}));

export { routerBudgets };
export default router;
