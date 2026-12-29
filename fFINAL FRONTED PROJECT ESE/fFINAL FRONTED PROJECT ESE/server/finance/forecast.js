function monthKey(date) {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

function monthLabel(date) {
  return new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(date);
}

function currentMonthStart(now, timeZone) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone, year: 'numeric', month: '2-digit',
  }).formatToParts(now);
  const year = Number(parts.find(part => part.type === 'year')?.value);
  const month = Number(parts.find(part => part.type === 'month')?.value);
  return new Date(Date.UTC(year, month - 1, 1));
}

function monthlyRecurringAmount(bill) {
  const amount = Math.max(0, Number(bill.amount) || 0);
  switch (bill.frequency) {
    case 'weekly': return amount * 52 / 12;
    case 'quarterly': return amount / 3;
    case 'yearly': return amount / 12;
    default: return amount;
  }
}

/**
 * Build a conservative forecast from the user's own recent ledger.
 * No example figures or seasonal guesses are introduced. One active month is
 * allowed but is explicitly labelled as a preliminary estimate.
 */
export function buildCashflowForecast(
  transactions = [],
  recurring = [],
  now = new Date(),
  timeZone = process.env.APP_TIME_ZONE || 'Asia/Kolkata'
) {
  const history = new Map();
  const currentMonth = currentMonthStart(now, timeZone);

  for (let offset = 0; offset < 3; offset += 1) {
    const month = new Date(Date.UTC(currentMonth.getUTCFullYear(), currentMonth.getUTCMonth() - offset, 1));
    history.set(monthKey(month), { income: 0, expenses: 0 });
  }

  for (const transaction of transactions) {
    if (!transaction?.date || !Number.isFinite(Number(transaction.amount))) continue;
    const totals = history.get(String(transaction.date).slice(0, 7));
    if (!totals) continue;
    if (transaction.type === 'income') totals.income += Number(transaction.amount);
    if (transaction.type === 'expense') totals.expenses += Number(transaction.amount);
  }

  const activeMonths = [...history.values()].filter(month => month.income > 0 || month.expenses > 0);
  if (activeMonths.length === 0) return [];

  const averageIncome = activeMonths.reduce((sum, month) => sum + month.income, 0) / activeMonths.length;
  const averageExpenses = activeMonths.reduce((sum, month) => sum + month.expenses, 0) / activeMonths.length;
  const recurringMonthly = recurring.reduce((sum, bill) => sum + monthlyRecurringAmount(bill), 0);
  // Use the larger value as a conservative floor; adding both would double
  // count bills already recorded in the transaction history.
  const projectedExpense = Math.max(averageExpenses, recurringMonthly);
  const projectedIncome = averageIncome;
  const projectedSavings = projectedIncome - projectedExpense;
  const historyLabel = activeMonths.length === 1
    ? 'Preliminary estimate from 1 month of recorded activity'
    : `Average of ${activeMonths.length} months of recorded activity`;
  const keyDrivers = [historyLabel];
  if (recurringMonthly > 0) keyDrivers.push(`Recurring commitments: ₹${recurringMonthly.toFixed(0)}/month`);

  return [1, 2, 3].map(offset => {
    const month = new Date(Date.UTC(currentMonth.getUTCFullYear(), currentMonth.getUTCMonth() + offset, 15));
    return {
      month: monthLabel(month),
      projectedIncome: Math.round(projectedIncome * 100) / 100,
      projectedExpense: Math.round(projectedExpense * 100) / 100,
      projectedSavings: Math.round(projectedSavings * 100) / 100,
      keyDrivers,
    };
  });
}
