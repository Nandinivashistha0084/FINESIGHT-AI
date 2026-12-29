import { useState } from 'react';
import {
  CalendarClock,
  Pencil,
  PiggyBank,
  Plus,
  Receipt,
  Target,
  Trash2,
  Trophy,
} from 'lucide-react';
import { useApp } from '../lib/store.js';
import { del, post } from '../lib/api.js';
import { useAction, useConfirm } from '../lib/useConfirm.js';
import { FREQUENCIES, GOAL_STATUS, categoryColor } from '../lib/constants.js';
import { formatDate, inr, pct, softTone } from '../lib/format.js';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  IconButton,
  PageHeader,
  ProgressBar,
  StatCard,
} from '../components/ui.jsx';
import { ConfirmHost } from '../components/parts.jsx';
import { BillModal, FundsModal, GoalModal } from '../components/modals.jsx';

const frequencyLabel = value => FREQUENCIES.find(item => item.value === value)?.label || value;

export default function GoalsBillsPage() {
  const { workspace } = useApp();
  const [modal, setModal] = useState(null);
  const dialog = useConfirm();
  const { run, busyKey } = useAction();

  const personal = workspace.personal;
  const finance = personal.finance;
  const { totals, goals, upcomingBills, monthName } = finance;

  const achievedCount = goals.filter(goal => goal.status === 'achieved').length;
  const activeCount = goals.length - achievedCount;

  const removeGoal = goal => dialog.ask({
    title: `Delete "${goal.name}"?`,
    message: `This removes the goal and its ${inr(goal.savedAmount)} saved record from FinSight. ${goal.monthlyContribution > 0 ? `Your monthly savings allocation drops by ${inr(goal.monthlyContribution)}, freeing up flexible spending.` : ''} Bank balances are not affected.`,
    confirmLabel: 'Delete goal',
    run: () => del(`/api/goals/${goal.id}`),
    success: 'Savings goal deleted.',
  });

  const removeBill = bill => dialog.ask({
    title: `Delete "${bill.name}"?`,
    message: `FinSight will stop tracking this recurring bill and stop sending due reminders. Transactions already recorded stay in your ledger.`,
    confirmLabel: 'Delete bill',
    run: () => del(`/api/bills/${bill.id}`),
    success: 'Recurring bill deleted.',
  });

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
        eyebrow={`Personal Mode · ${monthName}`}
        title="Savings Goals & Bills"
        subtitle="Ring-fence monthly contributions for what you are saving towards, and keep recurring bills visible before they are due."
        actions={
          <>
            <Button variant="secondary" icon={Receipt} onClick={() => setModal({ type: 'bill' })}>
              Add bill
            </Button>
            <Button icon={Plus} onClick={() => setModal({ type: 'goal' })}>
              New goal
            </Button>
          </>
        }
      />

      <div className="stat-grid">
        <StatCard
          label="Total saved"
          value={inr(totals.totalSaved)}
          icon={PiggyBank}
          tone="tone-green"
          meta={`${achievedCount} achieved · ${activeCount} in progress`}
        />
        <StatCard
          label="Total goal target"
          value={inr(totals.totalGoalTarget)}
          icon={Target}
          tone="tone-blue"
          meta={
            totals.totalGoalTarget > 0
              ? `${pct((totals.totalSaved / totals.totalGoalTarget) * 100)} of all targets funded`
              : 'No goals created yet'
          }
        />
        <StatCard
          label="Monthly savings allocation"
          value={inr(totals.savingsAllocation)}
          icon={Trophy}
          tone="tone-violet"
          meta="Ring-fenced before flexible spending"
        />
        <StatCard
          label="Goal progress"
          value={`${achievedCount} of ${goals.length}`}
          icon={CalendarClock}
          tone="tone-primary"
          meta={activeCount > 0 ? 'Active goals accepting contributions' : goals.length > 0 ? 'Every goal fully funded' : 'Create a goal to begin'}
        />
      </div>

      <section aria-label="Savings goals">
        <div className="row-between" style={{ marginBottom: 12 }}>
          <div>
            <h2 className="card-title" style={{ fontSize: 16 }}>Savings goals</h2>
            <div className="card-sub">Monthly contributions are excluded from your safe-to-spend budget</div>
          </div>
          <Button size="sm" variant="soft" icon={Plus} onClick={() => setModal({ type: 'goal' })}>
            New goal
          </Button>
        </div>

        {goals.length === 0 ? (
          <Card className="card-pad">
            <EmptyState
              icon={Target}
              title="No savings goals yet"
              text="Create a goal such as an emergency fund, a laptop upgrade or a trip. Add a monthly contribution and FinSight will ring-fence it from your flexible spending."
              action={
                <Button size="sm" icon={Plus} onClick={() => setModal({ type: 'goal' })}>
                  Create your first goal
                </Button>
              }
            />
          </Card>
        ) : (
          <div className="grid-3">
            {goals.map(goal => {
              const status = GOAL_STATUS[goal.status] || GOAL_STATUS.active;
              const reached = goal.remaining <= 0;
              return (
                <article
                  className="goal-card"
                  key={goal.id}
                  style={{ '--goal-color': goal.color || '#10b981' }}
                >
                  <div className="goal-head">
                    <div style={{ minWidth: 0 }}>
                      <div className="goal-name">{goal.name}</div>
                      <div className="goal-target-meta">
                        {goal.targetDate ? `Target ${formatDate(goal.targetDate)}` : 'Open-ended goal'}
                      </div>
                    </div>
                    <Badge tone={status.tone}>{status.label}</Badge>
                  </div>

                  <div className="goal-figures">
                    <div className="goal-saved">
                      {inr(goal.savedAmount)}<small>of {inr(goal.targetAmount)}</small>
                    </div>
                    <span className="strong num">{pct(goal.progress)}</span>
                  </div>

                  <ProgressBar value={goal.progress} color={goal.color} ariaLabel={`${goal.name} progress`} />

                  <div className="goal-meta-grid">
                    <div>
                      <div className="k">Remaining</div>
                      <div className="v num">{reached ? 'Goal reached' : inr(goal.remaining)}</div>
                    </div>
                    <div>
                      <div className="k">Monthly contribution</div>
                      <div className="v num">{goal.monthlyContribution > 0 ? inr(goal.monthlyContribution) : 'Manual only'}</div>
                    </div>
                    <div>
                      <div className="k">Estimated finish</div>
                      <div className="v">
                        {reached
                          ? 'Achieved'
                          : goal.estimatedDate
                            ? `${formatDate(goal.estimatedDate)}${goal.monthsToGoal ? ` · ${goal.monthsToGoal} mo` : ''}`
                            : 'Add a monthly contribution'}
                      </div>
                    </div>
                    <div>
                      <div className="k">Target date</div>
                      <div className="v">
                        {goal.targetDate
                          ? goal.daysToTarget !== null && goal.daysToTarget >= 0
                            ? `${formatDate(goal.targetDate)} · ${goal.daysToTarget}d left`
                            : `${formatDate(goal.targetDate)} · passed`
                          : 'Not set'}
                      </div>
                    </div>
                  </div>

                  <div className="goal-foot">
                    <div className="row-tight">
                      <Button
                        size="sm"
                        variant="soft"
                        icon={Plus}
                        disabled={reached}
                        onClick={() => setModal({ type: 'funds', goal })}
                      >
                        {reached ? 'Fully funded' : 'Add funds'}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        icon={Pencil}
                        onClick={() => setModal({ type: 'goal', initial: goal })}
                      >
                        Edit
                      </Button>
                    </div>
                    <IconButton
                      icon={Trash2}
                      label={`Delete goal ${goal.name}`}
                      variant="danger-soft"
                      onClick={() => removeGoal(goal)}
                    />
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      <Card className="card-pad">
        <div className="card-head">
          <div>
            <div className="card-title">Recurring bills</div>
            <div className="card-sub">Subscriptions, rent, EMIs and other repeated payments sorted by next due date</div>
          </div>
          <Button size="sm" variant="soft" icon={Plus} onClick={() => setModal({ type: 'bill' })}>
            Add bill
          </Button>
        </div>

        {upcomingBills.length === 0 ? (
          <EmptyState
            size="sm"
            icon={Receipt}
            title="No recurring bills tracked"
            text="Add a bill with its amount, frequency and next due date. Marking it paid records the expense and rolls the due date forward."
            action={
              <Button size="sm" variant="soft" icon={Plus} onClick={() => setModal({ type: 'bill' })}>
                Add a bill
              </Button>
            }
          />
        ) : (
          <div>
            {upcomingBills.map(bill => {
              const overdue = bill.isOverdue;
              const dueToday = bill.daysUntilDue === 0;
              const soon = !overdue && bill.daysUntilDue > 0 && bill.daysUntilDue <= 7;
              return (
                <div className="list-row" key={bill.id}>
                  <span className="avatar-dot" style={softTone(categoryColor(bill.category))}>
                    <Receipt size={15} />
                  </span>
                  <div className="list-main">
                    <div className="list-title">{bill.name}</div>
                    <div className="list-sub">
                      <span>{bill.category}</span>
                      <span>·</span>
                      <span>{frequencyLabel(bill.frequency)}</span>
                      {bill.autoPay ? (
                        <>
                          <span>·</span>
                          <Badge tone="info">Auto-pay</Badge>
                        </>
                      ) : null}
                      <span>·</span>
                      <span>Due {formatDate(bill.nextDueDate)}</span>
                      <Badge tone={overdue ? 'danger' : dueToday || soon ? 'warning' : 'neutral'}>
                        {overdue
                          ? `Overdue ${Math.abs(bill.daysUntilDue)}d`
                          : dueToday
                            ? 'Due today'
                            : `In ${bill.daysUntilDue}d`}
                      </Badge>
                    </div>
                  </div>
                  <div className="list-side">
                    <div className="list-amount">{inr(bill.amount)}</div>
                  </div>
                  <div className="row-actions">
                    <Button
                      size="sm"
                      variant="soft"
                      loading={busyKey === `pay-${bill.id}`}
                      onClick={() => payBill(bill)}
                    >
                      Mark paid
                    </Button>
                    <IconButton
                      icon={Pencil}
                      label={`Edit ${bill.name}`}
                      onClick={() => setModal({ type: 'bill', initial: bill })}
                    />
                    <IconButton
                      icon={Trash2}
                      label={`Delete ${bill.name}`}
                      variant="danger-soft"
                      onClick={() => removeBill(bill)}
                    />
                  </div>
                </div>
              );
            })}
            <div className="hint" style={{ marginTop: 14, lineHeight: 1.6 }}>
              Marking a bill paid records an expense today under <b>{'category'}</b> and rolls the next due date forward by its frequency.
              One-time bills are removed after payment; bills with auto-pay are logged with the Auto Debit method.
            </div>
          </div>
        )}
      </Card>

      <ConfirmHost dialog={dialog} />

      {modal?.type === 'goal' ? (
        <GoalModal initial={modal.initial} onClose={() => setModal(null)} />
      ) : null}
      {modal?.type === 'funds' ? (
        <FundsModal goal={modal.goal} onClose={() => setModal(null)} />
      ) : null}
      {modal?.type === 'bill' ? (
        <BillModal initial={modal.initial} onClose={() => setModal(null)} />
      ) : null}
    </div>
  );
}
