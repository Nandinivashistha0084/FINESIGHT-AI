import { DEFAULT_NOTIFICATION_PREFERENCES } from '../finance/constants.js';

const iso = value => (value instanceof Date ? value.toISOString() : value);

export function mapUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    mode: row.selected_mode || null,
    preferences: { ...DEFAULT_NOTIFICATION_PREFERENCES, ...(row.preferences || {}) },
    createdAt: iso(row.created_at),
  };
}

export function mapIncomeSource(row) {
  return {
    id: row.id,
    name: row.name,
    category: row.category,
    amount: Number(row.amount),
    creditDay: row.credit_day,
    createdAt: iso(row.created_at),
  };
}

export function mapTransaction(row) {
  return {
    id: row.id,
    mode: row.mode,
    type: row.type,
    amount: Number(row.amount),
    category: row.category,
    description: row.description,
    date: row.date,
    paymentMethod: row.payment_method,
    reference: row.reference || null,
    notes: row.notes || '',
    source: row.source,
    createdAt: iso(row.created_at),
  };
}

export function mapBudget(row) {
  return {
    id: row.id,
    mode: row.mode,
    category: row.category,
    monthlyLimit: Number(row.monthly_limit),
    isFixed: Boolean(row.is_fixed),
    color: row.color,
  };
}

export function mapGoal(row) {
  return {
    id: row.id,
    mode: row.mode,
    name: row.name,
    targetAmount: Number(row.target_amount),
    savedAmount: Number(row.saved_amount),
    monthlyContribution: Number(row.monthly_contribution),
    targetDate: row.target_date || null,
    color: row.color,
    createdAt: iso(row.created_at),
  };
}

export function mapRecurringBill(row) {
  return {
    id: row.id,
    mode: row.mode,
    name: row.name,
    amount: Number(row.amount),
    category: row.category,
    nextDueDate: row.next_due_date,
    frequency: row.frequency,
    autoPay: Boolean(row.auto_pay),
    createdAt: iso(row.created_at),
  };
}

export function mapClient(row) {
  return {
    id: row.id,
    name: row.name,
    company: row.company || '',
    email: row.email || '',
    phone: row.phone || '',
    notes: row.notes || '',
    createdAt: iso(row.created_at),
  };
}

export function mapVendor(row) {
  return {
    id: row.id,
    name: row.name,
    category: row.category || 'General',
    email: row.email || '',
    phone: row.phone || '',
    notes: row.notes || '',
    createdAt: iso(row.created_at),
  };
}

export function mapInvoice(row) {
  return {
    id: row.id,
    clientId: row.client_id,
    invoiceNumber: row.invoice_number,
    amount: Number(row.amount),
    issueDate: row.issue_date,
    dueDate: row.due_date,
    notes: row.notes || '',
    createdAt: iso(row.created_at),
  };
}

export function mapInvoicePayment(row) {
  return {
    id: row.id,
    invoiceId: row.invoice_id,
    clientId: row.client_id,
    amount: Number(row.amount),
    paymentDate: row.payment_date,
    method: row.method,
    reference: row.reference || null,
    kind: row.kind,
    advanceId: row.advance_id || null,
    transactionId: row.transaction_id || null,
    notes: row.notes || '',
    createdAt: iso(row.created_at),
  };
}

export function mapVendorBill(row) {
  return {
    id: row.id,
    vendorId: row.vendor_id,
    billNumber: row.bill_number,
    category: row.category || 'Vendor Payments',
    amount: Number(row.amount),
    issueDate: row.issue_date,
    dueDate: row.due_date,
    notes: row.notes || '',
    createdAt: iso(row.created_at),
  };
}

export function mapBillPayment(row) {
  return {
    id: row.id,
    billId: row.bill_id,
    vendorId: row.vendor_id,
    amount: Number(row.amount),
    paymentDate: row.payment_date,
    method: row.method,
    reference: row.reference || null,
    kind: row.kind,
    advanceId: row.advance_id || null,
    transactionId: row.transaction_id || null,
    notes: row.notes || '',
    createdAt: iso(row.created_at),
  };
}

export function mapAdvance(row) {
  return {
    id: row.id,
    direction: row.direction,
    partyType: row.party_type,
    partyId: row.party_id,
    amount: Number(row.amount),
    allocatedAmount: Number(row.allocated_amount),
    remainingAmount: Number(row.remaining_amount),
    linkedInvoiceId: row.linked_invoice_id || null,
    linkedBillId: row.linked_bill_id || null,
    expectedSettlementDate: row.expected_settlement_date || null,
    paymentDate: row.payment_date,
    method: row.method,
    reference: row.reference || null,
    status: row.status,
    transactionId: row.transaction_id || null,
    notes: row.notes || '',
    createdAt: iso(row.created_at),
  };
}

export function mapFinancialEmail(row) {
  return {
    id: row.id,
    mode: row.mode,
    provider: row.provider,
    sender: row.sender,
    subject: row.subject,
    snippet: row.body_snippet,
    receivedAt: iso(row.received_at),
    statusLabel: row.status_label,
    txnType: row.txn_type,
    amount: row.amount === null ? null : Number(row.amount),
    txnDate: row.txn_date || null,
    merchant: row.merchant || null,
    paymentMethod: row.payment_method || null,
    reference: row.reference || null,
    category: row.category || null,
    confidence: row.confidence,
    decision: row.decision,
    reason: row.reason,
    duplicateOf: row.duplicate_of || null,
    transactionId: row.transaction_id || null,
    suggestedMatch: row.suggested_match || null,
    createdAt: iso(row.created_at),
  };
}

export function mapNotification(row) {
  return {
    id: row.id,
    mode: row.mode,
    type: row.type,
    severity: row.severity,
    title: row.title,
    message: row.message,
    isRead: Boolean(row.is_read),
    createdAt: iso(row.created_at),
  };
}
