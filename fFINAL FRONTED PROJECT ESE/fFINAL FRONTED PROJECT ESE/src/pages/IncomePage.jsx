import { useState } from 'react';
import {
  CalendarClock,
  Landmark,
  Pencil,
  PiggyBank,
  Plus,
  ReceiptText,
  Trash2,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { useApp } from '../lib/store.js';
import { del } from '../lib/api.js';
import { useConfirm } from '../lib/useConfirm.js';
import { SOURCE_LABELS, categoryColor } from '../lib/constants.js';
import { formatDate, inr, pct, softTone } from '../lib/format.js';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  IconButton,
  PageHeader,
  StatCard,
} from '../components/ui.jsx';
import { ConfirmHost } from '../components/parts.jsx';
import { IncomeModal, TransactionModal } from '../components/modals.jsx';

export default function IncomePage() {
  const { workspace } = useApp();
  const [modal, setModal] = useState(null);
  const dialog = useConfirm();

  const personal = workspace.personal;
  const finance = personal.finance;
  const { totals, predictions, monthName } = finance;
  const incomeSources = personal.incomeSources || [];
  const incomeTransactions = (personal.transactions || [])
    .filter(tx => tx.type === 'income')
    .sort((a, b) => String(b.date).localeCompare(String(a.date)) || String(b.createdAt || '').localeCompare(String(a.createdAt || '')));

  const removeSource = source => dialog.ask({
    title: `Delete "${source.name}"?`,
    message: `This removes ${inr(source.amount)} of planned monthly income. Recorded transactions stay in your ledger and your daily allowance recalculates.`,
    confirmLabel: 'Delete source',
    run: () => del(`/api/income/${source.id}`),
    success: 'Income source removed.',
  });

  const hasSalarySource = incomeSources.some(source => source.category === 'Salary');

  return (
    <div className="page">
      <PageHeader
        eyebrow={`Personal Mode · ${monthName}`}
        title="Income"
        subtitle="Set planned monthly income so budgets and daily allowances know what is coming, then record anything extra as it arrives."
        actions={
          <>
            <Button variant="secondary" icon={ReceiptText} onClick={() => setModal({ type: 'tx' })}>
              Record one-off income
            </Button>
            <Button icon={Plus} onClick={() => setModal({ type: 'income' })}>
              Add income source
            </Button>
          </>
        }
      />

      <div className="stat-grid">
        <StatCard
          label="Planned monthly income"
          value={inr(totals.plannedIncome)}
          icon={Landmark}
          tone="tone-green"
          meta={`${incomeSources.length} active source${incomeSources.length === 1 ? '' : 's'}`}
        />
        <StatCard
          label="Other income this month"
          value={inr(totals.otherIncome)}
          icon={TrendingUp}
          tone="tone-blue"
          meta="One-off income recorded in the ledger"
        />
        <StatCard
          label="Total income this month"
          value={inr(totals.totalIncome)}
          icon={Wallet}
          tone="tone-primary"
          meta={monthName}
        />
        <StatCard
          label="Expected savings next month"
          value={inr(predictions.expectedSavings)}
          icon={PiggyBank}
          tone="tone-violet"
          meta={
            predictions.savingsShortfall > 0
              ? `Shortfall of ${inr(predictions.savingsShortfall)} vs goal contributions`
              : `Projected income ${inr(predictions.nextMonthIncome)} vs expenses ${inr(predictions.nextMonthExpenses)}`
          }
        />
      </div>

      <div className="grid-main-side">
        <Card className="card-pad">
          <div className="card-head">
            <div>
              <div className="card-title">Income sources</div>
              <div className="card-sub">Expected monthly credits counted from the month each source is added</div>
            </div>
            <Button size="sm" variant="soft" icon={Plus} onClick={() => setModal({ type: 'income' })}>
              Add source
            </Button>
          </div>

          {incomeSources.length === 0 ? (
            <EmptyState
              icon={Landmark}
              title="No income sources yet"
              text="Add your salary, freelance retainer or rental income. This is what funds your monthly spending budget."
              action={
                <Button size="sm" icon={Plus} onClick={() => setModal({ type: 'income' })}>
                  Add income source
                </Button>
              }
            />
          ) : (
            <div>
              {incomeSources.map(source => (
                <div className="list-row" key={source.id}>
                  <span className="avatar-dot" style={softTone(categoryColor(source.category))}>
                    <Landmark size={15} />
                  </span>
                  <div className="list-main">
                    <div className="list-title">{source.name}</div>
                    <div className="list-sub">
                      <Badge tone="neutral">{source.category}</Badge>
                      <span className="row-tight"><CalendarClock size={12} /> Expected around day {source.creditDay}</span>
                    </div>
                  </div>
                  <div className="list-side">
                    <div className="list-amount">{inr(source.amount)}</div>
                    <div className="hint">per month</div>
                  </div>
                  <div className="row-actions">
                    <IconButton
                      icon={Pencil}
                      label={`Edit ${source.name}`}
                      onClick={() => setModal({ type: 'income', initial: source })}
                    />
                    <IconButton
                      icon={Trash2}
                      label={`Delete ${source.name}`}
                      variant="danger-soft"
                      onClick={() => removeSource(source)}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}

          {incomeSources.length > 0 ? (
            <div className="hint" style={{ marginTop: 14, lineHeight: 1.55 }}>
              Planned income totals {inr(totals.plannedIncome)} a month. Income actually credited is still recorded in your
              ledger — {hasSalarySource ? 'Salary ledger entries are not double-counted while a salary source exists. ' : ''}
              Extra entries with other categories are added on top as other income.
            </div>
          ) : null}
        </Card>

        <Card className="card-pad">
          <div className="card-head">
            <div>
              <div className="card-title">Recorded income</div>
              <div className="card-sub">Money-in entries from all sources</div>
            </div>
            <Button size="sm" variant="soft" icon={Plus} onClick={() => setModal({ type: 'tx' })}>
              Record income
            </Button>
          </div>

          {incomeTransactions.length === 0 ? (
            <EmptyState
              size="sm"
              icon={ReceiptText}
              title="No income entries recorded"
              text="Freelance payments, bonuses or refunds can be logged here without changing your planned income."
              action={
                <Button size="sm" variant="soft" icon={Plus} onClick={() => setModal({ type: 'tx' })}>
                  Record one-off income
                </Button>
              }
            />
          ) : (
            <div>
              {incomeTransactions.slice(0, 20).map(tx => (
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
                      <span>{SOURCE_LABELS[tx.source] || tx.source}</span>
                    </div>
                  </div>
                  <div className="list-side">
                    <div className="list-amount positive">+{inr(tx.amount)}</div>
                    <div className="hint">{tx.paymentMethod}</div>
                  </div>
                </div>
              ))}
              {incomeTransactions.length > 20 ? (
                <div className="hint" style={{ marginTop: 12 }}>
                  Showing the latest 20 of {incomeTransactions.length} income entries. See Income &amp; Expenses for the full ledger.
                </div>
              ) : null}
            </div>
          )}

          {incomeTransactions.length > 0 ? (
            <div className="mini-grid" style={{ marginTop: 16 }}>
              <div className="mini-metric">
                <div className="mini-label">Entries</div>
                <div className="mini-value">{incomeTransactions.length}</div>
              </div>
              <div className="mini-metric">
                <div className="mini-label">All-time recorded</div>
                <div className="mini-value">{inr(incomeTransactions.reduce((sum, tx) => sum + Number(tx.amount || 0), 0))}</div>
              </div>
            </div>
          ) : null}
        </Card>
      </div>

      {incomeTransactions.length > 0 ? (
        <div className="hint" style={{ lineHeight: 1.6 }}>
          Share of this month&apos;s income that is planned: {pct(totals.totalIncome > 0 ? (totals.plannedIncome / totals.totalIncome) * 100 : 0)}.
        </div>
      ) : null}

      <ConfirmHost dialog={dialog} />

      {modal?.type === 'income' ? (
        <IncomeModal initial={modal.initial} onClose={() => setModal(null)} />
      ) : null}
      {modal?.type === 'tx' ? (
        <TransactionModal initial={{ type: 'income' }} onClose={() => setModal(null)} />
      ) : null}
    </div>
  );
}
