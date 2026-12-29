import { useState } from 'react';
import {
  CalendarClock,
  CalendarDays,
  Lock,
  Plus,
  ReceiptText,
  Wallet,
} from 'lucide-react';
import { useApp } from '../lib/store.js';
import { post } from '../lib/api.js';
import { useAction } from '../lib/useConfirm.js';
import { categoriesFor } from '../lib/constants.js';
import { clampPercent, inr, pct } from '../lib/format.js';
import {
  Badge,
  Button,
  Card,
  PageHeader,
  ProgressBar,
  Select,
  MoneyInput,
  cx,
} from '../components/ui.jsx';
import { DailyBars } from '../components/charts.jsx';
import { MiniMetric } from '../components/parts.jsx';

const EXPENSE_CATEGORIES = categoriesFor('personal', 'expense');

const CATEGORY_STATUS = {
  on_track: { label: 'On track', tone: 'success' },
  warning: { label: 'Watch', tone: 'warning' },
  limit_reached: { label: 'Budget used', tone: 'warning' },
  exceeded: { label: 'Budget exceeded', tone: 'danger' },
};

function categoryBadge(row) {
  if (row.isOverDailyLimit) return { label: 'Over today', tone: 'danger' };
  if (row.isDailyLimitReached) return { label: 'Today’s limit used', tone: 'warning' };
  return CATEGORY_STATUS[row.status] || CATEGORY_STATUS.on_track;
}

function barFor(percentUsed) {
  if (percentUsed >= 100) return 'bar-red';
  if (percentUsed >= 80) return 'bar-amber';
  return 'bar-green';
}

export default function DailyTracker() {
  const { workspace, toast } = useApp();
  const { run, busyKey } = useAction();

  const finance = workspace.personal.finance;
  const { today, totals, dailySeries, budgetRows, monthName } = finance;
  const categoryAllowances = finance.categoryAllowances || [];
  const monthlyBudget = finance.monthlyBudget || null;
  const todayDate = workspace.today || today.date || '';

  const fixedBudgets = budgetRows.filter(row => row.id && row.isFixed && row.monthlyLimit > 0);
  const fixedCategories = new Set(fixedBudgets.map(row => row.category));

  const [amount, setAmount] = useState('');
  const [category, setCategory] = useState(EXPENSE_CATEGORIES[0].name);
  const [description, setDescription] = useState('');

  const over = today.isOverDailyLimit;
  const usedPercent = today.dailyAllowance > 0
    ? (today.flexibleToday / today.dailyAllowance) * 100
    : today.flexibleToday > 0 ? 100 : 0;
  const budgetUsedPercent = totals.rawSpendingBudget > 0
    ? (totals.flexibleSpent / totals.rawSpendingBudget) * 100
    : totals.flexibleSpent > 0 ? 100 : 0;

  const selectedAllowance = categoryAllowances.find(row => row.category === category);
  const selectedIsFixed = fixedCategories.has(category);

  const submit = async event => {
    event.preventDefault();
    const value = Math.round(Number(amount) * 100) / 100;
    if (!(value > 0)) {
      toast('Enter an expense amount greater than zero.', 'error');
      return;
    }
    if (!description.trim()) {
      toast('Add a short description so you can recognise this expense.', 'error');
      return;
    }
    const result = await run(
      'quick-add',
      () => post('/api/transactions', {
        mode: 'personal',
        type: 'expense',
        amount: value,
        category,
        description: description.trim(),
        date: todayDate,
        paymentMethod: 'UPI',
      }),
      {
        success: `Expense added: ${inr(value)} under ${category}.`,
      }
    );
    if (result) {
      setAmount('');
      setDescription('');
    }
  };

  const monthlyTotals = monthlyBudget || {
    hasBudgets: false,
    totalLimit: totals.totalBudget,
    totalSpent: totals.totalExpenses,
    remaining: totals.budgetRemaining,
    percent: totals.totalBudget > 0 ? (totals.totalExpenses / totals.totalBudget) * 100 : 0,
    fixedLimit: totals.mandatoryExpenses,
    fixedSpent: totals.fixedSpent,
    fixedRemaining: totals.mandatoryExpenses - totals.fixedSpent,
    flexibleLimit: totals.flexibleLimit ?? 0,
    flexibleBudgetedSpent: totals.flexibleBudgetedSpent ?? 0,
    unbudgetedFlexibleSpent: totals.unbudgetedFlexibleSpent ?? 0,
    todaySpent: today.spentToday,
    todayFixed: today.fixedToday,
    todayFlexible: today.flexibleToday,
  };

  return (
    <div className="page">
      <PageHeader
        eyebrow={`Personal Mode · ${monthName}`}
        title="Daily Spending Tracker"
        subtitle="Your overall safe-to-spend figure plus a daily allowance for every flexible category, with the whole monthly budget tracked alongside."
      />

      <section className={cx('allowance-hero', over && 'over')} aria-label="Today's overall allowance and quick add">
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
            gap: 18,
            alignItems: 'end',
          }}
        >
          <div className="stack-sm" style={{ gap: 12 }}>
            <div className="allowance-label">
              <CalendarClock size={14} /> Safe to spend today · overall flexible allowance
            </div>
            <div className="allowance-value">{inr(today.dailyAllowance)}</div>
            <p className="allowance-sub">
              {over
                ? `You are over today's overall flexible allowance by ${inr(Math.abs(today.leftToday))}. The daily number will tighten for the rest of ${monthName} until spending evens out.`
                : today.dailyAllowance > 0
                  ? `${inr(today.flexibleToday)} of flexible spending logged today. ${inr(Math.max(0, today.leftToday))} is still yours to spend across all flexible categories.`
                  : 'No flexible allowance yet — add an income source or reduce fixed costs and goal contributions.'}
            </p>
            <ProgressBar value={clampPercent(usedPercent)} ariaLabel="Share of today's allowance used" />
            <div className="allowance-meta">
              <span>Day {today.dayOfMonth} of {today.daysInMonth}</span>
              <span>
                {today.leftToday >= 0
                  ? `${inr(today.leftToday)} left today`
                  : `Over by ${inr(Math.abs(today.leftToday))}`}
              </span>
            </div>
          </div>

          <form className="quick-add" onSubmit={submit} aria-label="Quick add expense for today">
            <div className="row-between" style={{ gap: 8 }}>
              <span className="strong" style={{ color: '#ffffff', fontSize: 13.8 }}>Quick add expense</span>
              <span style={{ fontSize: 11.8, color: '#a9cec4' }}>Today · UPI</span>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <div>
                <label className="label" htmlFor="quick-amount">Amount</label>
                <MoneyInput id="quick-amount" value={amount} onChange={setAmount} placeholder="0" />
              </div>
              <div>
                <label className="label" htmlFor="quick-category">Category</label>
                <Select id="quick-category" value={category} onChange={event => setCategory(event.target.value)}>
                  {EXPENSE_CATEGORIES.map(item => (
                    <option key={item.name} value={item.name}>
                      {item.name}{fixedCategories.has(item.name) ? ' (fixed)' : ''}
                    </option>
                  ))}
                </Select>
              </div>
            </div>
            <div className="quick-hint" aria-live="polite">
              {selectedAllowance
                ? `${selectedAllowance.category}: ${inr(selectedAllowance.dailyAllowance)} daily allowance · ${selectedAllowance.leftToday >= 0 ? `${inr(selectedAllowance.leftToday)} left today` : `${inr(Math.abs(selectedAllowance.leftToday))} over today`}`
                : selectedIsFixed
                  ? `${category} is a fixed monthly budget — paid as a whole and not split into a daily allowance.`
                  : `${category} has no monthly budget yet — it still counts towards your overall flexible allowance.`}
            </div>
            <div>
              <label className="label" htmlFor="quick-desc">What was it for?</label>
              <input
                id="quick-desc"
                className="input"
                type="text"
                maxLength={200}
                placeholder="e.g. Lunch at the office canteen"
                value={description}
                onChange={event => setDescription(event.target.value)}
              />
            </div>
            <Button type="submit" icon={Plus} loading={busyKey === 'quick-add'} className="btn-block">
              Add today&apos;s expense
            </Button>
          </form>
        </div>
      </section>

      <div className="mini-grid">
        <MiniMetric
          label="Overall daily allowance"
          value={inr(today.dailyAllowance)}
          icon={CalendarClock}
          hint="Safe to spend per remaining day"
        />
        <MiniMetric
          label="Flexible spent today"
          value={inr(today.flexibleToday)}
          icon={ReceiptText}
          hint={today.fixedToday > 0 ? `Plus ${inr(today.fixedToday)} fixed today` : 'Excludes fixed-category bills'}
          tone={over ? 'negative' : undefined}
        />
        <MiniMetric
          label="Overall left today"
          value={today.leftToday >= 0 ? inr(today.leftToday) : `−${inr(Math.abs(today.leftToday))}`}
          icon={Wallet}
          hint={over ? 'Over today’s allowance' : 'Available for flexible spend'}
          tone={today.leftToday < 0 ? 'negative' : 'positive'}
        />
        <MiniMetric
          label="Days remaining"
          value={String(today.daysRemaining)}
          hint={`Day ${today.dayOfMonth} of ${today.daysInMonth} · allowance spreads across these days`}
        />
      </div>

      <Card className="card-pad">
        <div className="card-head">
          <div>
            <div className="card-title"><CalendarDays size={17} /> Monthly budget overview</div>
            <div className="card-sub">
              The whole monthly budget in one place — today&apos;s spending against the daily figure, and this month&apos;s spending against every category limit.
            </div>
          </div>
          <Badge tone={monthlyTotals.totalLimit > 0 && monthlyTotals.remaining < 0 ? 'danger' : monthlyTotals.percent >= 80 ? 'warning' : 'success'}>
            {monthlyTotals.totalLimit > 0
              ? `${pct(monthlyTotals.percent)} of monthly budget used`
              : 'No category budgets yet'}
          </Badge>
        </div>

        <div className="mb-grid">
          <div className="mb-panel">
            <div className="mb-panel-label">Daily view · today</div>
            <div className="stack-sm" style={{ gap: 10 }}>
              <div className="row-between">
                <span className="soft" style={{ fontSize: 13 }}>Overall flexible allowance</span>
                <span className="num strong">{inr(today.dailyAllowance)}</span>
              </div>
              <ProgressBar
                value={clampPercent(usedPercent)}
                bar={barFor(usedPercent)}
                size="sm"
                ariaLabel="Overall daily allowance used today"
              />
              <div className="row-between">
                <span className="hint">Flexible spent today</span>
                <span className={cx('num', over && 'negative')}>{inr(today.flexibleToday)}</span>
              </div>
              <div className="row-between">
                <span className="hint">Fixed bills paid today</span>
                <span className="num">{inr(today.fixedToday)}</span>
              </div>
              <hr className="divider" />
              <div className="row-between">
                <span className="soft" style={{ fontSize: 13 }}>Total spent today</span>
                <span className="num strong">{inr(today.spentToday)}</span>
              </div>
              <div className="row-between">
                <span className="soft" style={{ fontSize: 13 }}>Left in overall flexible allowance</span>
                <span className={cx('num strong', today.leftToday < 0 ? 'negative' : 'positive')}>
                  {today.leftToday >= 0 ? inr(today.leftToday) : `−${inr(Math.abs(today.leftToday))}`}
                </span>
              </div>
            </div>
          </div>

          <div className="mb-panel">
            <div className="mb-panel-label">Monthly view · {monthName}</div>
            <div className="stack-sm" style={{ gap: 10 }}>
              <div className="row-between">
                <span className="soft" style={{ fontSize: 13 }}>Total monthly budget</span>
                <span className="num strong">{inr(monthlyTotals.totalLimit)}</span>
              </div>
              <ProgressBar
                value={clampPercent(monthlyTotals.percent)}
                bar={barFor(monthlyTotals.percent)}
                ariaLabel="Share of total monthly budget used"
              />
              <div className="row-between">
                <span className="hint">Total spent this month</span>
                <span className="num">{inr(monthlyTotals.totalSpent)}</span>
              </div>
              <hr className="divider" />
              <div className="row-between">
                <span className="soft" style={{ fontSize: 13 }}>Fixed budgets (whole month)</span>
                <span className="num">{inr(monthlyTotals.fixedSpent)} <span className="hint">/ {inr(monthlyTotals.fixedLimit)}</span></span>
              </div>
              <div className="row-between">
                <span className="soft" style={{ fontSize: 13 }}>Flexible budgets spent</span>
                <span className="num">{inr(monthlyTotals.flexibleBudgetedSpent)} <span className="hint">/ {inr(monthlyTotals.flexibleLimit)}</span></span>
              </div>
              {monthlyTotals.unbudgetedFlexibleSpent > 0 ? (
                <div className="row-between">
                  <span className="soft" style={{ fontSize: 13 }}>Unbudgeted flexible spending</span>
                  <span className="num">{inr(monthlyTotals.unbudgetedFlexibleSpent)}</span>
                </div>
              ) : null}
              <hr className="divider" />
              <div className="row-between">
                <span className="soft" style={{ fontSize: 13 }}>Remaining this month</span>
                <span className={cx('num strong', monthlyTotals.remaining < 0 && 'negative')}>
                  {inr(monthlyTotals.remaining)}
                </span>
              </div>
            </div>
          </div>
        </div>
      </Card>

      <Card className="card-pad">
        <div className="card-head">
          <div>
            <div className="card-title"><Wallet size={17} /> Daily allowances by category</div>
            <div className="card-sub">
              Each flexible category budget is split across the remaining days of {monthName}: (monthly limit − spent before today) ÷ {today.daysRemaining} day{today.daysRemaining === 1 ? '' : 's'}.
            </div>
          </div>
          <Badge tone="primary">{categoryAllowances.length} flexible {categoryAllowances.length === 1 ? 'category' : 'categories'}</Badge>
        </div>

        {categoryAllowances.length === 0 ? (
          <div className="cat-allowance-empty">
            <div className="strong" style={{ fontSize: 14 }}>No flexible category budgets yet</div>
            <p className="soft" style={{ fontSize: 13, lineHeight: 1.55, marginTop: 4 }}>
              Set a monthly limit for everyday categories like Food &amp; Dining, Transportation or Shopping in Budget Planner
              (leaving <b>Fixed monthly budget</b> unticked) and each one will get its own daily allowance here.
            </p>
          </div>
        ) : (
          <div className="cat-allowance-grid">
            {categoryAllowances.map(row => {
              const badge = categoryBadge(row);
              const todayUsedPercent = row.dailyAllowance > 0
                ? (row.spentToday / row.dailyAllowance) * 100
                : row.spentToday > 0 ? 100 : 0;
              const color = row.color || 'var(--primary)';
              return (
                <article className="cat-allowance" key={row.id || row.category}>
                  <div className="cat-allowance-head">
                    <div className="row-tight" style={{ minWidth: 0 }}>
                      <span className="cat-allowance-dot" style={{ background: color }} />
                      <span className="cat-allowance-name">{row.category}</span>
                    </div>
                    <Badge tone={badge.tone}>{badge.label}</Badge>
                  </div>

                  <div>
                    <div className="cat-allowance-k">Today&apos;s allowance</div>
                    <div className="cat-allowance-v">{inr(row.dailyAllowance)}</div>
                    <div className={cx('cat-allowance-left', row.leftToday < 0 && 'negative', row.leftToday >= 0 && 'positive')}>
                      {row.leftToday >= 0
                        ? `${inr(row.leftToday)} left today`
                        : `${inr(Math.abs(row.leftToday))} over today`}
                    </div>
                  </div>

                  <div>
                    <div className="row-between" style={{ marginBottom: 5 }}>
                      <span className="hint">Spent today</span>
                      <span className={cx('num', row.isOverDailyLimit && 'negative')} style={{ fontSize: 12.4 }}>
                        {inr(row.spentToday)} <span className="hint">of {inr(row.dailyAllowance)}</span>
                      </span>
                    </div>
                    <ProgressBar
                      value={clampPercent(todayUsedPercent)}
                      bar={barFor(todayUsedPercent)}
                      size="sm"
                      ariaLabel={`${row.category} daily allowance used today`}
                    />
                  </div>

                  <hr className="divider" />

                  <div>
                    <div className="row-between" style={{ marginBottom: 5 }}>
                      <span className="hint">Monthly budget</span>
                      <span className="num" style={{ fontSize: 12.4 }}>
                        {inr(row.spent)} <span className="hint">of {inr(row.monthlyLimit)}</span>
                      </span>
                    </div>
                    <ProgressBar
                      value={clampPercent(row.percent)}
                      bar={barFor(row.percent)}
                      size="sm"
                      ariaLabel={`${row.category} monthly budget used`}
                    />
                    <div className="row-between" style={{ marginTop: 6 }}>
                      <span className="hint">{pct(row.percent)} used</span>
                      <span className={cx('num', row.remaining < 0 && 'negative')} style={{ fontSize: 12.2 }}>
                        {row.remaining >= 0 ? `${inr(row.remaining)} left this month` : `${inr(Math.abs(row.remaining))} over budget`}
                      </span>
                    </div>
                  </div>

                  <div className="cat-allowance-foot">
                    <span>Before today: {inr(row.spentBeforeToday)}</span>
                    <span>{inr(row.remaining >= 0 ? row.remaining : 0)} across {today.daysRemaining} day{today.daysRemaining === 1 ? '' : 's'}</span>
                  </div>
                </article>
              );
            })}
          </div>
        )}

        {fixedBudgets.length > 0 ? (
          <div className="fixed-budget-note">
            <div className="row-tight" style={{ alignItems: 'flex-start' }}>
              <Lock size={15} style={{ marginTop: 2, flexShrink: 0, color: 'var(--violet-text)' }} />
              <div>
                <div className="strong" style={{ fontSize: 13 }}>Fixed budgets stay as whole monthly amounts</div>
                <div className="soft" style={{ fontSize: 12.6, lineHeight: 1.55, marginTop: 2 }}>
                  These are expected once (or on a set date) in {monthName}, so they are reserved from income and never split into a daily allowance. They still count in the monthly budget total above.
                </div>
                <div className="fixed-budget-chips">
                  {fixedBudgets.map(row => (
                    <span className="fixed-budget-chip" key={row.id || row.category}>
                      <span className="cat-allowance-dot" style={{ background: row.color || 'var(--violet)' }} />
                      {row.category}
                      <b>{inr(row.monthlyLimit)}</b>
                      <span className="hint">· {inr(row.spent)} paid</span>
                    </span>
                  ))}
                </div>
              </div>
            </div>
          </div>
        ) : null}
      </Card>

      <div className="grid-main-side">
        <Card className="card-pad">
          <div className="card-head">
            <div>
              <div className="card-title">Daily spending pattern</div>
              <div className="card-sub">Flexible spending stacked with fixed bills for every day of {monthName}</div>
            </div>
          </div>
          <DailyBars data={dailySeries} />
        </Card>

        <div className="stack">
          <Card className="card-pad">
            <div className="card-head">
              <div>
                <div className="card-title">Flexible budget this month</div>
                <div className="card-sub">How today&apos;s overall allowance is funded</div>
              </div>
            </div>
            <div className="stack-sm" style={{ gap: 10 }}>
              <div className="row-between">
                <span className="soft" style={{ fontSize: 13 }}>Monthly spending budget</span>
                <span className="num strong">{inr(totals.rawSpendingBudget)}</span>
              </div>
              <ProgressBar
                value={clampPercent(budgetUsedPercent)}
                bar={budgetUsedPercent >= 100 ? 'bar-red' : budgetUsedPercent >= 80 ? 'bar-amber' : 'bar-green'}
                size="sm"
                ariaLabel="Flexible budget used"
              />
              <div className="row-between">
                <span className="hint">Flexible spent · {pct(totals.rawSpendingBudget > 0 ? (totals.flexibleSpent / totals.rawSpendingBudget) * 100 : 0)} used</span>
                <span className="num" style={{ fontSize: 12.6 }}>{inr(totals.flexibleSpent)}</span>
              </div>
              <hr className="divider" />
              <div className="row-between">
                <span className="soft" style={{ fontSize: 13 }}>Flexible remaining</span>
                <span className={cx('num strong', totals.flexibleRemaining < 0 && 'negative')}>
                  {inr(totals.flexibleRemaining)}
                </span>
              </div>
              <div className="row-between">
                <span className="soft" style={{ fontSize: 13 }}>Fixed bills reserved</span>
                <span className="num">{inr(totals.mandatoryExpenses)}</span>
              </div>
              <div className="row-between">
                <span className="soft" style={{ fontSize: 13 }}>Fixed spent so far</span>
                <span className="num">{inr(totals.fixedSpent)}</span>
              </div>
              <div className="row-between">
                <span className="soft" style={{ fontSize: 13 }}>Savings allocation</span>
                <span className="num">{inr(totals.savingsAllocation)}</span>
              </div>
              <div className="row-between">
                <span className="soft" style={{ fontSize: 13 }}>Income this month</span>
                <span className="num">{inr(totals.totalIncome)}</span>
              </div>
            </div>
          </Card>

          <Card className="card-pad">
            <div className="card-head">
              <div>
                <div className="card-title">How the allowances update</div>
              </div>
            </div>
            <div className="stack-sm" style={{ gap: 9 }}>
              <div className="row-tight" style={{ alignItems: 'flex-start' }}>
                <span className="legend-dot" style={{ background: 'var(--primary)', marginTop: 5 }} />
                <span className="soft" style={{ fontSize: 12.9, lineHeight: 1.55 }}>
                  Each flexible category gets its own daily allowance: what is left of its monthly budget before today, divided by the remaining days.
                </span>
              </div>
              <div className="row-tight" style={{ alignItems: 'flex-start' }}>
                <span className="legend-dot" style={{ background: 'var(--info)', marginTop: 5 }} />
                <span className="soft" style={{ fontSize: 12.9, lineHeight: 1.55 }}>
                  Your overall flexible allowance works the same way from income minus fixed budgets and goal contributions. Spending anywhere in a flexible category reduces it.
                </span>
              </div>
              <div className="row-tight" style={{ alignItems: 'flex-start' }}>
                <span className="legend-dot" style={{ background: 'var(--warning)', marginTop: 5 }} />
                <span className="soft" style={{ fontSize: 12.9, lineHeight: 1.55 }}>
                  Going over a category&apos;s allowance today does not take money from other categories automatically — it lowers that category&apos;s allowance for the rest of the month.
                </span>
              </div>
              <div className="row-tight" style={{ alignItems: 'flex-start' }}>
                <span className="legend-dot" style={{ background: 'var(--violet)', marginTop: 5 }} />
                <span className="soft" style={{ fontSize: 12.9, lineHeight: 1.55 }}>
                  Fixed budgets such as rent are reserved as whole monthly amounts. They are tracked in the monthly budget overview but never split into daily allowances.
                </span>
              </div>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
