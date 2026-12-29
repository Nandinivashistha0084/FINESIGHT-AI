import { Router } from 'express';
import { pool } from '../db/pool.js';
import {
  asyncRoute,
  badRequest,
  cleanAmount,
  cleanDate,
  cleanEmail,
  cleanEnum,
  cleanMode,
  cleanText,
  cleanUuid,
  httpError,
  notFound,
} from '../utils/http.js';
import {
  PAYMENT_METHODS,
  categoryColor,
  categoriesFor,
  isKnownCategory,
} from '../finance/constants.js';
import { todayInTimeZone } from '../utils/dates.js';
import {
  mapBillPayment,
  mapClient,
  mapInvoice,
  mapInvoicePayment,
  mapVendor,
  mapVendorBill,
} from '../utils/serializers.js';
import {
  applyAdvance,
  createAdvance,
  nextDocumentNumber,
  recordBillPayment,
  recordInvoicePayment,
} from '../services/businessService.js';
import { refreshAlerts } from '../services/notificationService.js';

const router = Router();

const cleanOptionalText = (value, label, max) =>
  cleanText(value === null || value === undefined ? '' : String(value), label, max, { required: false });

function cleanMethod(value) {
  const method = value === undefined || value === null || value === '' ? 'Bank Transfer' : cleanText(value, 'Payment method', 60);
  if (!PAYMENT_METHODS.includes(method)) throw badRequest(`Payment method must be one of: ${PAYMENT_METHODS.join(', ')}.`);
  return method;
}

function cleanBusinessCategory(value) {
  const category = value === undefined || value === null || value === '' ? 'Vendor Payments' : cleanText(value, 'Category', 80);
  if (!isKnownCategory('business', 'expense', category)) {
    throw badRequest(`Category must be one of: ${categoriesFor('business', 'expense').map(item => item.name).join(', ')}.`);
  }
  return category;
}

// ---------------------------------------------------------------------------
// Clients
// ---------------------------------------------------------------------------
function clientPayload(body, existing = null) {
  return {
    name: body.name !== undefined ? cleanText(body.name, 'Client name', 120) : existing.name,
    company: body.company !== undefined ? cleanOptionalText(body.company, 'Company', 140) : (existing?.company || ''),
    email: body.email !== undefined ? cleanEmail(body.email, 'Client email', { optional: true }) : (existing?.email || ''),
    phone: body.phone !== undefined ? cleanOptionalText(body.phone, 'Phone', 40) : (existing?.phone || ''),
    notes: body.notes !== undefined ? cleanOptionalText(body.notes, 'Notes', 1000) : (existing?.notes || ''),
  };
}

router.post('/clients', asyncRoute(async (req, res) => {
  const p = clientPayload(req.body || {});
  const result = await pool.query(
    `INSERT INTO fs_clients (user_id, name, company, email, phone, notes)
     VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
    [req.user.id, p.name, p.company, p.email, p.phone, p.notes]
  );
  res.status(201).json({ client: mapClient(result.rows[0]) });
}));

router.put('/clients/:id', asyncRoute(async (req, res) => {
  const id = cleanUuid(req.params.id, 'Client ID');
  const existing = await pool.query('SELECT * FROM fs_clients WHERE id = $1 AND user_id = $2', [id, req.user.id]);
  if (!existing.rowCount) throw notFound('Client not found.');
  const p = clientPayload(req.body || {}, existing.rows[0]);
  const result = await pool.query(
    `UPDATE fs_clients SET name=$1, company=$2, email=$3, phone=$4, notes=$5, updated_at=NOW()
     WHERE id=$6 AND user_id=$7 RETURNING *`,
    [p.name, p.company, p.email, p.phone, p.notes, id, req.user.id]
  );
  res.json({ client: mapClient(result.rows[0]) });
}));

router.delete('/clients/:id', asyncRoute(async (req, res) => {
  const id = cleanUuid(req.params.id, 'Client ID');
  const existing = await pool.query('SELECT id FROM fs_clients WHERE id = $1 AND user_id = $2', [id, req.user.id]);
  if (!existing.rowCount) throw notFound('Client not found.');
  const [invoices, advances] = await Promise.all([
    pool.query('SELECT 1 FROM fs_invoices WHERE client_id = $1 AND user_id = $2 LIMIT 1', [id, req.user.id]),
    pool.query("SELECT 1 FROM fs_advances WHERE party_id = $1 AND party_type = 'client' AND user_id = $2 LIMIT 1", [id, req.user.id]),
  ]);
  if (invoices.rowCount || advances.rowCount) {
    throw httpError(409, 'This client has invoices or advance records. Keep the client for audit history.');
  }
  await pool.query('DELETE FROM fs_clients WHERE id = $1 AND user_id = $2', [id, req.user.id]);
  res.json({ deleted: true });
}));

// ---------------------------------------------------------------------------
// Vendors
// ---------------------------------------------------------------------------
function vendorPayload(body, existing = null) {
  return {
    name: body.name !== undefined ? cleanText(body.name, 'Vendor name', 120) : existing.name,
    category: body.category !== undefined ? cleanOptionalText(body.category, 'Vendor category', 80) || 'General' : (existing?.category || 'General'),
    email: body.email !== undefined ? cleanEmail(body.email, 'Vendor email', { optional: true }) : (existing?.email || ''),
    phone: body.phone !== undefined ? cleanOptionalText(body.phone, 'Phone', 40) : (existing?.phone || ''),
    notes: body.notes !== undefined ? cleanOptionalText(body.notes, 'Notes', 1000) : (existing?.notes || ''),
  };
}

router.post('/vendors', asyncRoute(async (req, res) => {
  const p = vendorPayload(req.body || {});
  const result = await pool.query(
    `INSERT INTO fs_vendors (user_id, name, category, email, phone, notes)
     VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
    [req.user.id, p.name, p.category, p.email, p.phone, p.notes]
  );
  res.status(201).json({ vendor: mapVendor(result.rows[0]) });
}));

router.put('/vendors/:id', asyncRoute(async (req, res) => {
  const id = cleanUuid(req.params.id, 'Vendor ID');
  const existing = await pool.query('SELECT * FROM fs_vendors WHERE id = $1 AND user_id = $2', [id, req.user.id]);
  if (!existing.rowCount) throw notFound('Vendor not found.');
  const p = vendorPayload(req.body || {}, existing.rows[0]);
  const result = await pool.query(
    `UPDATE fs_vendors SET name=$1, category=$2, email=$3, phone=$4, notes=$5, updated_at=NOW()
     WHERE id=$6 AND user_id=$7 RETURNING *`,
    [p.name, p.category, p.email, p.phone, p.notes, id, req.user.id]
  );
  res.json({ vendor: mapVendor(result.rows[0]) });
}));

router.delete('/vendors/:id', asyncRoute(async (req, res) => {
  const id = cleanUuid(req.params.id, 'Vendor ID');
  const existing = await pool.query('SELECT id FROM fs_vendors WHERE id = $1 AND user_id = $2', [id, req.user.id]);
  if (!existing.rowCount) throw notFound('Vendor not found.');
  const [bills, advances] = await Promise.all([
    pool.query('SELECT 1 FROM fs_vendor_bills WHERE vendor_id = $1 AND user_id = $2 LIMIT 1', [id, req.user.id]),
    pool.query("SELECT 1 FROM fs_advances WHERE party_id = $1 AND party_type = 'vendor' AND user_id = $2 LIMIT 1", [id, req.user.id]),
  ]);
  if (bills.rowCount || advances.rowCount) {
    throw httpError(409, 'This vendor has bills or advance records. Keep the vendor for audit history.');
  }
  await pool.query('DELETE FROM fs_vendors WHERE id = $1 AND user_id = $2', [id, req.user.id]);
  res.json({ deleted: true });
}));

// ---------------------------------------------------------------------------
// Invoices (receivables)
// ---------------------------------------------------------------------------
async function uniqueDocumentNumber(userId, kind, requested) {
  let number = requested;
  if (!number) {
    number = await nextDocumentNumber(userId, kind);
  }
  const table = kind === 'bill' ? 'fs_vendor_bills' : 'fs_invoices';
  const column = kind === 'bill' ? 'bill_number' : 'invoice_number';
  const exists = await pool.query(`SELECT 1 FROM ${table} WHERE user_id = $1 AND LOWER(${column}) = LOWER($2)`, [userId, number]);
  if (exists.rowCount) throw httpError(409, `${kind === 'bill' ? 'Bill' : 'Invoice'} number “${number}” already exists. Choose a different number.`);
  return number;
}

router.post('/invoices', asyncRoute(async (req, res) => {
  const clientId = cleanUuid(req.body?.clientId, 'Client');
  const client = await pool.query('SELECT id FROM fs_clients WHERE id = $1 AND user_id = $2', [clientId, req.user.id]);
  if (!client.rowCount) throw notFound('Selected client not found.');
  const amount = cleanAmount(req.body?.amount);
  const issueDate = cleanDate(req.body?.issueDate || todayInTimeZone(), 'Issue date');
  const dueDate = cleanDate(req.body?.dueDate, 'Due date');
  if (dueDate < issueDate) throw badRequest('Due date cannot be before the issue date.');
  const requestedNumber = req.body?.invoiceNumber ? cleanText(req.body.invoiceNumber, 'Invoice number', 40) : null;
  const invoiceNumber = await uniqueDocumentNumber(req.user.id, 'invoice', requestedNumber);
  const notes = cleanOptionalText(req.body?.notes, 'Notes', 1000);
  try {
    const result = await pool.query(
      `INSERT INTO fs_invoices (user_id, client_id, invoice_number, amount, issue_date, due_date, notes)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
      [req.user.id, clientId, invoiceNumber, amount, issueDate, dueDate, notes]
    );
    res.status(201).json({ invoice: mapInvoice(result.rows[0]) });
  } catch (error) {
    if (error.code === '23505') throw httpError(409, 'That invoice number already exists.');
    throw error;
  }
}));

router.put('/invoices/:id', asyncRoute(async (req, res) => {
  const id = cleanUuid(req.params.id, 'Invoice ID');
  const existing = await pool.query('SELECT * FROM fs_invoices WHERE id = $1 AND user_id = $2', [id, req.user.id]);
  if (!existing.rowCount) throw notFound('Invoice not found.');
  const row = existing.rows[0];
  const issueDate = req.body?.issueDate !== undefined ? cleanDate(req.body.issueDate, 'Issue date') : row.issue_date;
  const dueDate = req.body?.dueDate !== undefined ? cleanDate(req.body.dueDate, 'Due date') : row.due_date;
  if (dueDate < issueDate) throw badRequest('Due date cannot be before the issue date.');
  const notes = req.body?.notes !== undefined ? cleanOptionalText(req.body.notes, 'Notes', 1000) : row.notes;
  let amount = Number(row.amount);
  if (req.body?.amount !== undefined && Number(req.body.amount) !== amount) {
    const paid = await pool.query('SELECT COALESCE(SUM(amount), 0) AS paid FROM fs_invoice_payments WHERE invoice_id = $1', [id]);
    amount = cleanAmount(req.body.amount);
    if (amount + 0.005 < Number(paid.rows[0].paid)) {
      throw badRequest('Invoice amount cannot be less than payments already received.');
    }
  }
  let invoiceNumber = row.invoice_number;
  if (req.body?.invoiceNumber !== undefined && req.body.invoiceNumber !== row.invoice_number) {
    const requested = cleanText(req.body.invoiceNumber, 'Invoice number', 40);
    if (requested.toLowerCase() !== row.invoice_number.toLowerCase()) {
      invoiceNumber = await uniqueDocumentNumber(req.user.id, 'invoice', requested);
    }
  }
  try {
    const result = await pool.query(
      `UPDATE fs_invoices SET invoice_number=$1, amount=$2, issue_date=$3, due_date=$4, notes=$5, updated_at=NOW()
       WHERE id=$6 AND user_id=$7 RETURNING *`,
      [invoiceNumber, amount, issueDate, dueDate, notes, id, req.user.id]
    );
    res.json({ invoice: mapInvoice(result.rows[0]) });
  } catch (error) {
    if (error.code === '23505') throw httpError(409, 'That invoice number already exists.');
    throw error;
  }
}));

router.delete('/invoices/:id', asyncRoute(async (req, res) => {
  const id = cleanUuid(req.params.id, 'Invoice ID');
  const existing = await pool.query('SELECT id FROM fs_invoices WHERE id = $1 AND user_id = $2', [id, req.user.id]);
  if (!existing.rowCount) throw notFound('Invoice not found.');
  const payments = await pool.query('SELECT 1 FROM fs_invoice_payments WHERE invoice_id = $1 LIMIT 1', [id]);
  if (payments.rowCount) throw httpError(409, 'Invoices with recorded payments cannot be deleted. Keep them for your audit trail.');
  await pool.query('DELETE FROM fs_invoices WHERE id = $1 AND user_id = $2', [id, req.user.id]);
  res.json({ deleted: true });
}));

router.post('/invoices/:id/payments', asyncRoute(async (req, res) => {
  const invoiceId = cleanUuid(req.params.id, 'Invoice ID');
  const amount = cleanAmount(req.body?.amount);
  const paymentDate = cleanDate(req.body?.paymentDate || todayInTimeZone(), 'Payment date');
  const method = cleanMethod(req.body?.method);
  const reference = req.body?.reference ? cleanText(req.body.reference, 'Reference', 140) : null;
  const kind = req.body?.kind ? cleanEnum(req.body.kind, 'Payment kind', ['advance', 'partial', 'final']) : null;
  const notes = cleanOptionalText(req.body?.notes, 'Notes', 500);
  const expectedSettlementDate = cleanDate(req.body?.expectedSettlementDate, 'Expected settlement date', { optional: true });
  const result = await recordInvoicePayment({
    userId: req.user.id,
    invoiceId,
    amount,
    paymentDate,
    method,
    reference,
    kind,
    notes,
    expectedSettlementDate,
    source: 'invoice_payment',
  });
  await refreshAlerts(req.user.id, 'business');
  res.status(201).json(result);
}));

// ---------------------------------------------------------------------------
// Vendor bills (payables)
// ---------------------------------------------------------------------------
router.post('/vendor-bills', asyncRoute(async (req, res) => {
  const vendorId = cleanUuid(req.body?.vendorId, 'Vendor');
  const vendor = await pool.query('SELECT id FROM fs_vendors WHERE id = $1 AND user_id = $2', [vendorId, req.user.id]);
  if (!vendor.rowCount) throw notFound('Selected vendor not found.');
  const amount = cleanAmount(req.body?.amount);
  const category = cleanBusinessCategory(req.body?.category);
  const issueDate = cleanDate(req.body?.issueDate || todayInTimeZone(), 'Issue date');
  const dueDate = cleanDate(req.body?.dueDate, 'Due date');
  if (dueDate < issueDate) throw badRequest('Due date cannot be before the issue date.');
  const requestedNumber = req.body?.billNumber ? cleanText(req.body.billNumber, 'Bill number', 40) : null;
  const billNumber = await uniqueDocumentNumber(req.user.id, 'bill', requestedNumber);
  const notes = cleanOptionalText(req.body?.notes, 'Notes', 1000);
  try {
    const result = await pool.query(
      `INSERT INTO fs_vendor_bills (user_id, vendor_id, bill_number, category, amount, issue_date, due_date, notes)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
      [req.user.id, vendorId, billNumber, category, amount, issueDate, dueDate, notes]
    );
    res.status(201).json({ bill: mapVendorBill(result.rows[0]) });
  } catch (error) {
    if (error.code === '23505') throw httpError(409, 'That bill number already exists.');
    throw error;
  }
}));

router.put('/vendor-bills/:id', asyncRoute(async (req, res) => {
  const id = cleanUuid(req.params.id, 'Vendor bill ID');
  const existing = await pool.query('SELECT * FROM fs_vendor_bills WHERE id = $1 AND user_id = $2', [id, req.user.id]);
  if (!existing.rowCount) throw notFound('Vendor bill not found.');
  const row = existing.rows[0];
  const issueDate = req.body?.issueDate !== undefined ? cleanDate(req.body.issueDate, 'Issue date') : row.issue_date;
  const dueDate = req.body?.dueDate !== undefined ? cleanDate(req.body.dueDate, 'Due date') : row.due_date;
  if (dueDate < issueDate) throw badRequest('Due date cannot be before the issue date.');
  const notes = req.body?.notes !== undefined ? cleanOptionalText(req.body.notes, 'Notes', 1000) : row.notes;
  const category = req.body?.category !== undefined ? cleanBusinessCategory(req.body.category) : row.category;
  let amount = Number(row.amount);
  if (req.body?.amount !== undefined && Number(req.body.amount) !== amount) {
    const paid = await pool.query('SELECT COALESCE(SUM(amount), 0) AS paid FROM fs_bill_payments WHERE bill_id = $1', [id]);
    amount = cleanAmount(req.body.amount);
    if (amount + 0.005 < Number(paid.rows[0].paid)) {
      throw badRequest('Bill amount cannot be less than payments already made.');
    }
  }
  let billNumber = row.bill_number;
  if (req.body?.billNumber !== undefined && req.body.billNumber !== row.bill_number) {
    const requested = cleanText(req.body.billNumber, 'Bill number', 40);
    if (requested.toLowerCase() !== row.bill_number.toLowerCase()) {
      billNumber = await uniqueDocumentNumber(req.user.id, 'bill', requested);
    }
  }
  try {
    const result = await pool.query(
      `UPDATE fs_vendor_bills SET bill_number=$1, category=$2, amount=$3, issue_date=$4, due_date=$5, notes=$6, updated_at=NOW()
       WHERE id=$7 AND user_id=$8 RETURNING *`,
      [billNumber, category, amount, issueDate, dueDate, notes, id, req.user.id]
    );
    res.json({ bill: mapVendorBill(result.rows[0]) });
  } catch (error) {
    if (error.code === '23505') throw httpError(409, 'That bill number already exists.');
    throw error;
  }
}));

router.delete('/vendor-bills/:id', asyncRoute(async (req, res) => {
  const id = cleanUuid(req.params.id, 'Vendor bill ID');
  const existing = await pool.query('SELECT id FROM fs_vendor_bills WHERE id = $1 AND user_id = $2', [id, req.user.id]);
  if (!existing.rowCount) throw notFound('Vendor bill not found.');
  const payments = await pool.query('SELECT 1 FROM fs_bill_payments WHERE bill_id = $1 LIMIT 1', [id]);
  if (payments.rowCount) throw httpError(409, 'Vendor bills with recorded payments cannot be deleted. Keep them for your audit trail.');
  await pool.query('DELETE FROM fs_vendor_bills WHERE id = $1 AND user_id = $2', [id, req.user.id]);
  res.json({ deleted: true });
}));

router.post('/vendor-bills/:id/payments', asyncRoute(async (req, res) => {
  const billId = cleanUuid(req.params.id, 'Vendor bill ID');
  const amount = cleanAmount(req.body?.amount);
  const paymentDate = cleanDate(req.body?.paymentDate || todayInTimeZone(), 'Payment date');
  const method = cleanMethod(req.body?.method);
  const reference = req.body?.reference ? cleanText(req.body.reference, 'Reference', 140) : null;
  const kind = req.body?.kind ? cleanEnum(req.body.kind, 'Payment kind', ['advance', 'partial', 'final']) : null;
  const notes = cleanOptionalText(req.body?.notes, 'Notes', 500);
  const expectedSettlementDate = cleanDate(req.body?.expectedSettlementDate, 'Expected settlement date', { optional: true });
  const result = await recordBillPayment({
    userId: req.user.id,
    billId,
    amount,
    paymentDate,
    method,
    reference,
    kind,
    notes,
    expectedSettlementDate,
    source: 'vendor_bill_payment',
  });
  await refreshAlerts(req.user.id, 'business');
  res.status(201).json(result);
}));

// ---------------------------------------------------------------------------
// Advances
// ---------------------------------------------------------------------------
router.post('/advances', asyncRoute(async (req, res) => {
  const direction = cleanEnum(req.body?.direction, 'Advance direction', ['received', 'paid']);
  const partyId = cleanUuid(req.body?.partyId, direction === 'received' ? 'Client' : 'Vendor');
  const amount = cleanAmount(req.body?.amount);
  const paymentDate = cleanDate(req.body?.paymentDate || todayInTimeZone(), 'Payment date');
  const method = cleanMethod(req.body?.method);
  const reference = req.body?.reference ? cleanText(req.body.reference, 'Reference', 140) : null;
  const expectedSettlementDate = cleanDate(req.body?.expectedSettlementDate, 'Expected settlement date', { optional: true });
  const notes = cleanOptionalText(req.body?.notes, 'Notes', 500);
  const invoiceId = req.body?.invoiceId ? cleanUuid(req.body.invoiceId, 'Invoice') : null;
  const billId = req.body?.billId ? cleanUuid(req.body.billId, 'Vendor bill') : null;
  if (invoiceId && billId) throw badRequest('Link an advance to either an invoice or a vendor bill, not both.');
  const result = await createAdvance({
    userId: req.user.id,
    direction,
    partyId,
    invoiceId,
    billId,
    amount,
    paymentDate,
    method,
    reference,
    expectedSettlementDate,
    notes,
  });
  await refreshAlerts(req.user.id, 'business');
  res.status(201).json(result);
}));

router.post('/advances/:id/apply', asyncRoute(async (req, res) => {
  const advanceId = cleanUuid(req.params.id, 'Advance ID');
  const invoiceId = req.body?.invoiceId ? cleanUuid(req.body.invoiceId, 'Invoice') : null;
  const billId = req.body?.billId ? cleanUuid(req.body.billId, 'Vendor bill') : null;
  const amount = req.body?.amount === undefined || req.body?.amount === null || req.body?.amount === ''
    ? null
    : cleanAmount(req.body.amount);
  if (invoiceId && billId) throw badRequest('Apply an advance to either an invoice or a vendor bill, not both.');
  const result = await applyAdvance({ userId: req.user.id, advanceId, invoiceId, billId, amount });
  await refreshAlerts(req.user.id, 'business');
  res.json(result);
}));

export { cleanMode };
export default router;
