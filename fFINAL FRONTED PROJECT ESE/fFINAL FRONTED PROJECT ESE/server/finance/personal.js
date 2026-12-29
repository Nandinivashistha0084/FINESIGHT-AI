import { addMonths, daysInMonth, diffDays, lastMonthKeys, monthLabel } from '../utils/dates.js';
import { categoryColor } from './constants.js';

export const money = value => Math.round((Number(value) || 0) * 100) / 100;
export const sum = (items, pick = item => item) => money(items.reduce((total, item) => total + (Number(pick(item)) || 0), 0));
export const percent = (part, whole) => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : 0);
export const average = values => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0);

/** Weighted next-month estimate: 60% current run-rate + 40% recent history. */
export function projectNextMonth({ current, currentDay, days, history = [] }) {
  const runRate = current > 0 ? (current / Math.max(1, currentDay)) * days : 0;
  const historyValues = history.filter(value => value > 0);
  if (current > 0 && historyValues.length) return money(runRate * 0.6 + average(historyValues) * 0.4);
  if (current > 0) return money(runRate);
  if (historyValues.length) return money(average(historyValues));
  return 0;
}

/** Shared budget status so rows, category allowances and alerts agree. */
export function budgetStatus(limit, spent) {
  const consumed = percent(spent, limit);
  let status = 'on_track';
  if (limit <= 0) status = 'unbudgeted';
  else if (spent > limit) status = 'exceeded';
  else if (spent >= limit) status = 'limit_reached';
  else if (consumed >= 80) status = 'warning';
  return { consumed, status };
}

/** Shared budget rows for personal and business planners. */
export function buildBudgetRows(budgets, monthExpenses) {
  const spentByCategory = new Map();
  for (const transaction of monthExpenses) {
    spentByCategory.set(
      transaction.category,
      money((spentByCategory.get(transaction.category) || 0) + Number(transaction.amount))
    );
  }
  const configured = budgets.map(budget => {
    const spent = spentByCategory.get(budget.category) || 0;
    const limit = Number(budget.monthlyLimit) || 0;
    const { consumed, status } = budgetStatus(limit, spent);
    return {
      id: budget.id,
      category: budget.category,
      monthlyLimit: limit,
      isFixed: Boolean(budget.isFixed),
      color: budget.color || categoryColor(budget.category),
      spent,
      remaining: money(limit - spent),
      percent: consumed,
      status,
    };
  });

  const configuredNames = new Set(budgets.map(budget => budget.category));
  const unbudgeted = [...spentByCategory.entries()]
    .filter(([category]) => !configuredNames.has(category))
    .map(([category, spent]) => ({
      id: null,
      category,
      monthlyLimit: 0,
      isFixed: false,
      color: categoryColor(category),
      spent,
      remaining: 0,
      percent: 0,
      status: 'unbudgeted',
    }));

  return [...configured, ...unbudgeted].sort((a, b) => {
    if (a.id && !b.id) return -1;
    if (!a.id && b.id) return 1;
    return b.spent - a.spent || b.monthlyLimit - a.monthlyLimit;
  });
}

export function buildCategoryBreakdown(expenses) {
  const totals = new Map();
  for (const transaction of expenses) {
    totals.set(transaction.category, money((totals.get(transaction.category) || 0) + Number(transaction.amount)));
  }
  const total = sum([...totals.values()]);
  return [...totals.entries()]
    .map(([category, amount]) => ({
      category,
      amount,
      color: categoryColor(category),
      percent: percent(amount, total),
    }))
    .sort((a, b) => b.amount - a.amount);
}

export function decorateGoal(goal, today) {
  const target = Number(goal.targetAmount) || 0;
  const saved = Math.min(Number(goal.savedAmount) || 0, target || Number(goal.savedAmount) || 0);
  const actualSaved = Number(goal.savedAmount) || 0;
  const remaining = Math.max(0, money(target - actualSaved));
  const progress = target > 0 ? Math.min(100, percent(actualSaved, target)) : 0;
  const monthlyContribution = Number(goal.monthlyContribution) || 0;

  let estimatedDate = null;
  let monthsToGoal = null;
  if (actualSaved >= target) {
    estimatedDate = today;
    monthsToGoal = 0;
  } else if (monthlyContribution > 0) {
    monthsToGoal = Math.ceil(remaining / monthlyContribution);
    estimatedDate = addMonths(today, monthsToGoal);
  }

  let status = 'active';
  if (actualSaved >= target) {
    status = 'achieved';
  } else if (goal.targetDate) {
    const monthsLeft = Math.max(0, diffDays(today, goal.targetDate) / 30.44);
    const projected = actualSaved + monthlyContribution * monthsLeft;
    status = goal.targetDate < today || projected + 0.01 < target ? 'behind' : 'on_track';
  }

  return {
    ...goal,
    targetAmount: target,
    savedAmount: actualSaved,
    monthlyContribution,
    remaining,
    progress,
    saved,
    status,
    estimatedDate,
    monthsToGoal,
    daysToTarget: goal.targetDate ? diffDays(today, goal.targetDate) : null,
  };
}

function monthIncome(monthKey, transactions, incomeSources, salarySource, earliestSourceMonth) {
  const monthTx = transactions.filter(tx => tx.date.startsWith(monthKey) && tx.type === 'income');
  const plannedActive = incomeSources.length > 0 && earliestSourceMonth && monthKey >= earliestSourceMonth;
  if (!plannedActive) return sum(monthTx);
  const planned = sum(incomeSources, source => source.amount);
  const other = monthTx.filter(tx => !(salarySource && tx.category === 'Salary'));
  return money(planned + sum(other, tx => tx.amount));
}

/**
 * Personal Mode rules:
 * Available spending budget = income - fixed obligations - savings allocation.
 * Daily allowance = (budget left before today) / remaining days (including today).
 * Spending in categories marked fixed is excluded from flexible spending.
 */
export function computePersonalFinance({
  today,
  incomeSources = [],
  transactions = [],
  budgets = [],
  goals = [],
  bills = [],
}) {
  const monthKey = today.slice(0, 7);
  const days = daysInMonth(monthKey);
  const dayOfMonth = Number(today.slice(8, 10));
  const daysRemaining = days - dayOfMonth + 1;
  const monthTx = transactions.filter(tx => tx.date.startsWith(monthKey));
  const expenses = monthTx.filter(tx => tx.type === 'expense');
  const incomeTx = monthTx.filter(tx => tx.type === 'income');

  const hasSalarySource = incomeSources.some(source => source.category === 'Salary');
  const countedIncomeTx = hasSalarySource
    ? incomeTx.filter(tx => tx.category !== 'Salary')
    : incomeTx;
  const plannedIncome = sum(incomeSources, source => source.amount);
  const otherIncome = sum(countedIncomeTx, tx => tx.amount);
  const totalIncome = money(plannedIncome + otherIncome);

  const fixedCategories = new Set(
    budgets.filter(budget => budget.isFixed && Number(budget.monthlyLimit) > 0).map(budget => budget.category)
  );
  const mandatoryExpenses = sum(
    budgets.filter(budget => budget.isFixed && Number(budget.monthlyLimit) > 0),
    budget => budget.monthlyLimit
  );
  const fixedSpent = sum(expenses.filter(tx => fixedCategories.has(tx.category)), tx => tx.amount);
  const flexibleSpent = sum(expenses.filter(tx => !fixedCategories.has(tx.category)), tx => tx.amount);
  const totalExpenses = sum(expenses, tx => tx.amount);

  const goalRows = goals.map(goal => decorateGoal(goal, today));
  const savingsAllocation = sum(
    goalRows.filter(goal => goal.status !== 'achieved'),
    goal => goal.monthlyContribution
  );

  const rawSpendingBudget = money(totalIncome - mandatoryExpenses - savingsAllocation);
  const flexibleBeforeToday = sum(
    expenses.filter(tx => !fixedCategories.has(tx.category) && tx.date < today),
    tx => tx.amount
  );
  const flexibleToday = sum(
    expenses.filter(tx => !fixedCategories.has(tx.category) && tx.date === today),
    tx => tx.amount
  );
  const totalToday = sum(expenses.filter(tx => tx.date === today), tx => tx.amount);
  const fixedToday = money(totalToday - flexibleToday);

  const poolBeforeToday = rawSpendingBudget - flexibleBeforeToday;
  const dailyAllowance = poolBeforeToday > 0 ? money(poolBeforeToday / daysRemaining) : 0;
  const leftToday = money(dailyAllowance - flexibleToday);
  const flexibleRemaining = money(rawSpendingBudget - flexibleSpent);

  const totalBudget = sum(budgets, budget => budget.monthlyLimit);
  const budgetRows = buildBudgetRows(budgets, expenses);
  const categoryBreakdown = buildCategoryBreakdown(expenses);
  const budgetRemaining = totalBudget > 0 ? money(totalBudget - totalExpenses) : flexibleRemaining;

  // Each flexible (non-fixed) category budget gets its own daily allowance:
  // (monthly limit minus what was already spent before today) / remaining days.
  // Fixed budgets such as rent stay reserved for the month and are never split daily.
  const flexibleBudgets = budgets.filter(budget => !budget.isFixed && Number(budget.monthlyLimit) > 0);
  const flexibleBudgetCategories = new Set(flexibleBudgets.map(budget => budget.category));
  const categoryAllowances = flexibleBudgets.map(budget => {
    const limit = Number(budget.monthlyLimit) || 0;
    const categoryExpenses = expenses.filter(tx => tx.category === budget.category);
    const spentBeforeToday = sum(categoryExpenses.filter(tx => tx.date < today), tx => tx.amount);
    const spentToday = sum(categoryExpenses.filter(tx => tx.date === today), tx => tx.amount);
    const spent = money(spentBeforeToday + spentToday);
    const remaining = money(limit - spent);
    const poolBeforeToday = money(limit - spentBeforeToday);
    const dailyAllowance = poolBeforeToday > 0 ? money(poolBeforeToday / daysRemaining) : 0;
    const leftToday = money(dailyAllowance - spentToday);
    const { consumed, status } = budgetStatus(limit, spent);
    return {
      id: budget.id,
      category: budget.category,
      color: budget.color || categoryColor(budget.category),
      monthlyLimit: limit,
      spent,
      spentBeforeToday,
      spentToday,
      remaining,
      percent: consumed,
      status,
      poolBeforeToday,
      dailyAllowance,
      leftToday,
      isOverDailyLimit: spentToday > dailyAllowance,
      isDailyLimitReached: dailyAllowance > 0 && spentToday >= dailyAllowance,
    };
  });

  const flexibleLimit = sum(flexibleBudgets, budget => budget.monthlyLimit);
  const flexibleBudgetedSpent = sum(
    expenses.filter(tx => flexibleBudgetCategories.has(tx.category)),
    tx => tx.amount
  );
  const unbudgetedFlexibleSpent = money(flexibleSpent - flexibleBudgetedSpent);
  const monthlyBudget = {
    hasBudgets: budgets.length > 0,
    totalLimit: totalBudget,
    totalSpent: totalExpenses,
    remaining: money(totalBudget - totalExpenses),
    percent: percent(totalExpenses, totalBudget),
    fixedLimit: mandatoryExpenses,
    fixedSpent,
    fixedRemaining: money(mandatoryExpenses - fixedSpent),
    flexibleLimit,
    flexibleBudgetedSpent,
    unbudgetedFlexibleSpent,
    flexibleSpent,
    todaySpent: totalToday,
    todayFixed: fixedToday,
    todayFlexible: flexibleToday,
  };

  const monthKeys = lastMonthKeys(6, monthKey);
  const earliestSourceMonth = incomeSources
    .map(source => String(source.createdAt || source.created_at || monthKey).slice(0, 7))
    .sort()[0] || monthKey;

  const monthlySeries = monthKeys.map(key => {
    const keyTx = transactions.filter(tx => tx.date.startsWith(key));
    const monthExpenses = sum(keyTx.filter(tx => tx.type === 'expense'), tx => tx.amount);
    const income = monthIncome(key, transactions, incomeSources, hasSalarySource, earliestSourceMonth);
    return {
      month: key,
      label: monthLabel(key),
      income,
      expenses: monthExpenses,
      savings: money(income - monthExpenses),
    };
  });

  const previousKeys = monthKeys.filter(key => key < monthKey);
  const historyExpenses = previousKeys
    .map(key => monthlySeries.find(row => row.month === key)?.expenses || 0)
    .filter(value => value > 0);
  const historyIncome = previousKeys
    .map(key => monthlySeries.find(row => row.month === key)?.income || 0)
    .filter(value => value > 0);
  const runRateExpenses = totalExpenses > 0 ? (totalExpenses / dayOfMonth) * days : 0;
  const predictedExpenses = totalExpenses > 0
    ? money(historyExpenses.length
      ? runRateExpenses * 0.6 + average(historyExpenses) * 0.4
      : runRateExpenses)
    : money(historyExpenses.length ? average(historyExpenses) : 0);

  let predictedIncome;
  if (plannedIncome > 0) {
    const historyOtherIncome = previousKeys
      .filter(key => key >= earliestSourceMonth)
      .map(key => sum(
        transactions.filter(tx => tx.date.startsWith(key) && tx.type === 'income'
          && !(hasSalarySource && tx.category === 'Salary')),
        tx => tx.amount
      ))
      .filter(value => value > 0);
    const projectedOther = historyOtherIncome.length
      ? average([otherIncome, ...historyOtherIncome])
      : otherIncome;
    predictedIncome = money(plannedIncome + projectedOther);
  } else {
    predictedIncome = projectNextMonth({
      current: totalIncome,
      currentDay: dayOfMonth,
      days,
      history: historyIncome,
    });
  }
  const predictedSavings = money(predictedIncome - predictedExpenses - savingsAllocation);
  const savingsRate = totalIncome > 0 ? percent(totalIncome - totalExpenses, totalIncome) : 0;

  const dailySeries = Array.from({ length: days }, (_, index) => {
    const day = index + 1;
    const date = `${monthKey}-${String(day).padStart(2, '0')}`;
    const dayExpenses = expenses.filter(tx => Number(tx.date.slice(8, 10)) === day);
    const flexible = sum(dayExpenses.filter(tx => !fixedCategories.has(tx.category)), tx => tx.amount);
    const fixed = sum(dayExpenses.filter(tx => fixedCategories.has(tx.category)), tx => tx.amount);
    return {
      day,
      date,
      label: `${day}`,
      spending: money(flexible + fixed),
      flexible,
      fixed,
      isToday: date === today,
      isFuture: date > today,
    };
  });

  return {
    asOf: today,
    monthKey,
    monthName: monthLabel(monthKey, { short: false }),
    totals: {
      plannedIncome,
      otherIncome,
      totalIncome,
      mandatoryExpenses,
      savingsAllocation,
      rawSpendingBudget,
      availableBalance: money(totalIncome - totalExpenses),
      totalExpenses,
      fixedSpent,
      flexibleSpent,
      flexibleRemaining,
      flexibleLimit,
      flexibleBudgetedSpent,
      unbudgetedFlexibleSpent,
      totalBudget,
      budgetRemaining,
      totalSaved: sum(goalRows, goal => goal.savedAmount),
      totalGoalTarget: sum(goalRows, goal => goal.targetAmount),
      savingsRate,
    },
    today: {
      date: today,
      dayOfMonth,
      daysInMonth: days,
      daysRemaining,
      dailyAllowance,
      spentToday: totalToday,
      flexibleToday,
      fixedToday,
      leftToday,
      poolBeforeToday: money(poolBeforeToday),
      isOverDailyLimit: dailyAllowance > 0 && flexibleToday > dailyAllowance,
      isDailyLimitReached: dailyAllowance > 0 && flexibleToday >= dailyAllowance,
    },
    predictions: {
      nextMonthExpenses: predictedExpenses,
      nextMonthIncome: predictedIncome,
      expectedSavings: predictedSavings,
      savingsShortfall: Math.max(0, money(savingsAllocation - Math.max(0, predictedSavings))),
    },
    budgetRows,
    categoryAllowances,
    monthlyBudget,
    categoryBreakdown,
    monthlySeries,
    dailySeries,
    goals: goalRows,
    upcomingBills: bills
      .map(bill => ({
        ...bill,
        daysUntilDue: diffDays(today, bill.nextDueDate),
        isOverdue: bill.nextDueDate < today,
      }))
      .sort((a, b) => a.nextDueDate.localeCompare(b.nextDueDate)),
  };
}

function incomeTxOrNet(income, expenses) {
  return money(income - expenses);
}
