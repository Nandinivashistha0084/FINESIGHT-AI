import { useState } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  CalendarClock,
  PiggyBank,
  Plus,
  ReceiptText,
  Sparkles,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { useApp } from '../lib/store.js';
import { post } from '../lib/api.js';
import { useAction } from '../lib/useConfirm.js';
import { useInsights } from '../lib/useInsights.js';
import {
  BUDGET_STATUS,
  GOAL_STATUS,
  categoryColor,
  modeLabel,
} from '../lib/constants.js';
import {
  clampPercent,
  firstName,
  formatDate,
  greeting,
  inr,
  pct,
  softTone,
} from '../lib/format.js';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  PageHeader,
  ProgressBar,
  StatCard,
} from '../components/ui.jsx';
import { CategoryDonut, TrendChart, TrendLegend } from '../components/charts.jsx';
import { IncomeModal, TransactionModal } from '../components/modals.jsx';

const TREND_SERIES = [
  { key: 'income', name: 'Income', color: 'var(--chart-1)', kind: 'bar' },
  { key: 'expenses', name: 'Expenses', color: 'var(--chart-2)', kind: 'bar' },
  { key: 'savings', name: 'Savings', color: 'var(--chart-4)', kind: 'line' },
];

export default function PersonalOverview() {
  const { user, workspace, navigate } = useApp();
  const [modal, setModal] = useState(null);
  const { run, busyKey } = useAction();

  const personal = workspace.personal;
  const finance = personal.finance;
  const demoEnabled = workspace.meta?.demoMailboxEnabled !== false;
  const {
    totals,
    today,
    budgetRows,
    categoryBreakdown,
    monthlySeries,
    goals,
    upcomingBills,
    monthName,
  } = finance;

  const incomeSources = personal.incomeSources || [];
  const transactions = personal.transactions || [];
  const budgets = personal.budgets || [];
  const bills = personal.bills || [];

  const insights = useInsights('personal', workspace.meta?.generatedAt);
  const analysis = insights.analysis;

  const isEmpty =
    incomeSources.length === 0 &&
    transactions.length === 0 &&
    budgets.length === 0 &&
    goals.length === 0 &&
    bills.length === 0;

  const over = today.isOverDailyLimit;
  const usedTodayPercent = today.dailyAllowance > 0
    ? (today.flexibleToday / today.dailyAllowance) * 100
    : today.flexibleToday > 0 ? 100 : 0;

  const recentTransactions = [...transactions]
    .sort((a, b) => String(b.date).localeCompare(String(a.date)) || String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
    .slice(0, 6);

  const payBill = bill => run(
    `pay-${bill.id}`,
    () => post(`/api/bills/${bill.id}/pay`),
    {
      success: result => (
        result?.nextDueDate
          ? `${bill.name} marked paid. Next due ${formatDate(result.nextDueDate)}.`
          : `${bill.name} marked paid and removed from recurring bills.`
      ),
    }
  );

  return (
    <div className="page">
      <PageHeader
        eyebrow={`${modeLabel('personal')} Mode · ${monthName}`}
        title={`${greeting()}, ${firstName(user?.name)}`}
        subtitle="A clear view of what came in, what went out, and what is safe to spend today."
        actions={
          <>
            <Button variant="secondary" icon={ArrowUpRight} onClick={() => setModal({ type: 'income' })}>
              Add income source
            </Button>
            <Button icon={Plus} onClick={() => setModal({ type: 'tx', initial: { type: 'expense' } })}>
              Add transaction
            </Button>
          </>
        }
      />

      {isEmpty ? (
        <section className="onboard" aria-label="Getting started">
          <div className="eyebrow">Getting started</div>
          <h2 className="onboard-title">Let&apos;s shape your personal money flow</h2>
          <p className="onboard-text">
            Your workspace is intentionally blank. Add your income, set a few category budgets, then log
            spending as it happens to see your daily allowance come to life.
          </p>
          <div className="onboard-grid">
            <div className="onboard-step">
              <span className="onboard-num">1</span>
              <h4>Add your income</h4>
              <p>Salary, freelance work or rent. Planned income sets your monthly spending budget.</p>
              <button type="button" className="btn btn-glass btn-sm" onClick={() => setModal({ type: 'income' })}>
                Add income source
              </button>
            </div>
            <div className="onboard-step">
              <span className="onboard-num">2</span>
              <h4>Plan budgets &amp; fixed bills</h4>
              <p>Mark rent or utilities as fixed so they are protected from your flexible daily allowance.</p>
              <button type="button" className="btn btn-glass btn-sm" onClick={() => navigate('/personal/budgets')}>
                Open budget planner
              </button>
            </div>
            <div className="onboard-step">
              <span className="onboard-num">3</span>
              <h4>Log spending or sync Gmail</h4>
              <p>Add expenses as they happen, or connect Gmail to import payment alerts automatically.</p>
              <button type="button" className="btn btn-glass btn-sm" onClick={() => navigate('/personal/gmail')}>
                Open Gmail sync
              </button>
            </div>
          </div>
          <div className="onboard-actions">
            <Button icon={Plus} onClick={() => setModal({ type: 'tx', initial: { type: 'expense' } })}>
              Add first expense
            </Button>
            <Button variant="glass" icon={ArrowRight} onClick={() => navigate('/personal/gmail')}>
              {demoEnabled ? 'Try the sample mailbox' : 'Connect Gmail'}
            </Button>
          </div>
        </section>
      ) : null}

      <div className="stat-grid">
        <StatCard
          label="Income this month"
          value={inr(totals.totalIncome)}
          icon={TrendingUp}
          tone="tone-green"
          meta={`${inr(totals.plannedIncome)} planned · ${inr(totals.otherIncome)} extra recorded`}
        />
        <StatCard
          label="Expenses this month"
          value={inr(totals.totalExpenses)}
          icon={ReceiptText}
          tone="tone-amber"
          meta={`${inr(totals.fixedSpent)} fixed · ${inr(totals.flexibleSpent)} flexible`}
        />
        <StatCard
          label="Available balance"
          value={inr(totals.availableBalance)}
          icon={Wallet}
          tone="tone-primary"
          meta={`${inr(totals.savingsAllocation)} ring-fenced for goals`}
        />
        <StatCard
          label="Daily allowance"
          value={inr(today.dailyAllowance)}
          icon={CalendarClock}
          tone="tone-violet"
          meta={
            today.daysRemaining > 0
              ? `${inr(Math.max(0, today.leftToday))} left today · ${today.daysRemaining} day${today.daysRemaining === 1 ? '' : 's'} to go`
              : 'This month is complete'
          }
        />
      </div>

      <section className={`allowance-hero${over ? ' over' : ''}`} aria-label="Today's allowance">
        <div className="allowance-top">
          <div>
            <div className="allowance-label">
              <CalendarClock size={14} /> Today&apos;s safe-to-spend
            </div>
            <div className="allowance-value">{inr(today.dailyAllowance)}</div>
            <p className="allowance-sub">
              {over
                ? `You have spent ${inr(today.flexibleToday - today.dailyAllowance)} more than today's flexible allowance. Ease off flexible spending for the rest of the month to recover.`
                : today.dailyAllowance > 0
                  ? `Spend up to ${inr(today.dailyAllowance)} a day on flexible categories for the remaining ${today.daysRemaining} day${today.daysRemaining === 1 ? '' : 's'} of ${monthName}.`
                  : 'No flexible allowance yet. Add an income source, or lower fixed costs and goal contributions.'}
            </p>
          </div>
          <div className="row-tight">
            <Badge tone={over ? 'danger' : 'success'} dot>
              {over ? 'Over today' : today.isDailyLimitReached ? 'Limit reached' : 'On track'}
            </Badge>
            <Badge tone="neutral">Day {today.dayOfMonth} of {today.daysInMonth}</Badge>
          </div>
        </div>
        <ProgressBar
          value={clampPercent(usedTodayPercent)}
          ariaLabel="Share of today's allowance used"
        />
        <div className="allowance-meta">
          <span>Spent today: {inr(today.flexibleToday)} flexible{today.fixedToday > 0 ? ` · ${inr(today.fixedToday)} fixed` : ''}</span>
          <span>
            {today.leftToday >= 0
              ? `${inr(today.leftToday)} left today`
              : `Over by ${inr(Math.abs(today.leftToday))} today`}
          </span>
        </div>
        <div>
          <button
            type="button"
            className="btn btn-glass btn-sm"
            onClick={() => navigate('/personal/daily')}
          >
            Open daily tracker <ArrowRight size={14} />
          </button>
        </div>
      </section>

      <div className="grid-main-side">
        <Card className="card-pad">
          <div className="card-head">
            <div>
              <div className="card-title">Income vs expenses</div>
              <div className="card-sub">Last 6 months, including planned income for the current month</div>
            </div>
            <button type="button" className="card-link" onClick={() => navigate('/personal/reports')}>
              Reports <ArrowRight size={13} />
            </button>
          </div>
          <TrendChart data={monthlySeries} series={TREND_SERIES} />
          <TrendLegend series={TREND_SERIES} />
        </Card>

        <Card className="card-pad">
          <div className="card-head">
            <div>
              <div className="card-title">Where money went</div>
              <div className="card-sub">Expense categories this month</div>
            </div>
            <button type="button" className="card-link" onClick={() => navigate('/personal/expenses')}>
              All spending <ArrowRight size={13} />
            </button>
          </div>
          <CategoryDonut data={categoryBreakdown} />
        </Card>
      </div>

      <div className="grid-main-side">
        <Card className="card-pad">
          <div className="card-head">
            <div>
              <div className="card-title">Budget snapshot</div>
              <div className="card-sub">Monthly limits and live pacing</div>
            </div>
            <button type="button" className="card-link" onClick={() => navigate('/personal/budgets')}>
              Manage budgets <ArrowRight size={13} />
            </button>
          </div>
          {budgetRows.length === 0 ? (
            <EmptyState
              size="sm"
              icon={PiggyBank}
              title="No budgets yet"
              text="Set a monthly limit for a category and FinSight will track your pace and alert you at 80%."
              action={
                <Button size="sm" variant="soft" onClick={() => navigate('/personal/budgets')}>
                  Set budgets
                </Button>
              }
            />
          ) : (
            <div className="stack-sm">
              {budgetRows.slice(0, 5).map(row => {
                const status = BUDGET_STATUS[row.status] || BUDGET_STATUS.on_track;
                return (
                  <div key={row.id || `unbudgeted-${row.category}`}>
                    <div className="row-between" style={{ marginBottom: 5 }}>
                      <span className="row-tight" style={{ minWidth: 0 }}>
                        <span className="legend-dot" style={{ background: row.color || categoryColor(row.category) }} />
                        <span className="strong" style={{ fontSize: 13.3 }}>{row.category}</span>
                        {row.isFixed ? <Badge tone="info">Fixed</Badge> : null}
                      </span>
                      <span className="num" style={{ fontSize: 12.6 }}>
                        {inr(row.spent)}
                        <span className="muted">
                          {' '}/ {row.monthlyLimit > 0 ? inr(row.monthlyLimit) : 'no limit'}
                        </span>
                      </span>
                    </div>
                    <ProgressBar
                      value={clampPercent(row.monthlyLimit > 0 ? row.percent : row.spent > 0 ? 100 : 0)}
                      bar={status.bar}
                      size="sm"
                      ariaLabel={`${row.category} budget used`}
                    />
                    <div className="row-between" style={{ marginTop: 4 }}>
                      <span className="hint">{row.monthlyLimit > 0 ? `${pct(row.percent)} used` : 'No budget set'}</span>
                      <Badge tone={status.tone}>{status.label}</Badge>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Card>

        <Card className="card-pad">
          <div className="card-head">
            <div>
              <div className="card-title">Savings goals</div>
              <div className="card-sub">{goals.length} goal{goals.length === 1 ? '' : 's'} in progress</div>
            </div>
            <button type="button" className="card-link" onClick={() => navigate('/personal/goals')}>
              Open goals <ArrowRight size={13} />
            </button>
          </div>
          {goals.length === 0 ? (
            <EmptyState
              size="sm"
              icon={PiggyBank}
              title="No savings goals yet"
              text="Create a goal to set aside a monthly contribution before you spend."
              action={
                <Button size="sm" variant="soft" onClick={() => navigate('/personal/goals')}>
                  Create a goal
                </Button>
              }
            />
          ) : (
            <div className="stack-sm">
              {goals.slice(0, 3).map(goal => {
                const status = GOAL_STATUS[goal.status] || GOAL_STATUS.active;
                return (
                  <div key={goal.id}>
                    <div className="row-between" style={{ marginBottom: 5 }}>
                      <span className="row-tight" style={{ minWidth: 0 }}>
                        <span className="legend-dot" style={{ background: goal.color }} />
                        <span className="strong" style={{ fontSize: 13.3 }}>{goal.name}</span>
                      </span>
                      <Badge tone={status.tone}>{status.label}</Badge>
                    </div>
                    <ProgressBar value={goal.progress} color={goal.color} size="sm" ariaLabel={`${goal.name} progress`} />
                    <div className="row-between" style={{ marginTop: 4 }}>
                      <span className="hint">{inr(goal.savedAmount)} of {inr(goal.targetAmount)}</span>
                      <span className="hint num">{pct(goal.progress)}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      </div>

      <div className="grid-main-side">
        <Card className="card-pad">
          <div className="card-head">
            <div>
              <div className="card-title">Upcoming bills</div>
              <div className="card-sub">Recurring payments sorted by due date</div>
            </div>
            <button type="button" className="card-link" onClick={() => navigate('/personal/goals')}>
              Manage bills <ArrowRight size={13} />
            </button>
          </div>
          {upcomingBills.length === 0 ? (
            <EmptyState
              size="sm"
              icon={CalendarClock}
              title="No recurring bills"
              text="Add rent, subscriptions or EMIs to get reminders before they are due."
              action={
                <Button size="sm" variant="soft" onClick={() => navigate('/personal/goals')}>
                  Add a bill
                </Button>
              }
            />
          ) : (
            <div>
              {upcomingBills.slice(0, 4).map(bill => {
                const overdue = bill.isOverdue;
                const dueToday = bill.daysUntilDue === 0;
                return (
                  <div className="list-row" key={bill.id}>
                    <div className="list-main">
                      <div className="list-title">{bill.name}</div>
                      <div className="list-sub">
                        <span>{bill.category}</span>
                        <span>·</span>
                        <span>Due {formatDate(bill.nextDueDate)}</span>
                        <Badge tone={overdue ? 'danger' : dueToday ? 'warning' : 'neutral'}>
                          {overdue
                            ? `Overdue ${Math.abs(bill.daysUntilDue)}d`
                            : dueToday ? 'Due today' : `In ${bill.daysUntilDue}d`}
                        </Badge>
                      </div>
                    </div>
                    <div className="row-tight">
                      <span className="list-amount">{inr(bill.amount)}</span>
                      <Button
                        size="sm"
                        variant="soft"
                        loading={busyKey === `pay-${bill.id}`}
                        onClick={() => payBill(bill)}
                      >
                        Mark paid
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Card>

        <Card className="card-pad">
          <div className="card-head">
            <div>
              <div className="card-title">Recent transactions</div>
              <div className="card-sub">Latest entries in your personal ledger</div>
            </div>
            <button type="button" className="card-link" onClick={() => navigate('/personal/expenses')}>
              View all <ArrowRight size={13} />
            </button>
          </div>
          {recentTransactions.length === 0 ? (
            <EmptyState
              size="sm"
              icon={ReceiptText}
              title="Nothing recorded yet"
              text="Log your first expense or income entry, or connect Gmail to import payment alerts."
              action={
                <Button size="sm" variant="soft" onClick={() => setModal({ type: 'tx', initial: { type: 'expense' } })}>
                  Add transaction
                </Button>
              }
            />
          ) : (
            <div>
              {recentTransactions.map(tx => (
                <div className="list-row" key={tx.id}>
                  <span className="avatar-dot" style={softTone(categoryColor(tx.category))}>
                    {tx.category.slice(0, 1)}
                  </span>
                  <div className="list-main">
                    <div className="list-title">{tx.description}</div>
                    <div className="list-sub">
                      <span>{tx.category}</span>
                      <span>·</span>
                      <span>{formatDate(tx.date)}</span>
                      <span>·</span>
                      <span>{tx.paymentMethod}</span>
                    </div>
                  </div>
                  <span className={`list-amount ${tx.type === 'income' ? 'positive' : ''}`}>
                    {tx.type === 'income' ? '+' : '−'}{inr(tx.amount)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      <Card className="card-pad">
        <div className="card-head">
          <div>
            <div className="card-title"><Sparkles size={16} /> AI snapshot</div>
            <div className="card-sub">
              {analysis?.provider === 'gemini' ? 'AI-assisted analysis' : 'Built-in analysis'} · personalised to your data
            </div>
          </div>
          <Badge tone={analysis?.provider === 'gemini' ? 'violet' : 'primary'}>
            {analysis?.provider === 'gemini' ? 'AI' : 'Built-in'}
          </Badge>
        </div>
        {insights.loading && !analysis ? (
          <div className="stack-sm">
            <div className="skeleton skeleton-line w-40" style={{ height: 16 }} />
            <div className="skeleton skeleton-line w-80" />
            <div className="skeleton skeleton-line w-60" />
          </div>
        ) : insights.error && !analysis ? (
          <p className="hint">{insights.error} Your dashboard figures are still up to date.</p>
        ) : analysis ? (
          <div className="stack-sm">
            <div className="strong" style={{ fontSize: 15, letterSpacing: '-0.01em' }}>{analysis.summary?.headline}</div>
            <p className="soft" style={{ fontSize: 13.4, lineHeight: 1.6 }}>{analysis.summary?.body}</p>
            {analysis.insights?.length ? (
              <div className="row" style={{ gap: 8 }}>
                <Badge tone={analysis.insights[0].severity === 'critical' ? 'danger' : analysis.insights[0].severity === 'warning' ? 'warning' : analysis.insights[0].severity === 'success' ? 'success' : 'info'}>
                  Top signal
                </Badge>
                <span className="soft" style={{ fontSize: 13 }}>{analysis.insights[0].title}</span>
              </div>
            ) : null}
            <div>
              <Button variant="soft" size="sm" iconRight={ArrowRight} onClick={() => navigate('/personal/insights')}>
                Open AI Insights
              </Button>
            </div>
          </div>
        ) : null}
      </Card>

      {modal?.type === 'tx' ? (
        <TransactionModal initial={modal.initial} onClose={() => setModal(null)} />
      ) : null}
      {modal?.type === 'income' ? <IncomeModal onClose={() => setModal(null)} /> : null}
    </div>
  );
}
