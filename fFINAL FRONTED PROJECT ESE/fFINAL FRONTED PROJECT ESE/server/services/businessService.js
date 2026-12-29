import crypto from 'node:crypto';
import { pool } from '../db/pool.js';
import { badRequest, httpError, notFound } from '../utils/http.js';
import { todayInTimeZone } from '../utils/dates.js';
import { createNotification } from './notificationService.js';
import {
  mapAdvance,
  mapBillPayment,
  mapInvoicePayment,
  mapTransaction,
} from '../utils/serializers.js';

const inr = value => `₹${Math.round(Number(value) || 0).toLocaleString('en-IN')}`;
const nowIso = () => new Date().toISOString();

async function transaction(client, mode, { userId, type, amount, category, description, date, paymentMethod, reference, notes, source, sourceRef }) {
  const id = crypto.randomUUID();
  const result = await client.query(
    `INSERT INTO fs_transactions
       (id, user_id, mode, type, amount, category, description, date, payment_method, reference, notes, source, source_ref)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
     ON CONFLICT (user_id, source_ref) WHERE source_ref IS NOT NULL DO NOTHING
     RETURNING *`,
    [id, userId, mode, type, amount, category, description.slice(0, 200), date, paymentMethod, reference || null, notes || '', source, sourceRef || null]
  );
  return result.rows[0] ? mapTransaction(result.rows[0]) : null;
}

export async function nextDocumentNumber(userId, kind) {
  const year = todayInTimeZone().slice(0, 4);
  const prefix = `${kind === 'bill' ? 'BILL' : 'INV'}-${year}-`;
  const table = kind === 'bill' ? 'fs_vendor_bills' : 'fs_invoices';
  const column = kind === 'bill' ? 'bill_number' : 'invoice_number';
  const result = await pool.query(
    `SELECT ${column} AS number FROM ${table} WHERE user_id = $1 AND ${column} LIKE $2`,
    [userId, `${prefix}%`]
  );
  const highest = result.rows.reduce((max, row) => {
    const suffix = Number(String(row.number).slice(prefix.length));
    return Number.isFinite(suffix) ? Math.max(max, suffix) : max;
  }, 0);
  return `${prefix}${String(highest + 1).padStart(3, '0')}`;
}

export async function recordInvoicePayment({
  userId,
  invoiceId,
  amount,
  paymentDate = todayInTimeZone(),
  method = 'Bank Transfer',
  reference = null,
  kind = null,
  notes = '',
  expectedSettlementDate = null,
  source = 'invoice_payment',
  sourceRef = null,
}) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const invoiceResult = await client.query(
      'SELECT * FROM fs_invoices WHERE id = $1 AND user_id = $2 FOR UPDATE',
      [invoiceId, userId]
    );
    const invoice = invoiceResult.rows[0];
    if (!invoice) throw notFound('Invoice not found.');
    const clientResult = await client.query('SELECT * FROM fs_clients WHERE id = $1 AND user_id = $2', [invoice.client_id, userId]);
    const customer = clientResult.rows[0];
    if (!customer) throw notFound('Client not found for this invoice.');

    const paidResult = await client.query(
      'SELECT COALESCE(SUM(amount), 0) AS paid FROM fs_invoice_payments WHERE invoice_id = $1',
      [invoiceId]
    );
    const alreadyPaid = Number(paidResult.rows[0].paid);
    const invoiceAmount = Number(invoice.amount);
    const remainingBefore = Math.max(0, Math.round((invoiceAmount - alreadyPaid) * 100) / 100);
    if (remainingBefore <= 0) throw badRequest('This invoice is already fully paid.');
    if (amount > remainingBefore + 0.005) {
      throw badRequest(`Payment exceeds the remaining invoice balance of ${inr(remainingBefore)}.`);
    }

    const paymentId = crypto.randomUUID();
    const transactionId = crypto.randomUUID();
    const kindIsAdvance = kind === 'advance';
    const isFinal = !kindIsAdvance && amount >= remainingBefore - 0.005;
    const finalKind = kindIsAdvance ? 'advance' : (isFinal ? 'final' : 'partial');
    const isAdvance = finalKind === 'advance';
    const remainingAfter = Math.max(0, Math.round((remainingBefore - amount) * 100) / 100);
    const transactionRef = sourceRef || `invoice_payment:${paymentId}`;

    await client.query(
      `INSERT INTO fs_transactions
         (id, user_id, mode, type, amount, category, description, date, payment_method, reference, notes, source, source_ref)
       VALUES ($1,$2,'business','income',$3,'Client Payments',$4,$5,$6,$7,$8,$9,$10)`,
      [
        transactionId,
        userId,
        amount,
        `${isAdvance ? 'Advance received from' : 'Payment from'} ${customer.name} · ${invoice.invoice_number}`.slice(0, 200),
        paymentDate,
        method || 'Bank Transfer',
        reference || null,
        notes || '',
        source,
        transactionRef,
      ]
    );

    let advanceId = null;
    if (isAdvance) {
      advanceId = crypto.randomUUID();
      await client.query(
        `INSERT INTO fs_advances
           (id, user_id, direction, party_type, party_id, amount, allocated_amount, remaining_amount,
            linked_invoice_id, expected_settlement_date, payment_date, method, reference, status, transaction_id, notes)
         VALUES ($1,$2,'received','client',$3,$4,$4,0,$5,$6,$7,$8,$9,'settled',$10,$11)`,
        [
          advanceId,
          userId,
          invoice.client_id,
          amount,
          invoiceId,
          expectedSettlementDate || invoice.due_date,
          paymentDate,
          method || 'Bank Transfer',
          reference || null,
          transactionId,
          notes || '',
        ]
      );
    }

    const paymentResult = await client.query(
      `INSERT INTO fs_invoice_payments
         (id, user_id, invoice_id, client_id, amount, payment_date, method, reference, kind, advance_id, transaction_id, notes)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
       RETURNING *`,
      [paymentId, userId, invoiceId, invoice.client_id, amount, paymentDate, method || 'Bank Transfer', reference || null, finalKind, advanceId, transactionId, notes || '']
    );

    await client.query('COMMIT');

    let notificationType = isFinal ? 'invoice_paid' : (isAdvance ? 'advance_received' : 'partial_payment');
    let title;
    let message;
    if (isAdvance) {
      title = `Advance received from ${customer.name}`;
      message = `${inr(amount)} advance received against ${invoice.invoice_number}. Remaining invoice balance: ${inr(remainingAfter)}.`;
    } else if (isFinal) {
      title = `Invoice ${invoice.invoice_number} fully paid`;
      message = `${customer.name} paid ${inr(amount)}. The invoice is now settled in full.`;
    } else {
      title = `Partial payment received from ${customer.name}`;
      message = `${inr(amount)} received against ${invoice.invoice_number}. ${inr(remainingAfter)} remains outstanding.`;
    }
    await createNotification({
      userId,
      mode: 'business',
      type: notificationType,
      severity: 'success',
      title,
      message,
      dedupeKey: `business:invoice_payment:${paymentId}`,
    }).catch(error => console.error('Payment notification failed:', error.message));

    return {
      payment: mapInvoicePayment(paymentResult.rows[0]),
      transactionId,
      remainingAmount: remainingAfter,
      fullyPaid: remainingAfter <= 0,
      advanceId,
      kind: finalKind,
      invoiceNumber: invoice.invoice_number,
      clientName: customer.name,
    };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export async function recordBillPayment({
  userId,
  billId,
  amount,
  paymentDate = todayInTimeZone(),
  method = 'Bank Transfer',
  reference = null,
  kind = null,
  notes = '',
  expectedSettlementDate = null,
  source = 'vendor_bill_payment',
  sourceRef = null,
}) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const billResult = await client.query(
      'SELECT * FROM fs_vendor_bills WHERE id = $1 AND user_id = $2 FOR UPDATE',
      [billId, userId]
    );
    const bill = billResult.rows[0];
    if (!bill) throw notFound('Vendor bill not found.');
    const vendorResult = await client.query('SELECT * FROM fs_vendors WHERE id = $1 AND user_id = $2', [bill.vendor_id, userId]);
    const vendor = vendorResult.rows[0];
    if (!vendor) throw notFound('Vendor not found for this bill.');

    const paidResult = await client.query(
      'SELECT COALESCE(SUM(amount), 0) AS paid FROM fs_bill_payments WHERE bill_id = $1',
      [billId]
    );
    const alreadyPaid = Number(paidResult.rows[0].paid);
    const billAmount = Number(bill.amount);
    const remainingBefore = Math.max(0, Math.round((billAmount - alreadyPaid) * 100) / 100);
    if (remainingBefore <= 0) throw badRequest('This vendor bill is already fully paid.');
    if (amount > remainingBefore + 0.005) {
      throw badRequest(`Payment exceeds the remaining bill balance of ${inr(remainingBefore)}.`);
    }

    const paymentId = crypto.randomUUID();
    const transactionId = crypto.randomUUID();
    const kindIsAdvance = kind === 'advance';
    const isFinal = !kindIsAdvance && amount >= remainingBefore - 0.005;
    const finalKind = kindIsAdvance ? 'advance' : (isFinal ? 'final' : 'partial');
    const isAdvance = finalKind === 'advance';
    const remainingAfter = Math.max(0, Math.round((remainingBefore - amount) * 100) / 100);
    const transactionRef = sourceRef || `bill_payment:${paymentId}`;

    await client.query(
      `INSERT INTO fs_transactions
         (id, user_id, mode, type, amount, category, description, date, payment_method, reference, notes, source, source_ref)
       VALUES ($1,$2,'business','expense',$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [
        transactionId,
        userId,
        amount,
        bill.category || 'Vendor Payments',
        `${isAdvance ? 'Advance paid to' : 'Payment to'} ${vendor.name} · ${bill.bill_number}`.slice(0, 200),
        paymentDate,
        method || 'Bank Transfer',
        reference || null,
        notes || '',
        source,
        transactionRef,
      ]
    );

    let advanceId = null;
    if (isAdvance) {
      advanceId = crypto.randomUUID();
      await client.query(
        `INSERT INTO fs_advances
           (id, user_id, direction, party_type, party_id, amount, allocated_amount, remaining_amount,
            linked_bill_id, expected_settlement_date, payment_date, method, reference, status, transaction_id, notes)
         VALUES ($1,$2,'paid','vendor',$3,$4,$4,0,$5,$6,$7,$8,$9,'settled',$10,$11)`,
        [
          advanceId,
          userId,
          bill.vendor_id,
          amount,
          billId,
          expectedSettlementDate || bill.due_date,
          paymentDate,
          method || 'Bank Transfer',
          reference || null,
          transactionId,
          notes || '',
        ]
      );
    }

    const paymentResult = await client.query(
      `INSERT INTO fs_bill_payments
         (id, user_id, bill_id, vendor_id, amount, payment_date, method, reference, kind, advance_id, transaction_id, notes)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
       RETURNING *`,
      [paymentId, userId, billId, bill.vendor_id, amount, paymentDate, method || 'Bank Transfer', reference || null, finalKind, advanceId, transactionId, notes || '']
    );

    await client.query('COMMIT');

    if (isAdvance) {
      await createNotification({
        userId,
        mode: 'business',
        type: 'advance_paid',
        severity: 'info',
        title: `Advance paid to ${vendor.name}`,
        message: `${inr(amount)} advance paid against ${bill.bill_number}. Remaining bill balance: ${inr(remainingAfter)}.`,
        dedupeKey: `business:bill_payment:${paymentId}`,
      }).catch(error => console.error('Payment notification failed:', error.message));
    } else {
      await createNotification({
        userId,
        mode: 'business',
        type: 'bill_payment',
        severity: 'success',
        title: isFinal ? `Vendor bill ${bill.bill_number} fully paid` : `Payment recorded for ${vendor.name}`,
        message: isFinal
          ? `${inr(amount)} paid to ${vendor.name}. The bill is settled in full.`
          : `${inr(amount)} paid to ${vendor.name}; ${inr(remainingAfter)} remains on ${bill.bill_number}.`,
        dedupeKey: `business:bill_payment:${paymentId}`,
      }).catch(error => console.error('Payment notification failed:', error.message));
    }

    return {
      payment: mapBillPayment(paymentResult.rows[0]),
      transactionId,
      remainingAmount: remainingAfter,
      fullyPaid: remainingAfter <= 0,
      advanceId,
      kind: finalKind,
      billNumber: bill.bill_number,
      vendorName: vendor.name,
    };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Create an advance. With an invoice/bill it is immediately applied and creates
 * the invoice/bill payment. Without one it stays open until applied later.
 */
export async function createAdvance({
  userId,
  direction,
  partyId,
  invoiceId = null,
  billId = null,
  amount,
  paymentDate = todayInTimeZone(),
  method = 'Bank Transfer',
  reference = null,
  expectedSettlementDate = null,
  notes = '',
}) {
  const partyType = direction === 'received' ? 'client' : 'vendor';
  const partyTable = partyType === 'client' ? 'fs_clients' : 'fs_vendors';
  const partyResult = await pool.query(`SELECT * FROM ${partyTable} WHERE id = $1 AND user_id = $2`, [partyId, userId]);
  const party = partyResult.rows[0];
  if (!party) throw notFound(partyType === 'client' ? 'Client not found.' : 'Vendor not found.');

  if (direction === 'received' && invoiceId) {
    const invoice = await pool.query('SELECT * FROM fs_invoices WHERE id = $1 AND user_id = $2', [invoiceId, userId]);
    if (!invoice.rows[0]) throw notFound('Invoice not found.');
    if (invoice.rows[0].client_id !== partyId) throw badRequest('The selected invoice belongs to a different client.');
    const result = await recordInvoicePayment({
      userId,
      invoiceId,
      amount,
      paymentDate,
      method,
      reference,
      kind: 'advance',
      notes,
      expectedSettlementDate,
      source: 'invoice_payment',
    });
    return { ...result, direction, partyName: party.name };
  }

  if (direction === 'paid' && billId) {
    const bill = await pool.query('SELECT * FROM fs_vendor_bills WHERE id = $1 AND user_id = $2', [billId, userId]);
    if (!bill.rows[0]) throw notFound('Vendor bill not found.');
    if (bill.rows[0].vendor_id !== partyId) throw badRequest('The selected bill belongs to a different vendor.');
    const result = await recordBillPayment({
      userId,
      billId,
      amount,
      paymentDate,
      method,
      reference,
      kind: 'advance',
      notes,
      expectedSettlementDate,
      source: 'vendor_bill_payment',
    });
    return { ...result, direction, partyName: party.name };
  }

  if ((direction === 'received' && billId) || (direction === 'paid' && invoiceId)) {
    throw badRequest('Advance direction does not match the selected document.');
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const advanceId = crypto.randomUUID();
    const created = await transaction(client, 'business', {
      userId,
      type: direction === 'received' ? 'income' : 'expense',
      amount,
      category: direction === 'received' ? 'Client Payments' : 'Vendor Payments',
      description: `${direction === 'received' ? 'Advance received from' : 'Advance paid to'} ${party.name}`,
      date: paymentDate,
      paymentMethod: method || 'Bank Transfer',
      reference,
      notes,
      source: 'advance',
      sourceRef: `advance:${advanceId}`,
    });
    if (!created) throw httpError(409, 'This advance was already recorded.');
    const advanceResult = await client.query(
      `INSERT INTO fs_advances
         (id, user_id, direction, party_type, party_id, amount, allocated_amount, remaining_amount,
          expected_settlement_date, payment_date, method, reference, status, transaction_id, notes)
       VALUES ($1,$2,$3,$4,$5,$6,0,$6,$7,$8,$9,$10,'open',$11,$12)
       RETURNING *`,
      [advanceId, userId, direction, partyType, partyId, amount, expectedSettlementDate, paymentDate, method || 'Bank Transfer', reference || null, created.id, notes || '']
    );
    await client.query('COMMIT');

    await createNotification({
      userId,
      mode: 'business',
      type: direction === 'received' ? 'advance_received' : 'advance_paid',
      severity: direction === 'received' ? 'success' : 'info',
      title: direction === 'received' ? `Advance received from ${party.name}` : `Advance paid to ${party.name}`,
      message: `${inr(amount)} advance recorded. It will be applied when you match it to ${direction === 'received' ? 'an invoice' : 'a vendor bill'}.`,
      dedupeKey: `business:advance:${advanceId}`,
    }).catch(error => console.error('Advance notification failed:', error.message));

    return {
      advance: mapAdvance(advanceResult.rows[0]),
      transactionId: created.id,
      direction,
      partyName: party.name,
    };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

/** Apply an open advance to an invoice (received) or vendor bill (paid). */
export async function applyAdvance({ userId, advanceId, invoiceId = null, billId = null, amount = null }) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const advanceResult = await client.query(
      'SELECT * FROM fs_advances WHERE id = $1 AND user_id = $2 FOR UPDATE',
      [advanceId, userId]
    );
    const advance = advanceResult.rows[0];
    if (!advance) throw notFound('Advance not found.');
    if (Number(advance.remaining_amount) <= 0) throw badRequest('This advance has no remaining balance to apply.');
    if (!advance.linked_invoice_id && !advance.linked_bill_id && !invoiceId && !billId) {
      throw badRequest('Choose an invoice or vendor bill to apply this advance to.');
    }
    const isReceived = advance.direction === 'received';
    if (isReceived && !invoiceId) throw badRequest('A client advance can only be applied to an invoice.');
    if (!isReceived && !billId) throw badRequest('A vendor advance can only be applied to a vendor bill.');
    const targetId = isReceived ? invoiceId : billId;
    const table = isReceived ? 'fs_invoices' : 'fs_vendor_bills';
    const documentResult = await client.query(
      `SELECT * FROM ${table} WHERE id = $1 AND user_id = $2 FOR UPDATE`,
      [targetId, userId]
    );
    const document = documentResult.rows[0];
    if (!document) throw notFound(isReceived ? 'Invoice not found.' : 'Vendor bill not found.');
    const partyColumn = isReceived ? 'client_id' : 'vendor_id';
    if (document[partyColumn] !== advance.party_id) {
      throw badRequest(`This advance belongs to a different ${isReceived ? 'client' : 'vendor'}.`);
    }
    const linkedColumn = isReceived ? 'linked_invoice_id' : 'linked_bill_id';
    if (advance[linkedColumn] && advance[linkedColumn] !== targetId) {
      throw badRequest('This advance is already linked to another document. Apply the remaining amount to the same document.');
    }

    const paymentsTable = isReceived ? 'fs_invoice_payments' : 'fs_bill_payments';
    const foreignKey = isReceived ? 'invoice_id' : 'bill_id';
    const paidResult = await client.query(
      `SELECT COALESCE(SUM(amount), 0) AS paid FROM ${paymentsTable} WHERE ${foreignKey} = $1`,
      [targetId]
    );
    const documentRemaining = Math.max(0, Math.round((Number(document.amount) - Number(paidResult.rows[0].paid)) * 100) / 100);
    if (documentRemaining <= 0) throw badRequest('The selected document is already fully settled.');
    const advanceRemaining = Number(advance.remaining_amount);
    const maxApplicable = Math.min(advanceRemaining, documentRemaining);
    const applyAmount = amount === null || amount === undefined ? maxApplicable : amount;
    if (applyAmount > maxApplicable + 0.005) {
      throw badRequest(`You can apply at most ${inr(maxApplicable)} (advance balance or document balance).`);
    }

    const paymentId = crypto.randomUUID();
    const partyColumnForPayment = isReceived ? 'client_id' : 'vendor_id';
    const paymentResult = await client.query(
      `INSERT INTO ${paymentsTable}
         (id, user_id, ${foreignKey}, ${partyColumnForPayment}, amount, payment_date, method, reference, kind, advance_id, transaction_id, notes)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'advance',$9,$10,$11)
       RETURNING *`,
      [
        paymentId,
        userId,
        targetId,
        advance.party_id,
        applyAmount,
        todayInTimeZone(),
        advance.method || 'Bank Transfer',
        advance.reference || null,
        advanceId,
        advance.transaction_id,
        `Applied from advance ${advance.reference || advanceId.slice(0, 8)}`,
      ]
    );

    const newRemaining = Math.round((advanceRemaining - applyAmount) * 100) / 100;
    const newAllocated = Math.round((Number(advance.allocated_amount) + applyAmount) * 100) / 100;
    const advanceUpdate = await client.query(
      `UPDATE fs_advances
       SET allocated_amount = $1, remaining_amount = $2, status = $3, ${linkedColumn} = $4, updated_at = NOW()
       WHERE id = $5 RETURNING *`,
      [newAllocated, newRemaining, newRemaining <= 0 ? 'settled' : 'partially_settled', targetId, advanceId]
    );
    await client.query('COMMIT');

    const documentNumber = isReceived ? document.invoice_number : document.bill_number;
    const remainingDocument = Math.round((documentRemaining - applyAmount) * 100) / 100;
    const payment = isReceived ? mapInvoicePayment(paymentResult.rows[0]) : mapBillPayment(paymentResult.rows[0]);
    await createNotification({
      userId,
      mode: 'business',
      type: newRemaining <= 0 ? (isReceived ? 'advance_received' : 'advance_paid') : 'partial_payment',
      severity: 'success',
      title: `Advance applied to ${documentNumber}`,
      message: `${inr(applyAmount)} advance was applied to ${documentNumber}. Document balance remaining: ${inr(Math.max(0, remainingDocument))}.`,
      dedupeKey: `business:advance_apply:${paymentId}`,
    }).catch(error => console.error('Advance apply notification failed:', error.message));

    return {
      payment,
      advance: mapAdvance(advanceUpdate.rows[0]),
      appliedAmount: applyAmount,
      documentRemaining: Math.max(0, remainingDocument),
    };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export { transaction as insertBusinessTransaction };
