import { monthKeyOf, shiftMonth, monthLabel } from '../utils/dates.js';
import { sum, money } from './personal.js';

const inr = value => `₹${Math.round(Number(value) || 0).toLocaleString('en-IN')}`;
const pct = value => `${Math.abs(Math.round(Number(value) || 0))}%`;

const SEVERITY_ORDER = { critical: 0, warning: 1, success: 2, info: 3 };

function buildResult(insights, summary, predictions) {
  return {
    provider: 'rules',
    generatedAt: new Date().toISOString(),
    summary,
    insights: [...insights].sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]),
    recommendations: insights
      .filter(insight => insight.action)
      .slice(0, 4)
      .map(insight => ({ title: insight.title, body: insight.action })),
    predictions,
  };
}

function personalInsights({ finance, transactions = [], goals = [], bills = [] }) {
  const insights = [];
  const { totals, today, predictions, monthKey, budgetRows } = finance;
  const monthName = monthLabel(monthKey, { short: false });
  const prevMonthKey = shiftMonth(monthKey, -1);
  const prevLabel = monthLabel(prevMonthKey, { short: false });

  const hasAnything = totals.totalIncome > 0 || totals.totalExpenses > 0 || budgetRows.some(row => row.id)
    || goals.length > 0 || bills.length > 0;

  if (!hasAnything) {
    return buildResult(
      [{
        id: 'welcome',
        severity: 'info',
        icon: 'sparkles',
        title: 'Your financial workspace is ready',
        body: 'Add your income, set a few category budgets, or connect your Gmail in Gmail Sync. FinSight will turn those numbers into daily allowances and personalised insights.',
        action: 'Add your first income source from the Income page to calculate your daily spending allowance.',
        page: 'income',
      }],
      {
        headline: 'A clean slate. Let’s build your financial picture.',
        body: 'Insights appear here as soon as you add income, budgets, goals, or transactions. Nothing is pre-filled in your account.',
      },
      predictions
    );
  }

  // Month-over-month category changes and unusual spending.
  const previousByCategory = new Map();
  for (const tx of transactions) {
    if (tx.type !== 'expense' || !tx.date.startsWith(prevMonthKey)) continue;
    previousByCategory.set(tx.category, money((previousByCategory.get(tx.category) || 0) + Number(tx.amount)));
  }
  for (const row of finance.categoryBreakdown) {
    const previous = previousByCategory.get(row.category) || 0;
    if (previous > 0 && row.amount >= previous * 1.1 && row.amount - previous >= 500) {
      const growth = Math.round(((row.amount - previous) / previous) * 100);
      insights.push({
        id: `category-growth-${row.category}`,
        severity: growth >= 30 ? 'warning' : 'info',
        icon: 'trending-up',
        title: `Your ${row.category} spending increased by ${growth}% compared to last month.`,
        body: `You spent ${inr(row.amount)} on ${row.category} in ${monthName}, against ${inr(previous)} in ${prevLabel}.`,
        action: growth >= 30
          ? `Review ${row.category} transactions and set a realistic monthly cap in Budget Planner.`
          : null,
        page: 'expenses',
        metric: `+${inr(row.amount - previous)}`,
      });
    }
  }

  // Single unusually large flexible transaction.
  const flexibleByCategory = new Map();
  for (const tx of transactions) {
    if (tx.type !== 'expense' || !tx.date.startsWith(monthKey)) continue;
    const row = budgetRows.find(item => item.category === tx.category);
    if (row?.isFixed) continue;
    if (!flexibleByCategory.has(tx.category)) flexibleByCategory.set(tx.category, []);
    flexibleByCategory.get(tx.category).push(tx);
  }
  for (const [category, items] of flexibleByCategory) {
    if (items.length < 3) continue;
    const total = sum(items, item => item.amount);
    const avg = total / items.length;
    const biggest = [...items].sort((a, b) => b.amount - a.amount)[0];
    if (biggest.amount > avg * 2.5 && biggest.amount > 2000) {
      insights.push({
        id: `unusual-${biggest.id}`,
        severity: 'warning',
        icon: 'alert-triangle',
        title: `Unusual ${category} spend detected`,
        body: `${inr(biggest.amount)} at ${biggest.description} is about ${(biggest.amount / avg).toFixed(1)}× your average ${category} transaction this month.`,
        action: 'Check whether this was a one-off purchase before adjusting your budget.',
        page: 'expenses',
        metric: inr(biggest.amount),
      });
      break;
    }
  }

  // Savings prediction against the savings allocation.
  const target = totals.savingsAllocation;
  const expectedSavings = Math.max(0, finance.predictions.expectedSavings);
  const likelyNetSavings = Math.max(0, money(finance.predictions.nextMonthIncome - finance.predictions.nextMonthExpenses));
  if (target > 0) {
    if (likelyNetSavings + 0.01 >= target) {
      insights.push({
        id: 'savings-prediction',
        severity: 'success',
        icon: 'piggy-bank',
        title: `You are likely to save ${inr(likelyNetSavings)} against your ${inr(target)} target.`,
        body: `That is based on your current month’s pace and recent spending history for ${monthName}.`,
        action: null,
        page: 'goals',
        metric: `${pct((likelyNetSavings / target) * 100)} of target`,
      });
    } else {
      const gap = money(target - likelyNetSavings);
      insights.push({
        id: 'savings-prediction',
        severity: 'warning',
        icon: 'piggy-bank',
        title: `You are likely to save ${inr(likelyNetSavings)} against your ${inr(target)} target.`,
        body: `At your current pace you may fall short by ${inr(gap)} this month. Reducing optional spending can close the gap.`,
        action: `Trim about ${inr(gap)} from flexible categories such as ${finance.categoryBreakdown.find(row => row.category !== 'Rent')?.category || 'discretionary spending'} to reach your savings target.`,
        page: 'budgets',
        metric: `−${inr(gap)}`,
      });
    }
  } else if (likelyNetSavings > 0) {
    insights.push({
      id: 'savings-prediction',
      severity: 'success',
      icon: 'piggy-bank',
      title: `You are on track to save about ${inr(likelyNetSavings)} this month.`,
      body: 'Allocate part of it to a savings goal so the surplus has a purpose.',
      action: 'Create a savings goal and set a monthly contribution to make this automatic.',
      page: 'goals',
      metric: inr(likelyNetSavings),
    });
  }

  // Budget pacing.
  for (const row of budgetRows) {
    if (!row.id || row.monthlyLimit <= 0) continue;
    if (row.status === 'exceeded') {
      insights.push({
        id: `budget-${row.category}`,
        severity: 'critical',
        icon: 'alert-octagon',
        title: `Your ${row.category} budget is over by ${inr(Math.abs(row.remaining))}.`,
        body: `${inr(row.spent)} spent of a ${inr(row.monthlyLimit)} budget (${row.percent}% consumed).`,
        action: `Pause non-essential ${row.category} purchases for the rest of ${monthName}.`,
        page: 'budgets',
        metric: `${row.percent}% used`,
      });
    } else if (row.status === 'limit_reached') {
      insights.push({
        id: `budget-${row.category}`,
        severity: 'warning',
        icon: 'alert-triangle',
        title: `Your ${row.category} budget is fully used.`,
        body: `${inr(row.spent)} of ${inr(row.monthlyLimit)} has been consumed in ${monthName}. Any further spend will exceed it.`,
        action: `Move a small amount from a lower-priority category if ${row.category} spending is essential.`,
        page: 'budgets',
        metric: '100% used',
      });
    } else if (row.status === 'warning') {
      insights.push({
        id: `budget-${row.category}`,
        severity: 'warning',
        icon: 'gauge',
        title: `Your ${row.category} budget is almost exhausted.`,
        body: `${row.percent}% consumed — only ${inr(row.remaining)} remains from ${inr(row.monthlyLimit)}.`,
        action: `Keep ${row.category} spending under ${inr(row.remaining)} for the rest of the month.`,
        page: 'budgets',
        metric: `${row.percent}% used`,
      });
    }
  }

  // Next month expense prediction.
  if (predictions.nextMonthExpenses > 0) {
    insights.push({
      id: 'expense-forecast',
      severity: 'info',
      icon: 'line-chart',
      title: `Your predicted expenses for next month are ${inr(predictions.nextMonthExpenses)}.`,
      body: `This blends your ${monthName} run-rate with recent completed months. Predicted income is ${inr(predictions.nextMonthIncome)}.`,
      action: predictions.expectedSavings < 0
        ? 'Plan to reduce spending next month or increase income to keep the budget balanced.'
        : null,
      page: 'daily',
      metric: inr(predictions.nextMonthExpenses),
    });
  }

  // Daily allowance.
  if (today.dailyAllowance > 0 && today.isDailyLimitReached) {
    const over = money(today.flexibleToday - today.dailyAllowance);
    insights.push({
      id: 'daily-limit',
      severity: today.isOverDailyLimit ? 'warning' : 'info',
      icon: 'calendar-clock',
      title: today.isOverDailyLimit
        ? `You are ${inr(over)} over today’s spending allowance.`
        : 'You have reached today’s spending allowance.',
      body: `Flexible spend today is ${inr(today.flexibleToday)} against an allowance of ${inr(today.dailyAllowance)}. Tomorrow’s allowance recalculates across ${today.daysRemaining - 1} remaining day(s).`,
      action: today.isOverDailyLimit
        ? 'Keep tomorrow’s flexible spending below your recalculated allowance to stay on pace.'
        : null,
      page: 'daily',
      metric: inr(today.flexibleToday),
    });
  } else if (totals.rawSpendingBudget > 0 && today.leftToday >= 0 && today.leftToday < today.dailyAllowance * 0.2) {
    insights.push({
      id: 'daily-low',
      severity: 'info',
      icon: 'calendar-clock',
      title: `Only ${inr(today.leftToday)} of today’s allowance is left.`,
      body: `You have spent ${inr(today.flexibleToday)} of your ${inr(today.dailyAllowance)} daily allowance.`,
      action: null,
      page: 'daily',
      metric: inr(today.leftToday),
    });
  }

  // Savings goals.
  for (const goal of finance.goals) {
    if (goal.status === 'behind') {
      const required = goal.monthsToGoal && goal.daysToTarget > 0
        ? money(goal.remaining / Math.max(1, goal.daysToTarget / 30.44))
        : null;
      insights.push({
        id: `goal-behind-${goal.id}`,
        severity: 'warning',
        icon: 'target',
        title: `Savings goal “${goal.name}” is falling behind.`,
        body: goal.targetDate
          ? `You have saved ${inr(goal.savedAmount)} of ${inr(goal.targetAmount)}. At ${inr(goal.monthlyContribution)}/month, you are projected to miss the ${goal.targetDate} target date${required ? ` — about ${inr(required)}/month is needed` : ''}.`
          : `This goal has no monthly contribution yet.`,
        action: `Increase the monthly contribution for “${goal.name}” or move its target date.`,
        page: 'goals',
        metric: `${goal.progress}% funded`,
      });
    } else if (goal.status === 'achieved') {
      insights.push({
        id: `goal-achieved-${goal.id}`,
        severity: 'success',
        icon: 'trophy',
        title: `Savings goal “${goal.name}” is fully funded.`,
        body: `You reached ${inr(goal.targetAmount)}. Consider setting a new goal for the next milestone.`,
        action: null,
        page: 'goals',
        metric: '100% funded',
      });
    }
  }

  // Upcoming bills.
  const dueSoon = finance.upcomingBills.filter(bill => bill.daysUntilDue <= 3);
  if (dueSoon.length) {
    const next = dueSoon[0];
    const overdue = dueSoon.filter(bill => bill.isOverdue);
    insights.push({
      id: 'upcoming-bills',
      severity: overdue.length ? 'warning' : 'info',
      icon: 'receipt',
      title: overdue.length
        ? `${overdue.length} recurring bill${overdue.length > 1 ? 's are' : ' is'} overdue.`
        : `${dueSoon.length} upcoming bill${dueSoon.length > 1 ? 's' : ''} due soon.`,
      body: `Next up: ${next.name} for ${inr(next.amount)}, due ${next.nextDueDate}.${dueSoon.length > 1 ? ` Total due within 3 days: ${inr(sum(dueSoon, bill => bill.amount))}.` : ''}`,
      action: 'Mark bills as paid after settling them so the reminder advances.',
      page: 'goals',
      metric: inr(sum(dueSoon, bill => bill.amount)),
    });
  }

  const headline = totals.availableBalance >= 0
    ? `You’re ${inr(totals.availableBalance)} cash-flow positive in ${monthName}.`
    : `You’ve spent ${inr(Math.abs(totals.availableBalance))} more than your income in ${monthName}.`;
  const bodyParts = [];
  bodyParts.push(`${inr(totals.totalIncome)} income and ${inr(totals.totalExpenses)} spending recorded.`);
  if (today.dailyAllowance > 0) bodyParts.push(`${inr(today.leftToday >= 0 ? today.leftToday : 0)} left in today’s allowance.`);
  if (target > 0) bodyParts.push(`${pct((expectedSavings / Math.max(1, target)) * 100)} of the ${inr(target)} savings target is projected.`);

  return buildResult(
    insights,
    { headline, body: bodyParts.join(' ') },
    predictions
  );
}

function businessInsights({ finance, budgets = [] }) {
  const insights = [];
  const { metrics, predictions, cashFlow, monthKey, invoiceRows, advanceRows, topOutstandingClients, billRows } = finance;
  const monthName = monthLabel(monthKey, { short: false });
  const hasAnything = metrics.revenue > 0 || metrics.operatingExpenses > 0 || invoiceRows.length > 0
    || billRows.length > 0 || budgets.length > 0;

  if (!hasAnything) {
    return buildResult(
      [{
        id: 'welcome-business',
        severity: 'info',
        icon: 'sparkles',
        title: 'Your business workspace is ready',
        body: 'Add a client, raise your first invoice, record operating expenses, or connect your Gmail in Gmail Sync to see receivables and cash-flow intelligence in action.',
        action: 'Start with Client Management and raise an invoice, or record a transaction from Revenue & Expenses.',
        page: 'clients',
      }],
      {
        headline: 'No business activity yet — your books are clean.',
        body: 'FinSight only analyses your business records once you add them. Personal records never leak into this workspace.',
      },
      predictions
    );
  }

  if (metrics.revenueGrowth !== null) {
    if (metrics.revenueGrowth > 0) {
      insights.push({
        id: 'revenue-growth',
        severity: 'success',
        icon: 'trending-up',
        title: `Your monthly revenue increased by ${pct(metrics.revenueGrowth)} compared to last month.`,
        body: `${inr(metrics.revenue)} revenue this month versus ${inr(metrics.revenue / (1 + metrics.revenueGrowth / 100))} last month.`,
        action: null,
        page: 'cashflow',
        metric: `+${pct(metrics.revenueGrowth)}`,
      });
    } else if (metrics.revenueGrowth < 0) {
      insights.push({
        id: 'revenue-growth',
        severity: 'warning',
        icon: 'trending-down',
        title: `Your monthly revenue decreased by ${pct(metrics.revenueGrowth)} compared to last month.`,
        body: `${inr(metrics.revenue)} revenue this month, down from ${Math.round(metrics.revenue / (1 + metrics.revenueGrowth / 100)).toLocaleString('en-IN')} last month. Follow up on open invoices and overdue collections.`,
        action: 'Prioritise overdue invoices and follow up on your largest outstanding clients.',
        page: 'invoices',
        metric: `−${pct(metrics.revenueGrowth)}`,
      });
    }
  } else if (metrics.revenue > 0) {
    insights.push({
      id: 'revenue-baseline',
      severity: 'info',
      icon: 'trending-up',
      title: `You recorded ${inr(metrics.revenue)} in revenue this month.`,
      body: 'This is your first month of revenue data, so month-over-month growth will unlock next month.',
      action: null,
      page: 'cashflow',
      metric: inr(metrics.revenue),
    });
  }

  if (metrics.totalReceivables > 0) {
    const overdueNote = metrics.overdueReceivables > 0
      ? ` Of this, ${inr(metrics.overdueReceivables)} across ${metrics.overdueInvoiceCount} invoice(s) is overdue.`
      : '';
    insights.push({
      id: 'receivables',
      severity: metrics.overdueReceivables > 0 ? 'warning' : 'info',
      icon: 'hand-coins',
      title: `You have ${inr(metrics.totalReceivables)} in pending client payments.`,
      body: `${metrics.totalReceivables > 0 ? `${invoiceRows.filter(invoice => invoice.remainingAmount > 0).length} open invoice(s)` : ''}.${overdueNote}`,
      action: metrics.overdueReceivables > 0
        ? 'Send payment reminders for overdue invoices and match incoming payments from Gmail before marking anything paid.'
        : 'Keep invoice due dates visible in Receivables so nothing slips past due.',
      page: 'invoices',
      metric: inr(metrics.totalReceivables),
    });
  }

  if (metrics.dueSoonInvoiceCount > 0) {
    const due = invoiceRows.filter(invoice => invoice.isDueSoon || invoice.isDueToday);
    const dueTotal = sum(due, invoice => invoice.remainingAmount);
    insights.push({
      id: 'invoices-due-soon',
      severity: 'warning',
      icon: 'calendar-clock',
      title: `${metrics.dueSoonInvoiceCount} invoice${metrics.dueSoonInvoiceCount > 1 ? 's are' : ' is'} approaching due date${metrics.dueSoonInvoiceCount > 1 ? 's' : ''}.`,
      body: `${due.map(invoice => invoice.invoiceNumber).join(', ')} — ${inr(dueTotal)} outstanding. Next due: ${due[0].dueDate}.`,
      action: 'Send a polite payment reminder before the due date and confirm bank clearance.',
      page: 'invoices',
      metric: inr(dueTotal),
    });
  }

  if (metrics.expenseGrowth !== null && metrics.expenseGrowth > 10) {
    insights.push({
      id: 'expense-growth',
      severity: metrics.expenseGrowth > 30 ? 'warning' : 'info',
      icon: 'trending-up',
      title: `Your operating expenses have increased by ${pct(metrics.expenseGrowth)}.`,
      body: `Operating expenses are ${inr(metrics.operatingExpenses)} this month, up from ${Math.round(metrics.operatingExpenses / (1 + metrics.expenseGrowth / 100)).toLocaleString('en-IN')} last month.`,
      action: 'Review the fastest-growing expense category and set a budget cap in Budget Planner.',
      page: 'budgets',
      metric: `+${pct(metrics.expenseGrowth)}`,
    });
  }

  if (predictions.cashFlowRisk) {
    insights.push({
      id: 'cash-flow-risk',
      severity: 'critical',
      icon: 'alert-octagon',
      title: 'Your current cash flow may become insufficient for upcoming payments.',
      body: `Over the next 30 days, expected collections of ${inr(predictions.expectedInflows30)} plus this month’s net cash of ${inr(cashFlow.startingNet)} fall short of ${inr(predictions.expectedOutflows30)} in obligations by ${inr(Math.abs(predictions.projectedNet30))}.`,
      action: 'Collect overdue receivables first, then reschedule or part-pay the lowest-priority vendor bills.',
      page: 'cashflow',
      metric: `−${inr(Math.abs(predictions.projectedNet30))}`,
    });
  } else if (predictions.expectedOutflows30 > 0) {
    insights.push({
      id: 'cash-flow-cover',
      severity: 'info',
      icon: 'landmark',
      title: `Your 30-day projected net cash is ${inr(predictions.projectedNet30)}.`,
      body: `Expected collections of ${inr(predictions.expectedInflows30)} cover ${inr(predictions.expectedOutflows30)} of upcoming obligations with this month’s net cash included.`,
      action: null,
      page: 'cashflow',
      metric: inr(predictions.projectedNet30),
    });
  }

  if (metrics.profit < 0) {
    insights.push({
      id: 'loss',
      severity: 'critical',
      icon: 'trending-down',
      title: `Your business is operating at a loss of ${inr(Math.abs(metrics.profit))} this month.`,
      body: `${inr(metrics.operatingExpenses)} operating expenses against ${inr(metrics.revenue)} revenue.`,
      action: 'Compare fixed vs variable costs and focus on collecting billed revenue or trimming non-essential spend.',
      page: 'cashflow',
      metric: `−${inr(Math.abs(metrics.profit))}`,
    });
  } else if (metrics.revenue > 0) {
    insights.push({
      id: 'profit',
      severity: 'success',
      icon: 'badge-check',
      title: `You’re profitable by ${inr(metrics.profit)} this month.`,
      body: `Revenue is ${inr(metrics.revenue)} with a ${metrics.margin}% net margin after ${inr(metrics.operatingExpenses)} in operating expenses.`,
      action: null,
      page: 'cashflow',
      metric: `${metrics.margin}% margin`,
    });
  }

  if (metrics.overdueReceivables > 0 && topOutstandingClients.length) {
    const top = topOutstandingClients.find(client => client.overdue > 0);
    if (top) {
      insights.push({
        id: 'overdue-client',
        severity: 'warning',
        icon: 'user-round-clock',
        title: `${top.name} has ${inr(top.overdue)} overdue.`,
        body: `${inr(top.outstanding)} remains outstanding across ${top.invoiceCount} invoice(s). Collection follow-up is the fastest lever for cash flow.`,
        action: top.email
          ? `Send a payment reminder to ${top.email} with the invoice number and payment details.`
          : `Call ${top.name} and send a written payment reminder with the overdue invoice number.`,
        page: 'invoices',
        metric: inr(top.overdue),
      });
    }
  }

  const openAdvances = advanceRows.filter(advance => advance.remainingAmount > 0);
  if (openAdvances.length) {
    const received = sum(openAdvances.filter(advance => advance.direction === 'received'), advance => advance.remainingAmount);
    const paid = sum(openAdvances.filter(advance => advance.direction === 'paid'), advance => advance.remainingAmount);
    insights.push({
      id: 'open-advances',
      severity: 'info',
      icon: 'wallet-cards',
      title: 'You have unapplied advance payments.',
      body: `${received > 0 ? `${inr(received)} received from clients` : ''}${received > 0 && paid > 0 ? ' and ' : ''}${paid > 0 ? `${inr(paid)} paid to vendors` : ''} is waiting to be adjusted against invoices or bills.`,
      action: 'Apply open advances so receivable and payable balances reflect reality.',
      page: 'advances',
    });
  }

  for (const budget of finance.expenseBudgets) {
    if (!budget.id || !['warning', 'exceeded', 'limit_reached'].includes(budget.status)) continue;
    insights.push({
      id: `budget-${budget.category}`,
      severity: budget.status === 'exceeded' ? 'critical' : 'warning',
      icon: 'gauge',
      title: budget.status === 'warning'
        ? `Your ${budget.category} budget is almost exhausted.`
        : `Your ${budget.category} budget is ${budget.status === 'exceeded' ? 'over' : 'fully used'}.`,
      body: `${inr(budget.spent)} spent of ${inr(budget.monthlyLimit)} (${budget.percent}% consumed) in ${monthName}.`,
      action: `Cap further ${budget.category} spend or reallocate from a lower-priority budget.`,
      page: 'budgets',
      metric: `${budget.percent}% used`,
    });
  }

  if (predictions.nextMonthRevenue > 0 || predictions.nextMonthExpenses > 0) {
    insights.push({
      id: 'business-forecast',
      severity: predictions.nextMonthProfit >= 0 ? 'info' : 'warning',
      icon: 'line-chart',
      title: `Next month is projected at ${inr(predictions.nextMonthRevenue)} revenue and ${inr(predictions.nextMonthExpenses)} expenses.`,
      body: `Projected operating profit is ${inr(predictions.nextMonthProfit)}, based on this month’s run-rate blended with recent months.`,
      action: predictions.nextMonthProfit < 0
        ? 'Plan cost reductions or additional sales now to avoid a projected loss next month.'
        : null,
      page: 'cashflow',
      metric: inr(predictions.nextMonthProfit),
    });
  }

  const headline = metrics.profit >= 0
    ? `Revenue is ${inr(metrics.revenue)} with a ${inr(metrics.profit)} profit in ${monthName}.`
    : `Expenses exceed revenue by ${inr(Math.abs(metrics.profit))} in ${monthName}.`;
  const parts = [`${inr(metrics.totalReceivables)} receivable and ${inr(metrics.totalPayables)} payable.`];
  if (metrics.overdueReceivables > 0) parts.push(`${inr(metrics.overdueReceivables)} of receivables is overdue.`);
  if (predictions.expectedOutflows30 > 0) parts.push(`Projected 30-day net cash: ${inr(predictions.projectedNet30)}.`);

  return buildResult(insights, { headline, body: parts.join(' ') }, predictions);
}

export function generateInsights({ mode, finance, transactions = [], budgets = [], goals = [], bills = [] }) {
  if (mode === 'business') {
    return businessInsights({ finance, budgets });
  }
  return personalInsights({ finance, transactions, goals: goals.length ? goals : finance.goals || [], bills });
}

export { inr };
