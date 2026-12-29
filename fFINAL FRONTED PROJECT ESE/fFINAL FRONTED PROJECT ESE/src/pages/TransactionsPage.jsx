import { useState } from 'react';
import { Mail, Pencil, Plus, ReceiptText, Trash2 } from 'lucide-react';
import { useApp } from '../lib/store.js';
import { del } from '../lib/api.js';
import { useConfirm } from '../lib/useConfirm.js';
import { SOURCE_LABELS, categoryColor, modeLabel } from '../lib/constants.js';
import { formatDate, inr, softTone } from '../lib/format.js';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  IconButton,
  PageHeader,
  SearchInput,
  Segmented,
} from '../components/ui.jsx';
import { ConfirmHost, MiniMetric } from '../components/parts.jsx';
import { TransactionModal } from '../components/modals.jsx';

const NON_DELETABLE_SOURCES = ['invoice_payment', 'vendor_bill_payment', 'advance'];

export default function TransactionsPage() {
  const { mode, workspace, navigate } = useApp();
  const [typeFilter, setTypeFilter] = useState('all');
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState(null);
  const dialog = useConfirm();

  const isBusiness = mode === 'business';
  const demoEnabled = workspace.meta?.demoMailboxEnabled !== false;
  const bucket = isBusiness ? workspace.business : workspace.personal;
  const transactions = bucket?.transactions || [];
  const monthName = bucket?.finance?.monthName || '';

  const sorted = [...transactions].sort(
    (a, b) => String(b.date).localeCompare(String(a.date)) || String(b.createdAt || '').localeCompare(String(a.createdAt || ''))
  );
  const income = sorted.filter(tx => tx.type === 'income');
  const expenses = sorted.filter(tx => tx.type === 'expense');
  const totalIncome = income.reduce((total, tx) => total + Number(tx.amount || 0), 0);
  const totalExpenses = expenses.reduce((total, tx) => total + Number(tx.amount || 0), 0);
  const net = totalIncome - totalExpenses;

  const q = query.trim().toLowerCase();
  const visible = sorted.filter(tx => {
    if (typeFilter === 'income' && tx.type !== 'income') return false;
    if (typeFilter === 'expense' && tx.type !== 'expense') return false;
    if (!q) return true;
    return [tx.description, tx.category, tx.reference, tx.paymentMethod, tx.notes, SOURCE_LABELS[tx.source]]
      .filter(Boolean)
      .some(value => String(value).toLowerCase().includes(q));
  });

  const removeTransaction = tx => dialog.ask({
    title: 'Delete this transaction?',
    message: `${tx.description} · ${inr(tx.amount)} on ${formatDate(tx.date)} will be removed from your ${modeLabel(mode).toLowerCase()} ledger and every total will recalculate.`,
    confirmLabel: 'Delete transaction',
    run: () => del(`/api/transactions/${tx.id}`),
    success: 'Transaction deleted.',
  });

  const typeOptions = [
    { value: 'all', label: 'All', count: sorted.length },
    { value: 'income', label: isBusiness ? 'Revenue' : 'Income', count: income.length },
    { value: 'expense', label: 'Expenses', count: expenses.length },
  ];

  return (
    <div className="page">
      <PageHeader
        eyebrow={`${modeLabel(mode)} Mode${monthName ? ` · ${monthName}` : ''}`}
        title={isBusiness ? 'Revenue & Expenses' : 'Income & Expenses'}
        subtitle={
          isBusiness
            ? 'Every cash-basis inflow and operating expense in your business ledger, including invoice payments and synced mail.'
            : 'Every income and expense entry in your personal ledger, whether added manually or imported from Gmail.'
        }
        actions={
          <>
            <Button variant="secondary" icon={Mail} onClick={() => navigate(`/${mode}/gmail`)}>
              Import from Gmail
            </Button>
            <Button icon={Plus} onClick={() => setEditing({})}>
              Add transaction
            </Button>
          </>
        }
      />

      <div className="mini-grid">
        <MiniMetric
          label={isBusiness ? 'Revenue recorded' : 'Income recorded'}
          value={inr(totalIncome)}
          hint={`${income.length} entr${income.length === 1 ? 'y' : 'ies'}`}
          tone={totalIncome > 0 ? 'positive' : undefined}
        />
        <MiniMetric
          label="Expenses recorded"
          value={inr(totalExpenses)}
          hint={`${expenses.length} entr${expenses.length === 1 ? 'y' : 'ies'}`}
        />
        <MiniMetric
          label="Net recorded"
          value={inr(net)}
          hint={isBusiness ? 'Revenue minus expenses' : 'Income minus expenses'}
          tone={net > 0 ? 'positive' : net < 0 ? 'negative' : undefined}
        />
        <MiniMetric
          label="Total entries"
          value={String(sorted.length)}
          hint="Across all dates in this workspace"
        />
      </div>

      <Card className="card-pad">
        <div className="filter-bar">
          <Segmented
            options={typeOptions}
            value={typeFilter}
            onChange={setTypeFilter}
            ariaLabel="Filter transactions by type"
          />
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder="Search description, category, reference…"
            ariaLabel="Search transactions"
          />
        </div>

        {sorted.length === 0 ? (
          <EmptyState
            icon={ReceiptText}
            title="No transactions yet"
            text={
              isBusiness
                ? demoEnabled
                  ? 'Record revenue or an operating expense, raise an invoice and receive a payment, or load the sample mailbox to import payment alerts.'
                  : 'Record revenue or an operating expense, raise an invoice and receive a payment, or connect Gmail to import payment alerts.'
                : demoEnabled
                  ? 'Add your first expense or income entry, or load the sample mailbox to turn bank alerts into transactions.'
                  : 'Add your first expense or income entry, or connect Gmail to turn bank alerts into transactions.'
            }
            action={
              <>
                <Button size="sm" icon={Plus} onClick={() => setEditing({})}>
                  Add transaction
                </Button>
                <Button size="sm" variant="soft" icon={Mail} onClick={() => navigate(`/${mode}/gmail`)}>
                  Open Gmail sync
                </Button>
              </>
            }
          />
        ) : visible.length === 0 ? (
          <EmptyState
            size="sm"
            icon={ReceiptText}
            title="No matching transactions"
            text="Try a different search term or switch the type filter back to All."
            action={
              <Button
                size="sm"
                variant="soft"
                onClick={() => {
                  setQuery('');
                  setTypeFilter('all');
                }}
              >
                Clear filters
              </Button>
            }
          />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Transaction</th>
                  <th>Type</th>
                  <th>Method &amp; source</th>
                  <th className="num">Amount</th>
                  <th className="num">Actions</th>
                </tr>
              </thead>
              <tbody>
                {visible.map(tx => (
                  <tr key={tx.id}>
                    <td className="nowrap">
                      <span className="num" style={{ fontSize: 12.6, color: 'var(--text-2)' }}>
                        {formatDate(tx.date)}
                      </span>
                    </td>
                    <td>
                      <div className="cell-main">
                        <span className="avatar-dot" style={softTone(categoryColor(tx.category))}>
                          {String(tx.category || '?').slice(0, 1)}
                        </span>
                        <div style={{ minWidth: 0 }}>
                          <div className="cell-title">{tx.description}</div>
                          <div className="cell-sub">
                            {tx.category}
                            {tx.reference ? ` · Ref ${tx.reference}` : ''}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td>
                      <Badge tone={tx.type === 'income' ? 'success' : 'warning'}>
                        {tx.type === 'income' ? (isBusiness ? 'Revenue' : 'Income') : 'Expense'}
                      </Badge>
                    </td>
                    <td>
                      <div style={{ fontSize: 13 }}>{tx.paymentMethod}</div>
                      <div className="cell-sub">{SOURCE_LABELS[tx.source] || tx.source}</div>
                    </td>
                    <td className="num">
                      <span className={tx.type === 'income' ? 'positive strong' : 'strong'}>
                        {tx.type === 'income' ? '+' : '−'}{inr(tx.amount)}
                      </span>
                    </td>
                    <td className="actions">
                      <div className="row-actions">
                        <IconButton
                          icon={Pencil}
                          label={`Edit ${tx.description}`}
                          onClick={() => setEditing(tx)}
                        />
                        <IconButton
                          icon={Trash2}
                          label={`Delete ${tx.description}`}
                          variant="danger-soft"
                          title={
                            NON_DELETABLE_SOURCES.includes(tx.source)
                              ? 'Linked to an invoice payment, vendor payment or advance — delete it from that document instead.'
                              : 'Delete transaction'
                          }
                          onClick={() => removeTransaction(tx)}
                        />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {visible.length > 0 ? (
          <div className="hint" style={{ marginTop: 12, lineHeight: 1.55 }}>
            Showing {visible.length} of {sorted.length} entries. Invoice payments, vendor bill payments and advances are
            locked to their source document and cannot be deleted from the ledger.
          </div>
        ) : null}
      </Card>

      <ConfirmHost dialog={dialog} />

      {editing ? (
        <TransactionModal
          initial={editing.id ? editing : { type: 'expense' }}
          onClose={() => setEditing(null)}
        />
      ) : null}
    </div>
  );
}
