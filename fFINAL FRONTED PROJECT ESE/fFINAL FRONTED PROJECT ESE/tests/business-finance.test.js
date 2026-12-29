import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeBusinessFinance,
  decorateBill,
  decorateInvoice,
} from '../server/finance/business.js';

const TODAY = '2026-12-31';

function sampleData() {
  return {
    today: TODAY,
    clients: [
      { id: 'c1', name: 'Nexa Retail LLP' },
      { id: 'c2', name: 'Orbit Labs' },
    ],
    vendors: [{ id: 'v1', name: 'TechSupply Co' }],
    invoices: [
      { id: 'inv1', clientId: 'c1', clientName: 'Nexa Retail LLP', invoiceNumber: 'INV-2026-001', amount: 45000, issueDate: '2026-12-01', dueDate: '2027-01-20' },
      { id: 'inv2', clientId: 'c2', clientName: 'Orbit Labs', invoiceNumber: 'INV-2026-002', amount: 10000, issueDate: '2026-11-01', dueDate: '2026-12-10' },
      { id: 'inv3', clientId: 'c1', clientName: 'Nexa Retail LLP', invoiceNumber: 'INV-2026-003', amount: 5000, issueDate: '2026-12-01', dueDate: '2027-01-05' },
      { id: 'inv4', clientId: 'c2', clientName: 'Orbit Labs', invoiceNumber: 'INV-2026-004', amount: 8000, issueDate: '2026-12-01', dueDate: '2026-12-31' },
      { id: 'inv5', clientId: 'c1', clientName: 'Nexa Retail LLP', invoiceNumber: 'INV-2026-005', amount: 4000, issueDate: '2026-12-20', dueDate: '2027-01-06' },
    ],
    invoicePayments: [
      { id: 'p1', invoiceId: 'inv1', clientId: 'c1', amount: 15000, paymentDate: '2026-12-05', kind: 'payment' },
      { id: 'p2', invoiceId: 'inv1', clientId: 'c1', amount: 5000, paymentDate: '2026-12-06', kind: 'advance' },
      { id: 'p3', invoiceId: 'inv3', clientId: 'c1', amount: 5000, paymentDate: '2026-12-15', kind: 'payment' },
    ],
    vendorBills: [
      { id: 'bill1', vendorId: 'v1', vendorName: 'TechSupply Co', billNumber: 'BILL-2026-001', category: 'Inventory', amount: 12000, issueDate: '2026-12-01', dueDate: '2027-01-15' },
      { id: 'bill2', vendorId: 'v1', vendorName: 'TechSupply Co', billNumber: 'BILL-2026-002', category: 'Inventory', amount: 3000, issueDate: '2026-11-20', dueDate: '2026-12-20' },
      { id: 'bill3', vendorId: 'v1', vendorName: 'TechSupply Co', billNumber: 'BILL-2026-003', category: 'Software & SaaS', amount: 2000, issueDate: '2026-12-20', dueDate: '2027-01-04' },
    ],
    billPayments: [
      { id: 'bp1', billId: 'bill1', vendorId: 'v1', amount: 4000, paymentDate: '2026-12-08', kind: 'payment' },
      { id: 'bp2', billId: 'bill1', vendorId: 'v1', amount: 2000, paymentDate: '2026-12-09', kind: 'advance' },
    ],
    advances: [
      {
        id: 'a1', direction: 'received', partyType: 'client', partyId: 'c1', amount: 5000,
        allocatedAmount: 5000, remainingAmount: 0, linkedInvoiceId: 'inv1', linkedBillId: null,
        status: 'settled', paymentDate: '2026-12-06', method: 'Bank Transfer',
      },
      {
        id: 'a2', direction: 'paid', partyType: 'vendor', partyId: 'v1', amount: 2000,
        allocatedAmount: 2000, remainingAmount: 0, linkedInvoiceId: null, linkedBillId: 'bill1',
        status: 'settled', paymentDate: '2026-12-09', method: 'Bank Transfer',
      },
      {
        id: 'a3', direction: 'received', partyType: 'client', partyId: 'c2', amount: 3000,
        allocatedAmount: 0, remainingAmount: 3000, linkedInvoiceId: null, linkedBillId: null,
        status: 'open', paymentDate: '2026-12-28', method: 'UPI',
      },
    ],
    recurringBills: [
      { id: 'r1', name: 'Office Internet', amount: 1500, nextDueDate: '2027-01-10', category: 'Utilities', autoPay: true },
      { id: 'r2', name: 'Annual Insurance', amount: 9000, nextDueDate: '2027-03-01', category: 'Other Expense', autoPay: false },
    ],
    budgets: [
      { id: 'b1', category: 'Software & SaaS', monthlyLimit: 10000 },
      { id: 'b2', category: 'Inventory', monthlyLimit: 3000 },
    ],
    transactions: [
      { type: 'income', amount: 20000, category: 'Consulting', date: '2026-12-02' },
      { type: 'income', amount: 15000, category: 'Client Payments', date: '2026-12-05' },
      { type: 'income', amount: 5000, category: 'Client Payments', date: '2026-12-06' },
      { type: 'expense', amount: 6000, category: 'Software & SaaS', date: '2026-12-03' },
      { type: 'expense', amount: 4000, category: 'Inventory', date: '2026-12-08' },
      { type: 'expense', amount: 2000, category: 'Vendor Payments', date: '2026-12-09' },
      { type: 'income', amount: 30000, category: 'Consulting', date: '2026-11-10' },
      { type: 'expense', amount: 10000, category: 'Payroll', date: '2026-11-28' },
    ],
  };
}

test('decorateInvoice derives paid, partial, overdue, due-today and due-soon states', () => {
  const paid = decorateInvoice(
    { id: 'i', amount: 1000, dueDate: '2026-12-20' },
    [
      { amount: 600, kind: 'payment', paymentDate: '2026-12-01' },
      { amount: 500, kind: 'advance', paymentDate: '2026-12-02' },
    ],
    TODAY
  );
  assert.equal(paid.status, 'paid');
  assert.equal(paid.paidAmount, 1000, 'paid amount is capped at invoice value');
  assert.equal(paid.remainingAmount, 0);
  assert.equal(paid.advanceReceived, 500);
  assert.equal(paid.progress, 100);
  assert.equal(paid.overdueDays, 0);
  assert.equal(paid.isDueToday, false);
  assert.equal(paid.isDueSoon, false);

  const partial = decorateInvoice(
    { id: 'i', amount: 1000, dueDate: '2027-01-10' },
    [{ amount: 400, kind: 'payment', paymentDate: '2026-12-01' }],
    TODAY
  );
  assert.equal(partial.status, 'partial');
  assert.equal(partial.remainingAmount, 600);
  assert.equal(partial.progress, 40);
  assert.equal(partial.dueInDays, 10);
  assert.equal(partial.lastPaymentDate, '2026-12-01');

  const overduePartial = decorateInvoice(
    { id: 'i', amount: 1000, dueDate: '2026-12-21' },
    [{ amount: 400, kind: 'payment', paymentDate: '2026-12-01' }],
    TODAY
  );
  assert.equal(overduePartial.status, 'overdue');
  assert.equal(overduePartial.overdueDays, 10);
  assert.equal(overduePartial.dueInDays, -10);

  const dueToday = decorateInvoice({ id: 'i', amount: 1000, dueDate: TODAY }, [], TODAY);
  assert.equal(dueToday.status, 'unpaid');
  assert.equal(dueToday.isDueToday, true);
  assert.equal(dueToday.isDueSoon, false);

  const dueSoon = decorateInvoice({ id: 'i', amount: 1000, dueDate: '2027-01-07' }, [], TODAY);
  assert.equal(dueSoon.isDueSoon, true);
  assert.equal(dueSoon.dueInDays, 7);

  const later = decorateInvoice({ id: 'i', amount: 1000, dueDate: '2027-01-08' }, [], TODAY);
  assert.equal(later.isDueSoon, false);
});

test('decorateBill mirrors invoice decoration with advancePaid', () => {
  const bill = decorateBill(
    { id: 'b', amount: 5000, dueDate: '2026-12-25' },
    [
      { amount: 1000, kind: 'payment', paymentDate: '2026-12-02' },
      { amount: 500, kind: 'advance', paymentDate: '2026-12-03' },
    ],
    TODAY
  );
  assert.equal(bill.status, 'overdue');
  assert.equal(bill.paidAmount, 1500);
  assert.equal(bill.remainingAmount, 3500);
  assert.equal(bill.advancePaid, 500);
  assert.equal(bill.overdueDays, 6);
  assert.equal(bill.progress, 30);
  assert.equal(bill.lastPaymentDate, '2026-12-03');
  assert.equal(bill.payments[0].paymentDate, '2026-12-03', 'payments sorted newest first');
});

test('empty business workspace returns zeros and no phantom rows', () => {
  const finance = computeBusinessFinance({ today: TODAY });
  const { metrics, predictions, cashFlow } = finance;
  for (const key of [
    'revenue', 'operatingExpenses', 'profit', 'margin', 'totalReceivables', 'overdueReceivables',
    'totalPayables', 'overduePayables', 'totalInvoiced', 'totalCollected', 'collectionRate',
    'netCashThisMonth', 'totalBudget', 'budgetRemaining', 'openAdvancesReceived', 'openAdvancesPaid',
  ]) {
    assert.equal(metrics[key], 0, `metrics.${key}`);
  }
  assert.equal(metrics.revenueGrowth, null);
  assert.equal(metrics.expenseGrowth, null);
  assert.equal(predictions.nextMonthRevenue, 0);
  assert.equal(predictions.nextMonthExpenses, 0);
  assert.equal(predictions.nextMonthProfit, 0);
  assert.equal(predictions.expectedInflows30, 0);
  assert.equal(predictions.expectedOutflows30, 0);
  assert.equal(predictions.projectedNet30, 0);
  assert.equal(predictions.cashFlowRisk, false);
  assert.equal(cashFlow.projectedNet30, 0);
  assert.equal(cashFlow.risk, false);
  assert.equal(cashFlow.agingBuckets.length, 4);
  assert.ok(cashFlow.agingBuckets.every(bucket => bucket.amount === 0));
  assert.equal(cashFlow.monthlySeries.length, 6);
  assert.deepEqual(finance.invoiceRows, []);
  assert.deepEqual(finance.billRows, []);
  assert.deepEqual(finance.clientRows, []);
  assert.deepEqual(finance.vendorRows, []);
  assert.deepEqual(finance.advanceRows, []);
  assert.deepEqual(finance.upcomingObligations, []);
  assert.deepEqual(finance.paymentHistory, []);
  assert.deepEqual(finance.topClients, []);
  assert.deepEqual(finance.topOutstandingClients, []);
});

test('cash-basis P&L, growth, projections and budget tracking', () => {
  const finance = computeBusinessFinance(sampleData());
  const { metrics, predictions } = finance;

  assert.equal(metrics.revenue, 40000);
  assert.equal(metrics.operatingExpenses, 12000);
  assert.equal(metrics.profit, 28000);
  assert.equal(metrics.margin, 70);
  assert.equal(metrics.revenueGrowth, 33.3);
  assert.equal(metrics.expenseGrowth, 20);
  assert.equal(metrics.netCashThisMonth, 28000);

  // Run-rate 40,000 blended with last month (30,000): 0.6*40,000 + 0.4*30,000.
  assert.equal(predictions.nextMonthRevenue, 36000);
  // 0.6*12,000 + 0.4*10,000.
  assert.equal(predictions.nextMonthExpenses, 11200);
  assert.equal(predictions.nextMonthProfit, 24800);

  assert.equal(metrics.totalBudget, 13000);
  assert.equal(metrics.budgetRemaining, 1000);
  const budgets = Object.fromEntries(finance.expenseBudgets.map(row => [row.category, row]));
  assert.equal(budgets['Software & SaaS'].spent, 6000);
  assert.equal(budgets['Software & SaaS'].remaining, 4000);
  assert.equal(budgets['Software & SaaS'].status, 'on_track');
  assert.equal(budgets.Inventory.spent, 4000);
  assert.equal(budgets.Inventory.remaining, -1000);
  assert.equal(budgets.Inventory.status, 'exceeded');
  assert.equal(budgets['Vendor Payments'].status, 'unbudgeted');
  assert.equal(finance.categoryBreakdown.length, 3);
  assert.equal(finance.categoryBreakdown[0].category, 'Software & SaaS');
  assert.equal(finance.categoryBreakdown[0].amount, 6000);
  assert.equal(finance.categoryBreakdown.reduce((total, row) => total + row.percent, 0), 100);
});

test('receivables, payables, ageing buckets and cash-flow forecast', () => {
  const finance = computeBusinessFinance(sampleData());
  const { metrics, predictions, cashFlow } = finance;

  // Receivables: 25,000 + 10,000 + 8,000 + 4,000 (one invoice fully paid).
  assert.equal(metrics.totalReceivables, 47000);
  assert.equal(metrics.overdueReceivables, 10000);
  assert.equal(metrics.overdueInvoiceCount, 1);
  assert.equal(metrics.dueSoonInvoiceCount, 2);
  assert.equal(metrics.totalInvoiced, 72000);
  assert.equal(metrics.totalCollected, 25000);
  assert.equal(metrics.collectionRate, 34.7);

  assert.equal(metrics.totalPayables, 11000);
  assert.equal(metrics.overduePayables, 3000);
  assert.equal(metrics.overdueBillCount, 1);
  assert.equal(metrics.dueSoonBillCount, 1);
  assert.equal(metrics.openAdvancesReceived, 3000);
  assert.equal(metrics.openAdvancesPaid, 0);

  assert.equal(predictions.expectedInflows30, 47000);
  // Bills in the next 30 days 6,000 + 3,000 + 2,000 plus recurring internet 1,500 (March bill excluded).
  assert.equal(predictions.expectedOutflows30, 12500);
  assert.equal(predictions.projectedNet30, 28000 + 47000 - 12500);
  assert.equal(predictions.cashFlowRisk, false);

  assert.equal(cashFlow.startingNet, 28000);
  assert.equal(cashFlow.horizonDate, '2027-01-30');
  assert.equal(cashFlow.horizonDays, 30);
  assert.equal(cashFlow.projectedNet30, 62500);
  assert.equal(cashFlow.risk, false);
  assert.deepEqual(cashFlow.agingBuckets.map(bucket => bucket.amount), [37000, 10000, 0, 0]);
  assert.equal(cashFlow.monthlySeries.length, 6);
  assert.equal(cashFlow.monthlySeries.at(-1).month, '2026-12');
  assert.equal(cashFlow.monthlySeries.at(-1).revenue, 40000);
  assert.equal(cashFlow.monthlySeries.at(-1).expenses, 12000);
  assert.equal(cashFlow.monthlySeries.at(-1).profit, 28000);
  assert.equal(cashFlow.monthlySeries.at(-2).revenue, 30000);
});

test('decorated invoice and bill rows carry derived fields', () => {
  const finance = computeBusinessFinance(sampleData());
  const inv1 = finance.invoiceRows.find(row => row.id === 'inv1');
  assert.equal(inv1.status, 'partial');
  assert.equal(inv1.paidAmount, 20000);
  assert.equal(inv1.remainingAmount, 25000);
  assert.equal(inv1.advanceReceived, 5000);
  assert.equal(inv1.progress, 44.4);
  assert.equal(inv1.dueInDays, 20);
  assert.equal(inv1.payments.length, 2);
  assert.equal(inv1.lastPaymentDate, '2026-12-06');

  const inv2 = finance.invoiceRows.find(row => row.id === 'inv2');
  const inv3 = finance.invoiceRows.find(row => row.id === 'inv3');
  const inv4 = finance.invoiceRows.find(row => row.id === 'inv4');
  const inv5 = finance.invoiceRows.find(row => row.id === 'inv5');
  assert.equal(inv3.status, 'paid');
  assert.equal(inv4.status, 'unpaid');
  assert.equal(inv4.isDueToday, true);
  assert.equal(inv5.isDueSoon, true);
  assert.equal(inv2.status, 'overdue');
  assert.equal(inv2.overdueDays, 21);

  const bill1 = finance.billRows.find(row => row.id === 'bill1');
  assert.equal(bill1.status, 'partial');
  assert.equal(bill1.paidAmount, 6000);
  assert.equal(bill1.remainingAmount, 6000);
  assert.equal(bill1.advancePaid, 2000);
  assert.equal(bill1.vendorName, 'TechSupply Co');
  assert.equal(bill1.dueInDays, 15);
  assert.equal(bill1.isDueSoon, false);
  const bill2 = finance.billRows.find(row => row.id === 'bill2');
  assert.equal(bill2.status, 'overdue');
  assert.equal(bill2.overdueDays, 11);
  const bill3 = finance.billRows.find(row => row.id === 'bill3');
  assert.equal(bill3.isDueSoon, true);
});

test('client and vendor rollups and top lists', () => {
  const finance = computeBusinessFinance(sampleData());
  const client1 = finance.clientRows.find(row => row.id === 'c1');
  assert.equal(client1.invoiceCount, 3);
  assert.equal(client1.invoiced, 54000);
  assert.equal(client1.received, 25000);
  assert.equal(client1.outstanding, 29000);
  assert.equal(client1.overdue, 0);
  assert.equal(client1.lastPaymentDate, '2026-12-15');

  const client2 = finance.clientRows.find(row => row.id === 'c2');
  assert.equal(client2.invoiced, 18000);
  assert.equal(client2.received, 0);
  assert.equal(client2.outstanding, 18000);
  assert.equal(client2.overdue, 10000);
  assert.equal(client2.lastPaymentDate, null);

  const vendor = finance.vendorRows.find(row => row.id === 'v1');
  assert.equal(vendor.billCount, 3);
  assert.equal(vendor.billed, 17000);
  assert.equal(vendor.paid, 6000);
  assert.equal(vendor.outstanding, 11000);
  assert.equal(vendor.overdue, 3000);

  assert.deepEqual(finance.topClients.map(row => row.name), ['Nexa Retail LLP', 'Orbit Labs']);
  assert.deepEqual(finance.topOutstandingClients.map(row => row.name), ['Nexa Retail LLP', 'Orbit Labs']);
});

test('advances, payment history and upcoming obligations are joined to documents', () => {
  const finance = computeBusinessFinance(sampleData());
  assert.equal(finance.advanceRows.length, 3);
  const received = finance.advanceRows.find(row => row.id === 'a1');
  assert.equal(received.partyName, 'Nexa Retail LLP');
  assert.equal(received.linkedInvoiceNumber, 'INV-2026-001');
  assert.equal(received.linkedBillNumber, null);
  assert.equal(received.linkedDocumentRemaining, 25000);
  const paid = finance.advanceRows.find(row => row.id === 'a2');
  assert.equal(paid.partyName, 'TechSupply Co');
  assert.equal(paid.linkedBillNumber, 'BILL-2026-001');
  assert.equal(paid.linkedDocumentRemaining, 6000);
  const open = finance.advanceRows.find(row => row.id === 'a3');
  assert.equal(open.linkedDocumentRemaining, null);

  assert.equal(finance.paymentHistory.length, 3);
  assert.equal(finance.paymentHistory[0].id, 'p3', 'newest payment first');
  const p2 = finance.paymentHistory.find(row => row.id === 'p2');
  assert.equal(p2.invoiceNumber, 'INV-2026-001');
  assert.equal(p2.clientName, 'Nexa Retail LLP');

  // Three open bills + the recurring internet bill inside the 30-day horizon.
  assert.equal(finance.upcomingObligations.length, 4);
  assert.deepEqual(finance.upcomingObligations.map(row => row.id), ['bill2', 'bill3', 'r1', 'bill1']);
  assert.equal(finance.upcomingObligations[0].isOverdue, true);
  assert.equal(finance.upcomingObligations[0].daysUntilDue, -11);
  assert.equal(finance.upcomingObligations[2].kind, 'recurring');
  assert.equal(finance.upcomingObligations[2].daysUntilDue, 10);
});

test('cash-flow risk flags when obligations exceed cash and expected inflows', () => {
  const finance = computeBusinessFinance({
    today: TODAY,
    vendors: [{ id: 'v1', name: 'TechSupply Co' }],
    vendorBills: [
      { id: 'bill1', vendorId: 'v1', billNumber: 'BILL-2026-001', amount: 5000, issueDate: '2026-12-20', dueDate: '2027-01-05' },
    ],
  });
  assert.equal(finance.predictions.expectedOutflows30, 5000);
  assert.equal(finance.predictions.projectedNet30, -5000);
  assert.equal(finance.predictions.cashFlowRisk, true);
  assert.equal(finance.cashFlow.risk, true);
});
