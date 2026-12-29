import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildBudgetRows,
  buildCategoryBreakdown,
  computePersonalFinance,
  decorateGoal,
  money,
  percent,
  projectNextMonth,
  sum,
} from '../server/finance/personal.js';

const closeTo = (actual, expected, label) => {
  assert.ok(Math.abs(actual - expected) < 0.011, `${label}: expected ${expected}, got ${actual}`);
};

test('money helpers round safely and avoid divide-by-zero', () => {
  assert.equal(money(10.005), 10.01);
  assert.equal(money(0.1 + 0.2), 0.3);
  assert.equal(sum([100, 50.5, 49.5]), 200);
  assert.equal(percent(1, 3), 33.3);
  assert.equal(percent(10, 0), 0);
});

test('projectNextMonth blends run-rate with history', () => {
  assert.equal(projectNextMonth({ current: 0, currentDay: 10, days: 30, history: [] }), 0);
  assert.equal(projectNextMonth({ current: 0, currentDay: 10, days: 30, history: [600, 900] }), 750);
  assert.equal(projectNextMonth({ current: 1000, currentDay: 10, days: 30, history: [1000] }), 2200);
  assert.equal(projectNextMonth({ current: 900, currentDay: 15, days: 30, history: [] }), 1800);
});

test('budget rows cover every status', () => {
  const budgets = [
    { id: '1', category: 'Food & Dining', monthlyLimit: 1000, isFixed: false },
    { id: '2', category: 'Shopping', monthlyLimit: 1000, isFixed: false },
    { id: '3', category: 'Transportation', monthlyLimit: 1000, isFixed: false },
    { id: '4', category: 'Entertainment', monthlyLimit: 1000, isFixed: false },
    { id: '5', category: 'Rent', monthlyLimit: 0, isFixed: true },
  ];
  const rows = buildBudgetRows(budgets, [
    { category: 'Food & Dining', amount: 500 },
    { category: 'Shopping', amount: 800 },
    { category: 'Transportation', amount: 1000 },
    { category: 'Entertainment', amount: 1200 },
    { category: 'Healthcare', amount: 250 },
  ]);
  const byCategory = Object.fromEntries(rows.map(row => [row.category, row]));

  assert.equal(byCategory['Food & Dining'].status, 'on_track');
  assert.equal(byCategory['Food & Dining'].remaining, 500);
  assert.equal(byCategory.Shopping.status, 'warning');
  assert.equal(byCategory.Shopping.percent, 80);
  assert.equal(byCategory.Transportation.status, 'limit_reached');
  assert.equal(byCategory.Transportation.remaining, 0);
  assert.equal(byCategory.Entertainment.status, 'exceeded');
  assert.equal(byCategory.Entertainment.remaining, -200);
  assert.equal(byCategory.Rent.status, 'unbudgeted');
  assert.equal(byCategory.Healthcare.status, 'unbudgeted');
  assert.equal(byCategory.Healthcare.id, null);
  assert.equal(byCategory.Healthcare.spent, 250);
  // Configured budgets sort before unbudgeted categories.
  assert.ok(rows.findIndex(row => row.category === 'Rent') < rows.findIndex(row => row.category === 'Healthcare'));
});

test('category breakdown is sorted by amount with percentages', () => {
  const rows = buildCategoryBreakdown([
    { category: 'Food & Dining', amount: 250 },
    { category: 'Shopping', amount: 750 },
    { category: 'Food & Dining', amount: 250 },
  ]);
  assert.deepEqual(rows.map(row => row.category), ['Shopping', 'Food & Dining']);
  assert.equal(rows[0].amount, 750);
  assert.equal(rows[0].percent, 60);
  assert.equal(rows[1].amount, 500);
  assert.equal(rows[1].percent, 40);
  assert.equal(buildCategoryBreakdown([]).length, 0);
});

test('decorateGoal calculates progress, estimated date and status', () => {
  const today = '2026-12-21';
  const achieved = decorateGoal({ targetAmount: 1000, savedAmount: 1200, monthlyContribution: 100 }, today);
  assert.equal(achieved.status, 'achieved');
  assert.equal(achieved.remaining, 0);
  assert.equal(achieved.progress, 100);
  assert.equal(achieved.monthsToGoal, 0);
  assert.equal(achieved.estimatedDate, today);

  const onTrack = decorateGoal({ targetAmount: 100000, savedAmount: 20000, monthlyContribution: 5000, targetDate: '2028-12-21' }, today);
  assert.equal(onTrack.status, 'on_track');
  assert.equal(onTrack.remaining, 80000);
  assert.equal(onTrack.progress, 20);
  assert.equal(onTrack.monthsToGoal, 16);
  assert.equal(onTrack.estimatedDate, '2028-04-21');

  const behind = decorateGoal({ targetAmount: 100000, savedAmount: 20000, monthlyContribution: 5000, targetDate: '2027-06-21' }, today);
  assert.equal(behind.status, 'behind');
  assert.equal(behind.daysToTarget > 0, true);

  const past = decorateGoal({ targetAmount: 100000, savedAmount: 20000, monthlyContribution: 5000, targetDate: '2026-01-01' }, today);
  assert.equal(past.status, 'behind');

  const noContribution = decorateGoal({ targetAmount: 5000, savedAmount: 1000, monthlyContribution: 0 }, today);
  assert.equal(noContribution.status, 'active');
  assert.equal(noContribution.estimatedDate, null);
  assert.equal(noContribution.monthsToGoal, null);
});

test('empty account produces zero totals and no phantom money', () => {
  const finance = computePersonalFinance({ today: '2026-12-21' });
  assert.equal(finance.totals.totalIncome, 0);
  assert.equal(finance.totals.totalExpenses, 0);
  assert.equal(finance.totals.rawSpendingBudget, 0);
  assert.equal(finance.totals.availableBalance, 0);
  assert.equal(finance.today.dailyAllowance, 0);
  assert.equal(finance.today.leftToday, 0);
  assert.equal(finance.today.isOverDailyLimit, false);
  assert.equal(finance.today.daysRemaining, 11);
  assert.equal(finance.goals.length, 0);
  assert.equal(finance.budgetRows.length, 0);
  assert.equal(finance.upcomingBills.length, 0);
  assert.equal(finance.predictions.nextMonthExpenses, 0);
  assert.equal(finance.predictions.nextMonthIncome, 0);
  assert.equal(finance.predictions.expectedSavings, 0);
  assert.equal(finance.dailySeries.length, 31);
  assert.equal(finance.monthlySeries.length, 6);
  assert.equal(finance.monthlySeries.at(-1).month, '2026-12');
  assert.ok(finance.monthlySeries.every(row => row.income === 0 && row.expenses === 0));
});

test('daily allowance and savings allocation follow the personal rules', () => {
  const today = '2026-12-21';
  const finance = computePersonalFinance({
    today,
    incomeSources: [
      { id: 'i1', name: 'Salary', category: 'Salary', amount: 85000, creditDay: 1, createdAt: '2026-11-01' },
    ],
    budgets: [
      { id: 'b1', category: 'Rent', monthlyLimit: 20000, isFixed: true },
      { id: 'b2', category: 'Food & Dining', monthlyLimit: 8000, isFixed: false },
    ],
    goals: [
      { id: 'g1', name: 'Emergency Fund', targetAmount: 100000, savedAmount: 20000, monthlyContribution: 5000, targetDate: '2027-12-31' },
      { id: 'g2', name: 'Done', targetAmount: 1000, savedAmount: 1000, monthlyContribution: 500, targetDate: '2027-12-31' },
    ],
    transactions: [
      { type: 'expense', amount: 450, category: 'Food & Dining', date: '2026-12-21' },
      { type: 'expense', amount: 20000, category: 'Rent', date: '2026-12-05' },
      { type: 'expense', amount: 300, category: 'Shopping', date: '2026-12-10' },
      { type: 'expense', amount: 700, category: 'Food & Dining', date: '2026-12-20' },
      { type: 'income', amount: 1200, category: 'Other Income', date: '2026-12-15' },
      { type: 'income', amount: 85000, category: 'Salary', date: '2026-12-01' },
    ],
    bills: [
      { id: 'bill1', name: 'Electricity', amount: 1500, nextDueDate: '2026-12-24' },
      { id: 'bill2', name: 'Old bill', amount: 500, nextDueDate: '2026-12-19' },
    ],
  });

  // Planned salary 85,000 + other income 1,200; the salary credit is not double counted.
  assert.equal(finance.totals.plannedIncome, 85000);
  assert.equal(finance.totals.otherIncome, 1200);
  assert.equal(finance.totals.totalIncome, 86200);
  assert.equal(finance.totals.mandatoryExpenses, 20000);
  // Only the active goal's monthly contribution (5,000) reduces the spendable pool.
  assert.equal(finance.totals.savingsAllocation, 5000);
  assert.equal(finance.totals.rawSpendingBudget, 61200);
  assert.equal(finance.totals.totalExpenses, 21450);
  assert.equal(finance.totals.fixedSpent, 20000);
  assert.equal(finance.totals.flexibleSpent, 1450);
  assert.equal(finance.totals.flexibleRemaining, 59750);
  assert.equal(finance.totals.availableBalance, 64750);
  assert.equal(finance.totals.totalBudget, 28000);
  assert.equal(finance.totals.budgetRemaining, 6550);
  assert.equal(finance.totals.totalSaved, 21000);
  assert.equal(finance.totals.savingsRate, 75.1);

  // Pool before today = 61,200 - 1,000 (300 Shopping + 700 Food before today).
  assert.equal(finance.today.poolBeforeToday, 60200);
  closeTo(finance.today.dailyAllowance, 60200 / 11, 'daily allowance');
  assert.equal(finance.today.flexibleToday, 450);
  assert.equal(finance.today.fixedToday, 0);
  assert.equal(finance.today.spentToday, 450);
  closeTo(finance.today.leftToday, 60200 / 11 - 450, 'left today');
  assert.equal(finance.today.isOverDailyLimit, false);

  const food = finance.budgetRows.find(row => row.category === 'Food & Dining');
  assert.equal(food.spent, 1150);
  assert.equal(food.remaining, 6850);
  assert.equal(food.status, 'on_track');
  const rent = finance.budgetRows.find(row => row.category === 'Rent');
  assert.equal(rent.spent, 20000);
  assert.equal(rent.status, 'limit_reached');
  const shopping = finance.budgetRows.find(row => row.category === 'Shopping');
  assert.equal(shopping.status, 'unbudgeted');
  assert.equal(shopping.spent, 300);

  const goal = finance.goals.find(row => row.id === 'g1');
  assert.equal(goal.progress, 20);
  assert.equal(finance.goals.find(row => row.id === 'g2').status, 'achieved');

  assert.equal(finance.upcomingBills[0].id, 'bill2', 'bills sort by due date');
  assert.equal(finance.upcomingBills[0].isOverdue, true);
  assert.equal(finance.upcomingBills[0].daysUntilDue, -2);
  assert.equal(finance.upcomingBills[1].daysUntilDue, 3);
  assert.equal(finance.upcomingBills[1].isOverdue, false);

  assert.equal(finance.categoryBreakdown[0].category, 'Rent');
  assert.equal(finance.categoryBreakdown[0].amount, 20000);
  assert.equal(finance.monthlySeries.at(-1).income, 86200);
  assert.equal(finance.monthlySeries.at(-1).expenses, 21450);
  assert.equal(finance.monthlySeries.at(-1).savings, 64750);
  assert.equal(finance.dailySeries[4].spending, 20000, '5 December rent');
  assert.equal(finance.dailySeries[4].fixed, 20000);
  assert.equal(finance.dailySeries[20].isToday, true);
  assert.equal(finance.dailySeries[21].isFuture, true);
});

test('daily limit flags trigger when today exceeds the allowance', () => {
  const finance = computePersonalFinance({
    today: '2026-12-21',
    budgets: [{ id: 'b1', category: 'Food & Dining', monthlyLimit: 8000, isFixed: false }],
    transactions: [
      { type: 'income', amount: 5000, category: 'Freelance', date: '2026-12-01' },
      { type: 'expense', amount: 2000, category: 'Food & Dining', date: '2026-12-21' },
    ],
  });
  // 5,000 / 11 days = 454.55 daily allowance; 2,000 spent today goes over.
  closeTo(finance.today.dailyAllowance, 5000 / 11, 'allowance');
  assert.equal(finance.today.isOverDailyLimit, true);
  assert.equal(finance.today.isDailyLimitReached, true);
  assert.ok(finance.today.leftToday < 0);
  assert.equal(finance.budgetRows[0].status, 'on_track');
});

test('flexible category budgets split into daily allowances while fixed budgets stay whole', () => {
  const finance = computePersonalFinance({
    today: '2026-12-21',
    incomeSources: [
      { id: 'i1', name: 'Salary', category: 'Salary', amount: 85000, creditDay: 1, createdAt: '2026-11-01' },
    ],
    budgets: [
      { id: 'b1', category: 'Rent', monthlyLimit: 20000, isFixed: true },
      { id: 'b2', category: 'Food & Dining', monthlyLimit: 8000, isFixed: false },
      { id: 'b3', category: 'Transportation', monthlyLimit: 3000, isFixed: false },
    ],
    transactions: [
      { type: 'expense', amount: 20000, category: 'Rent', date: '2026-12-05' },
      { type: 'expense', amount: 700, category: 'Food & Dining', date: '2026-12-20' },
      { type: 'expense', amount: 450, category: 'Food & Dining', date: '2026-12-21' },
      { type: 'expense', amount: 300, category: 'Transportation', date: '2026-12-10' },
      { type: 'expense', amount: 250, category: 'Transportation', date: '2026-12-21' },
      { type: 'expense', amount: 300, category: 'Shopping', date: '2026-12-10' },
    ],
  });

  // Fixed budgets never become daily allowances.
  assert.deepEqual(finance.categoryAllowances.map(row => row.category), ['Food & Dining', 'Transportation']);

  const food = finance.categoryAllowances.find(row => row.category === 'Food & Dining');
  assert.equal(food.monthlyLimit, 8000);
  assert.equal(food.spentBeforeToday, 700);
  assert.equal(food.spentToday, 450);
  assert.equal(food.spent, 1150);
  assert.equal(food.remaining, 6850);
  // (8,000 - 700 spent before today) / 11 days remaining.
  closeTo(food.dailyAllowance, 7300 / 11, 'food daily allowance');
  closeTo(food.leftToday, 7300 / 11 - 450, 'food left today');
  assert.equal(food.isOverDailyLimit, false);
  assert.equal(food.isDailyLimitReached, false);
  assert.equal(food.status, 'on_track');

  const transport = finance.categoryAllowances.find(row => row.category === 'Transportation');
  // (3,000 - 300) / 11 = 245.45, but 250 was already spent today.
  closeTo(transport.dailyAllowance, 2700 / 11, 'transport daily allowance');
  closeTo(transport.leftToday, 2700 / 11 - 250, 'transport left today');
  assert.equal(transport.isOverDailyLimit, true);
  assert.equal(transport.isDailyLimitReached, true);
  assert.equal(transport.spent, 550);
  assert.equal(transport.remaining, 2450);

  // Whole monthly budget tracks fixed + flexible + unbudgeted spending together.
  assert.equal(finance.monthlyBudget.hasBudgets, true);
  assert.equal(finance.monthlyBudget.totalLimit, 31000);
  assert.equal(finance.monthlyBudget.totalSpent, 22000);
  assert.equal(finance.monthlyBudget.remaining, 9000);
  assert.equal(finance.monthlyBudget.percent, 71);
  assert.equal(finance.monthlyBudget.fixedLimit, 20000);
  assert.equal(finance.monthlyBudget.fixedSpent, 20000);
  assert.equal(finance.monthlyBudget.fixedRemaining, 0);
  assert.equal(finance.monthlyBudget.flexibleLimit, 11000);
  assert.equal(finance.monthlyBudget.flexibleBudgetedSpent, 1700);
  assert.equal(finance.monthlyBudget.unbudgetedFlexibleSpent, 300);
  assert.equal(finance.monthlyBudget.flexibleSpent, 2000);
  assert.equal(finance.monthlyBudget.todaySpent, 700);
  assert.equal(finance.monthlyBudget.todayFixed, 0);
  assert.equal(finance.monthlyBudget.todayFlexible, 700);
  assert.equal(finance.totals.flexibleLimit, 11000);
  assert.equal(finance.totals.flexibleBudgetedSpent, 1700);
  assert.equal(finance.totals.unbudgetedFlexibleSpent, 300);
});

test('category daily allowance stops at zero when the category is already exhausted', () => {
  const finance = computePersonalFinance({
    today: '2026-12-21',
    budgets: [{ id: 'b1', category: 'Food & Dining', monthlyLimit: 5000, isFixed: false }],
    transactions: [
      { type: 'income', amount: 20000, category: 'Freelance', date: '2026-12-01' },
      { type: 'expense', amount: 5000, category: 'Food & Dining', date: '2026-12-10' },
      { type: 'expense', amount: 100, category: 'Food & Dining', date: '2026-12-21' },
    ],
  });
  const food = finance.categoryAllowances[0];
  assert.equal(food.spentBeforeToday, 5000);
  assert.equal(food.poolBeforeToday, 0);
  assert.equal(food.dailyAllowance, 0);
  assert.equal(food.leftToday, -100);
  assert.equal(food.isOverDailyLimit, true);
  assert.equal(food.isDailyLimitReached, false);
  assert.equal(food.status, 'exceeded');
  assert.equal(finance.monthlyBudget.totalLimit, 5000);
  assert.equal(finance.monthlyBudget.totalSpent, 5100);
  assert.equal(finance.monthlyBudget.remaining, -100);
});

test('upcoming bills surface overdue and due-soon obligations', () => {
  const finance = computePersonalFinance({
    today: '2026-12-21',
    bills: [{ id: 'b', name: 'Internet', amount: 999, nextDueDate: '2026-12-21' }],
  });
  assert.equal(finance.upcomingBills[0].isOverdue, false);
  assert.equal(finance.upcomingBills[0].daysUntilDue, 0);
});
