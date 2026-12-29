import { useState } from 'react';
import { Lock, Pencil, PieChart, Plus, ReceiptText, Trash2, Wallet } from 'lucide-react';
import { useApp } from '../lib/store.js';
import { del } from '../lib/api.js';
import { useConfirm } from '../lib/useConfirm.js';
import { BUDGET_STATUS, categoriesFor, modeLabel } from '../lib/constants.js';
import { clampPercent, inr, pct } from '../lib/format.js';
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
import { BudgetModal } from '../components/modals.jsx';

export default function BudgetsPage() {
  const { mode, workspace } = useApp();
  const [budgetModal, setBudgetModal] = useState(null);
  const dialog = useConfirm();

  const isBusiness = mode === 'business';
  const bucket = isBusiness ? workspace.business : workspace.personal;
  const finance = bucket.finance;
  const monthName = finance.monthName || '';

  const rows = isBusiness ? (finance.expenseBudgets || []) : (finance.budgetRows || []);
  const spentTotal = isBusiness ? finance.metrics.operatingExpenses : finance.totals.totalExpenses;
  const budgetTotal = isBusiness ? finance.metrics.totalBudget : finance.totals.totalBudget;
  const budgetRemaining = isBusiness ? finance.metrics.budgetRemaining : finance.totals.budgetRemaining;
  const fallbackRemaining = isBusiness ? 0 : finance.totals.flexibleRemaining;

  const configuredCount = rows.filter(row => row.id).length;
  const categoryTotal = categoriesFor(mode, 'expense').length;
  const fixedReserved = rows
    .filter(row => row.id && row.isFixed)
    .reduce((total, row) => total + Number(row.monthlyLimit || 0), 0);
  const overCount = rows.filter(row => row.id && ['exceeded', 'limit_reached'].includes(row.status)).length;

  const removeBudget = row => dialog.ask({
    title: `Remove the ${row.category} budget?`,
    message: `This deletes the monthly limit for ${row.category}. ${row.spent > 0 ? `The ${inr(row.spent)} already spent stays in your ledger as unbudgeted spending.` : 'No spending has been recorded in this category this month.'}`,
    confirmLabel: 'Remove budget',
    run: () => del(`/api/budgets/${encodeURIComponent(row.category)}?mode=${mode}`),
    success: `${row.category} budget removed.`,
  });

  return (
    <div className="page">
      <PageHeader
        eyebrow={`${modeLabel(mode)} Mode${monthName ? ` · ${monthName}` : ''}`}
        title={isBusiness ? 'Business Budgets' : 'Budget Planner'}
        subtitle={
          isBusiness
            ? 'Set monthly operating limits per expense category and see live pacing against actual spend.'
            : 'Give every category a monthly limit. Fixed categories are protected from your daily flexible allowance.'
        }
        actions={
          <Button icon={Plus} onClick={() => setBudgetModal({})}>
            Set budget
          </Button>
        }
      />

      <div className="stat-grid">
        <StatCard
          label="Total monthly budget"
          value={inr(budgetTotal)}
          icon={PieChart}
          tone="tone-violet"
          meta={`${configuredCount} of ${categoryTotal} expense categories budgeted`}
        />
        <StatCard
          label={isBusiness ? 'Operating spend this month' : 'Spent this month'}
          value={inr(spentTotal)}
          icon={ReceiptText}
          tone="tone-amber"
          meta={monthName}
        />
        <StatCard
          label="Budget remaining"
          value={inr(budgetTotal > 0 ? budgetRemaining : fallbackRemaining)}
          icon={Wallet}
          tone={budgetTotal > 0 && budgetRemaining < 0 ? 'tone-red' : 'tone-primary'}
          meta={
            budgetTotal > 0
              ? `${pct(budgetTotal > 0 ? (spentTotal / budgetTotal) * 100 : 0)} of budget used`
              : isBusiness ? 'No budgets configured yet' : 'No category budgets — flexible budget remaining shown'
          }
        />
        <StatCard
          label="Fixed commitments"
          value={inr(fixedReserved)}
          icon={Lock}
          tone="tone-blue"
          meta={
            overCount > 0
              ? `${overCount} budget${overCount === 1 ? '' : 's'} at or over limit`
              : isBusiness ? 'Reserved for fixed monthly costs' : 'Protected from daily flexible spending'
          }
        />
      </div>

      <Card className="card-pad">
        <div className="card-head">
          <div>
            <div className="card-title">Category budgets</div>
            <div className="card-sub">
              {isBusiness
                ? 'Each limit compares against this month’s operating expenses in that category'
                : 'Each limit compares against this month’s expenses in that category, whether fixed or flexible'}
            </div>
          </div>
          <Button size="sm" variant="soft" icon={Plus} onClick={() => setBudgetModal({})}>
            Set budget
          </Button>
        </div>

        {rows.length === 0 ? (
          <EmptyState
            icon={PieChart}
            title="No budgets or spending yet"
            text={
              isBusiness
                ? 'Set a monthly limit for categories like Payroll, Marketing or Software & SaaS. As expenses are recorded or imported, each budget will show live pacing.'
                : 'Start with the categories that matter most — Food & Dining, Rent, Transport or Shopping. Mark committed bills as fixed so they do not reduce your daily allowance.'
            }
            action={
              <Button size="sm" icon={Plus} onClick={() => setBudgetModal({})}>
                Set your first budget
              </Button>
            }
          />
        ) : (
          <>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Category</th>
                    <th className="num">Monthly limit</th>
                    <th className="num">Spent</th>
                    <th className="num">Remaining</th>
                    <th>Usage</th>
                    <th>Type</th>
                    <th className="num">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map(row => {
                    const status = BUDGET_STATUS[row.status] || BUDGET_STATUS.on_track;
                    const hasBudget = Boolean(row.id);
                    const barValue = clampPercent(row.monthlyLimit > 0 ? row.percent : row.spent > 0 ? 100 : 0);
                    return (
                      <tr key={row.id || `unbudgeted-${row.category}`}>
                        <td>
                          <div className="cell-main">
                            <span className="avatar-dot" style={{ background: `${row.color || '#64748b'}22`, color: row.color || '#64748b' }}>
                              {row.category.slice(0, 1)}
                            </span>
                            <div>
                              <div className="cell-title">{row.category}</div>
                              <div className="cell-sub">{hasBudget ? 'Monthly limit set' : 'Spending without a budget'}</div>
                            </div>
                          </div>
                        </td>
                        <td className="num">{hasBudget ? inr(row.monthlyLimit) : <span className="muted">Not set</span>}</td>
                        <td className="num">{inr(row.spent)}</td>
                        <td className="num">
                          {hasBudget ? (
                            <span className={row.remaining < 0 ? 'negative strong' : 'strong'}>{inr(row.remaining)}</span>
                          ) : (
                            <span className="muted">—</span>
                          )}
                        </td>
                        <td style={{ minWidth: 190 }}>
                          <ProgressBar value={barValue} bar={status.bar} size="sm" ariaLabel={`${row.category} budget used`} />
                          <div className="row-between" style={{ marginTop: 5, gap: 8 }}>
                            <span className="hint num">
                              {hasBudget ? `${pct(row.percent)} used` : row.spent > 0 ? 'Unbudgeted spend' : 'No budget'}
                            </span>
                            <Badge tone={status.tone}>{status.label}</Badge>
                          </div>
                        </td>
                        <td>
                          {hasBudget ? (
                            <Badge tone={row.isFixed ? 'info' : 'neutral'}>
                              {row.isFixed ? 'Fixed' : 'Flexible'}
                            </Badge>
                          ) : (
                            <span className="muted">—</span>
                          )}
                        </td>
                        <td className="actions">
                          <div className="row-actions">
                            {hasBudget ? (
                              <>
                                <IconButton
                                  icon={Pencil}
                                  label={`Edit ${row.category} budget`}
                                  onClick={() => setBudgetModal(row)}
                                />
                                <IconButton
                                  icon={Trash2}
                                  label={`Remove ${row.category} budget`}
                                  variant="danger-soft"
                                  onClick={() => removeBudget(row)}
                                />
                              </>
                            ) : (
                              <Button size="sm" variant="soft" onClick={() => setBudgetModal({ category: row.category, color: row.color })}>
                                Set budget
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="hint" style={{ marginTop: 14, lineHeight: 1.6 }}>
              {isBusiness
                ? 'Budgets are monthly limits for the current month. Expenses in categories without a budget appear as unbudgeted rows so nothing stays hidden.'
                : 'Budgets are monthly limits for the current month. Mark rent, utilities or EMIs as fixed so planned fixed costs are reserved before your daily flexible allowance is calculated.'}
            </div>
          </>
        )}
      </Card>

      <ConfirmHost dialog={dialog} />

      {budgetModal !== null ? (
        <BudgetModal initial={budgetModal} onClose={() => setBudgetModal(null)} />
      ) : null}
    </div>
  );
}
