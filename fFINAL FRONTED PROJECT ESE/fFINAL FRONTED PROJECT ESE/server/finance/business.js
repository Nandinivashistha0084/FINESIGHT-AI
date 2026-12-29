import {
  addDays,
  addMonths,
  daysInMonth,
  diffDays,
  lastMonthKeys,
  monthLabel,
} from '../utils/dates.js';
import {
  average,
  buildBudgetRows,
  buildCategoryBreakdown,
  money,
  percent,
  projectNextMonth,
  sum,
} from './personal.js';

export function decorateInvoice(invoice, payments = [], today) {
  const amount = Number(invoice.amount) || 0;
  const paidAmount = Math.min(amount, sum(payments, payment => payment.amount));
  const remainingAmount = Math.max(0, money(amount - paidAmount));
  const overdue = remainingAmount > 0 && invoice.dueDate < today;
  const dueInDays = diffDays(today, invoice.dueDate);

  let status = 'unpaid';
  if (remainingAmount <= 0) status = 'paid';
  else if (overdue) status = 'overdue';
  else if (paidAmount > 0) status = 'partial';

  return {
    ...invoice,
    amount,
    paidAmount,
    remainingAmount,
    advanceReceived: sum(payments.filter(payment => payment.kind === 'advance'), payment => payment.amount),
    dueInDays,
    overdueDays: overdue ? Math.abs(dueInDays) : 0,
    isDueToday: remainingAmount > 0 && dueInDays === 0,
    isDueSoon: remainingAmount > 0 && dueInDays > 0 && dueInDays <= 7,
    status,
    progress: percent(paidAmount, amount),
    payments: [...payments].sort((a, b) => b.paymentDate.localeCompare(a.paymentDate)),
    lastPaymentDate: payments.length
      ? [...payments].map(payment => payment.paymentDate).sort().at(-1)
      : null,
  };
}

export function decorateBill(bill, payments = [], today) {
  const amount = Number(bill.amount) || 0;
  const paidAmount = Math.min(amount, sum(payments, payment => payment.amount));
  const remainingAmount = Math.max(0, money(amount - paidAmount));
  const overdue = remainingAmount > 0 && bill.dueDate < today;
  const dueInDays = diffDays(today, bill.dueDate);

  let status = 'unpaid';
  if (remainingAmount <= 0) status = 'paid';
  else if (overdue) status = 'overdue';
  else if (paidAmount > 0) status = 'partial';

  return {
    ...bill,
    amount,
    paidAmount,
    remainingAmount,
    advancePaid: sum(payments.filter(payment => payment.kind === 'advance'), payment => payment.amount),
    dueInDays,
    overdueDays: overdue ? Math.abs(dueInDays) : 0,
    isDueToday: remainingAmount > 0 && dueInDays === 0,
    isDueSoon: remainingAmount > 0 && dueInDays > 0 && dueInDays <= 7,
    status,
    progress: percent(paidAmount, amount),
    payments: [...payments].sort((a, b) => b.paymentDate.localeCompare(a.paymentDate)),
    lastPaymentDate: payments.length
      ? [...payments].map(payment => payment.paymentDate).sort().at(-1)
      : null,
  };
}

function groupBy(items, key) {
  const map = new Map();
  for (const item of items) {
    const groupKey = item[key];
    if (!map.has(groupKey)) map.set(groupKey, []);
    map.get(groupKey).push(item);
  }
  return map;
}

export function computeBusinessFinance({
  today,
  transactions = [],
  invoices = [],
  invoicePayments = [],
  vendorBills = [],
  billPayments = [],
  clients = [],
  vendors = [],
  advances = [],
  recurringBills = [],
  budgets = [],
}) {
  const monthKey = today.slice(0, 7);
  const days = daysInMonth(monthKey);
  const dayOfMonth = Number(today.slice(8, 10));

  const invoiceRows = invoices
    .map(invoice => decorateInvoice(
      invoice,
      invoicePayments.filter(payment => payment.invoiceId === invoice.id),
      today
    ))
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate));

  const billRows = vendorBills
    .map(bill => decorateBill(
      bill,
      billPayments.filter(payment => payment.billId === bill.id),
      today
    ))
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate));

  const clientRows = clients.map(client => {
    const ownInvoices = invoiceRows.filter(invoice => invoice.clientId === client.id);
    const invoiced = sum(ownInvoices, invoice => invoice.amount);
    const received = sum(ownInvoices, invoice => invoice.paidAmount);
    return {
      ...client,
      invoiceCount: ownInvoices.length,
      invoiced,
      received,
      outstanding: sum(ownInvoices, invoice => invoice.remainingAmount),
      overdue: sum(ownInvoices.filter(invoice => invoice.status === 'overdue'), invoice => invoice.remainingAmount),
      lastPaymentDate: ownInvoices.map(invoice => invoice.lastPaymentDate).filter(Boolean).sort().at(-1) || null,
    };
  });

  const vendorRows = vendors.map(vendor => {
    const ownBills = billRows.filter(bill => bill.vendorId === vendor.id);
    const billed = sum(ownBills, bill => bill.amount);
    const paid = sum(ownBills, bill => bill.paidAmount);
    return {
      ...vendor,
      billCount: ownBills.length,
      billed,
      paid,
      outstanding: sum(ownBills, bill => bill.remainingAmount),
      overdue: sum(ownBills.filter(bill => bill.status === 'overdue'), bill => bill.remainingAmount),
    };
  });

  const advanceRows = advances
    .map(advance => {
      const invoice = invoiceRows.find(row => row.id === advance.linkedInvoiceId);
      const bill = billRows.find(row => row.id === advance.linkedBillId);
      return {
        ...advance,
        partyName: advance.partyType === 'client'
          ? clientRows.find(client => client.id === advance.partyId)?.name || 'Client'
          : vendorRows.find(vendor => vendor.id === advance.partyId)?.name || 'Vendor',
        linkedInvoiceNumber: invoice?.invoiceNumber || null,
        linkedBillNumber: bill?.billNumber || null,
        linkedDocumentRemaining: invoice?.remainingAmount ?? bill?.remainingAmount ?? null,
      };
    })
    .sort((a, b) => b.paymentDate.localeCompare(a.paymentDate));

  const monthTx = transactions.filter(tx => tx.date.startsWith(monthKey));
  const monthExpenses = monthTx.filter(tx => tx.type === 'expense');
  const monthIncomes = monthTx.filter(tx => tx.type === 'income');
  const revenue = sum(monthIncomes, tx => tx.amount);
  const operatingExpenses = sum(monthExpenses, tx => tx.amount);
  const profit = money(revenue - operatingExpenses);
  const margin = revenue > 0 ? percent(profit, revenue) : 0;

  const monthKeys = lastMonthKeys(6, monthKey);
  const monthlySeries = monthKeys.map(key => {
    const keyTx = transactions.filter(tx => tx.date.startsWith(key));
    const monthRevenue = sum(keyTx.filter(tx => tx.type === 'income'), tx => tx.amount);
    const monthOperating = sum(keyTx.filter(tx => tx.type === 'expense'), tx => tx.amount);
    return {
      month: key,
      label: monthLabel(key),
      revenue: monthRevenue,
      expenses: monthOperating,
      profit: money(monthRevenue - monthOperating),
    };
  });

  const previousMonthKey = monthKeys[monthKeys.length - 2];
  const previous = monthlySeries.find(row => row.month === previousMonthKey) || { revenue: 0, expenses: 0, profit: 0 };
  const revenueGrowth = previous.revenue > 0 ? percent(revenue - previous.revenue, previous.revenue) : null;
  const expenseGrowth = previous.expenses > 0
    ? percent(operatingExpenses - previous.expenses, previous.expenses)
    : null;
  const history = monthlySeries.slice(0, -1);
  const predictedRevenue = projectNextMonth({
    current: revenue,
    currentDay: dayOfMonth,
    days,
    history: history.map(row => row.revenue),
  });
  const predictedExpenses = projectNextMonth({
    current: operatingExpenses,
    currentDay: dayOfMonth,
    days,
    history: history.map(row => row.expenses),
  });

  const totalReceivables = sum(invoiceRows, row => row.remainingAmount);
  const overdueInvoices = invoiceRows.filter(row => row.status === 'overdue');
  const overdueReceivables = sum(overdueInvoices, row => row.remainingAmount);
  const dueSoonInvoices = invoiceRows.filter(row => row.isDueSoon || row.isDueToday);
  const totalInvoiced = sum(invoiceRows, row => row.amount);
  const totalCollected = sum(invoiceRows, row => row.paidAmount);
  const collectionRate = percent(totalCollected, totalInvoiced);

  const totalPayables = sum(billRows, row => row.remainingAmount);
  const overdueBills = billRows.filter(row => row.status === 'overdue');
  const overduePayables = sum(overdueBills, row => row.remainingAmount);
  const dueSoonBills = billRows.filter(row => row.isDueSoon || row.isDueToday);

  const horizon = addDays(today, 30);
  const expectedInflows30 = sum(
    invoiceRows.filter(row => row.remainingAmount > 0 && row.dueDate <= horizon),
    row => row.remainingAmount
  );
  const recurringDue = recurringBills
    .filter(bill => bill.nextDueDate <= horizon)
    .map(bill => ({
      id: bill.id,
      name: bill.name,
      amount: Number(bill.amount),
      dueDate: bill.nextDueDate,
      category: bill.category,
      autoPay: bill.autoPay,
      daysUntilDue: diffDays(today, bill.nextDueDate),
      isOverdue: bill.nextDueDate < today,
      kind: 'recurring',
    }));
  const expectedOutflows30 = money(
    sum(billRows.filter(row => row.remainingAmount > 0 && row.dueDate <= horizon), row => row.remainingAmount)
    + sum(recurringDue, bill => bill.amount)
  );
  const netCashThisMonth = money(revenue - operatingExpenses);
  const projectedNet30 = money(netCashThisMonth + expectedInflows30 - expectedOutflows30);

  const upcomingObligations = [
    ...billRows
      .filter(row => row.remainingAmount > 0)
      .map(row => ({
        id: row.id,
        name: `${row.vendorName || 'Vendor'} · ${row.billNumber}`,
        amount: row.remainingAmount,
        dueDate: row.dueDate,
        category: row.category,
        daysUntilDue: row.dueInDays,
        isOverdue: row.status === 'overdue',
        kind: 'bill',
      })),
    ...recurringDue.map(bill => ({ ...bill, kind: 'recurring' })),
  ].sort((a, b) => a.dueDate.localeCompare(b.dueDate));

  const agingBuckets = [
    { label: 'Current', amount: sum(invoiceRows.filter(row => row.remainingAmount > 0 && row.dueInDays >= 0), row => row.remainingAmount) },
    { label: '1–30 days', amount: sum(invoiceRows.filter(row => row.overdueDays >= 1 && row.overdueDays <= 30), row => row.remainingAmount) },
    { label: '31–60 days', amount: sum(invoiceRows.filter(row => row.overdueDays > 30 && row.overdueDays <= 60), row => row.remainingAmount) },
    { label: '60+ days', amount: sum(invoiceRows.filter(row => row.overdueDays > 60), row => row.remainingAmount) },
  ];

  const categoryBreakdown = buildCategoryBreakdown(monthExpenses);
  const expenseBudgets = buildBudgetRows(budgets, monthExpenses);
  const budgetTotal = sum(budgets, budget => Number(budget.monthlyLimit) || 0);

  const paymentHistory = invoicePayments
    .map(payment => {
      const invoice = invoiceRows.find(row => row.id === payment.invoiceId);
      return {
        ...payment,
        invoiceNumber: invoice?.invoiceNumber || '',
        clientName: clientRows.find(client => client.id === payment.clientId)?.name || 'Client',
      };
    })
    .sort((a, b) => b.paymentDate.localeCompare(a.paymentDate));

  return {
    asOf: today,
    monthKey,
    monthName: monthLabel(monthKey, { short: false }),
    metrics: {
      revenue,
      operatingExpenses,
      profit,
      margin,
      revenueGrowth,
      expenseGrowth,
      totalReceivables,
      overdueReceivables,
      overdueInvoiceCount: overdueInvoices.length,
      dueSoonInvoiceCount: dueSoonInvoices.length,
      totalPayables,
      overduePayables,
      overdueBillCount: overdueBills.length,
      dueSoonBillCount: dueSoonBills.length,
      totalInvoiced,
      totalCollected,
      collectionRate,
      netCashThisMonth,
      totalBudget: budgetTotal,
      budgetRemaining: money(budgetTotal - operatingExpenses),
      openAdvancesReceived: sum(
        advanceRows.filter(row => row.direction === 'received' && row.remainingAmount > 0),
        row => row.remainingAmount
      ),
      openAdvancesPaid: sum(
        advanceRows.filter(row => row.direction === 'paid' && row.remainingAmount > 0),
        row => row.remainingAmount
      ),
    },
    predictions: {
      nextMonthRevenue: predictedRevenue,
      nextMonthExpenses: predictedExpenses,
      nextMonthProfit: money(predictedRevenue - predictedExpenses),
      expectedInflows30,
      expectedOutflows30,
      projectedNet30,
      cashFlowRisk: projectedNet30 < 0,
    },
    cashFlow: {
      asOf: today,
      horizonDays: 30,
      horizonDate: horizon,
      startingNet: netCashThisMonth,
      expectedInflows30,
      expectedOutflows30,
      projectedNet30,
      risk: projectedNet30 < 0,
      agingBuckets,
      monthlySeries,
    },
    invoiceRows,
    billRows,
    clientRows,
    vendorRows,
    advanceRows,
    upcomingObligations: upcomingObligations.slice(0, 12),
    paymentHistory,
    categoryBreakdown,
    expenseBudgets,
    topClients: [...clientRows].sort((a, b) => b.received - a.received).slice(0, 5),
    topOutstandingClients: [...clientRows]
      .filter(client => client.outstanding > 0)
      .sort((a, b) => b.outstanding - a.outstanding)
      .slice(0, 5),
  };
}

export function estimateSettlementFromMonths(months = 0) {
  const today = new Date().toISOString().slice(0, 10);
  return addMonths(today, Math.max(0, Number(months) || 0));
}
