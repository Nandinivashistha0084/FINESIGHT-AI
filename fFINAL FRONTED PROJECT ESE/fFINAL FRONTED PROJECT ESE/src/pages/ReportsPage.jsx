import { useMemo, useState } from 'react';
import { Download, Printer, TrendingUp } from 'lucide-react';
import { useApp } from '../lib/store.js';
import {
  BUDGET_STATUS,
  DOCUMENT_STATUS,
  SOURCE_LABELS,
  categoryColor,
  modeLabel,
} from '../lib/constants.js';
import {
  formatDate,
  formatDateTime,
  inr,
  monthLabelFromKey,
  pct,
} from '../lib/format.js';
import { Badge, Button, PageHeader, Select } from '../components/ui.jsx';

const round2 = value => Math.round((Number(value) || 0) * 100) / 100;
const sumBy = (items, pick) => round2(items.reduce((total, item) => total + (Number(pick(item)) || 0), 0));

function csvCell(value) {
  const text = value === null || value === undefined ? '' : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function downloadCsv(filename, rows) {
  const csv = `\uFEFF${rows.map(row => row.map(csvCell).join(',')).join('\r\n')}`;
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function ReportKpi({ label, value, meta, tone }) {
  return (
    <div className="report-kpi">
      <div className="k">{label}</div>
      <div className={`v${tone ? ` ${tone}` : ''}`}>{value}</div>
      {meta ? <div className="m">{meta}</div> : null}
    </div>
  );
}

function TableEmpty({ children }) {
  return <div className="hint" style={{ padding: '8px 2px' }}>{children}</div>;
}

export default function ReportsPage() {
  const { mode, workspace, user, toast } = useApp();
  const isBusiness = mode === 'business';
  const bucket = isBusiness ? workspace.business : workspace.personal;
  const finance = bucket.finance;

  const monthSeries = isBusiness
    ? finance.cashFlow?.monthlySeries || finance.monthlySeries || []
    : finance.monthlySeries || [];

  const months = useMemo(() => {
    const keys = new Set([finance.monthKey, ...monthSeries.map(row => row.month)].filter(Boolean));
    return [...keys].sort((a, b) => b.localeCompare(a));
  }, [finance.monthKey, monthSeries]);

  const [monthKey, setMonthKey] = useState(finance.monthKey);
  const selectedKey = months.includes(monthKey) ? monthKey : finance.monthKey;
  const periodLabel = monthLabelFromKey(selectedKey);

  const allTransactions = bucket.transactions || [];
  const monthTx = useMemo(
    () =>
      allTransactions
        .filter(tx => String(tx.date || '').startsWith(selectedKey))
        .sort((a, b) => String(a.date).localeCompare(String(b.date))),
    [allTransactions, selectedKey]
  );
  const incomeTx = monthTx.filter(tx => tx.type === 'income');
  const expenseTx = monthTx.filter(tx => tx.type === 'expense');
  const recordedIncome = sumBy(incomeTx, tx => tx.amount);
  const recordedExpenses = sumBy(expenseTx, tx => tx.amount);

  const seriesRow = monthSeries.find(row => row.month === selectedKey) || null;
  const summary = isBusiness
    ? {
        income: seriesRow ? round2(seriesRow.revenue) : recordedIncome,
        expenses: seriesRow ? round2(seriesRow.expenses) : recordedExpenses,
        net: seriesRow ? round2(seriesRow.profit) : round2(recordedIncome - recordedExpenses),
      }
    : {
        income: seriesRow ? round2(seriesRow.income) : recordedIncome,
        expenses: seriesRow ? round2(seriesRow.expenses) : recordedExpenses,
        net: seriesRow ? round2(seriesRow.savings) : round2(recordedIncome - recordedExpenses),
      };
  const rate = summary.income > 0 ? (summary.net / summary.income) * 100 : 0;

  /* ---------- Income / revenue breakdown ---------- */
  const incomeSources = isBusiness ? [] : workspace.personal.incomeSources || [];
  const earliestSourceMonth = incomeSources
    .map(source => String(source.createdAt || selectedKey).slice(0, 7))
    .sort()[0] || selectedKey;
  const sourcesActive = incomeSources.length > 0 && selectedKey >= earliestSourceMonth;

  let incomeRows = [];
  if (isBusiness) {
    const grouped = new Map();
    for (const tx of incomeTx) {
      grouped.set(tx.category, round2((grouped.get(tx.category) || 0) + Number(tx.amount || 0)));
    }
    incomeRows = [...grouped.entries()]
      .filter(([, amount]) => amount !== 0)
      .map(([category, amount]) => ({
        key: `revenue-${category}`,
        label: category,
        detail: 'Recorded revenue',
        amount,
        color: categoryColor(category),
      }))
      .sort((a, b) => b.amount - a.amount);
  } else if (sourcesActive) {
    const planned = incomeSources
      .map(source => ({
        key: `source-${source.id}`,
        label: source.name || source.category,
        detail: `${source.category} · planned monthly credit on day ${source.creditDay}`,
        amount: round2(source.amount),
        color: categoryColor(source.category),
      }))
      .filter(row => row.amount > 0);
    const otherIncome = new Map();
    for (const tx of incomeTx) {
      if (tx.category === 'Salary') continue;
      otherIncome.set(tx.category, round2((otherIncome.get(tx.category) || 0) + Number(tx.amount || 0)));
    }
    const other = [...otherIncome.entries()]
      .filter(([, amount]) => amount !== 0)
      .map(([category, amount]) => ({
        key: `other-${category}`,
        label: category,
        detail: 'Recorded additional income',
        amount,
        color: categoryColor(category),
      }))
      .sort((a, b) => b.amount - a.amount);
    incomeRows = [...planned, ...other];
  } else {
    const grouped = new Map();
    for (const tx of incomeTx) {
      grouped.set(tx.category, round2((grouped.get(tx.category) || 0) + Number(tx.amount || 0)));
    }
    incomeRows = [...grouped.entries()]
      .filter(([, amount]) => amount !== 0)
      .map(([category, amount]) => ({
        key: `income-${category}`,
        label: category,
        detail: 'Recorded income',
        amount,
        color: categoryColor(category),
      }))
      .sort((a, b) => b.amount - a.amount);
  }

  /* ---------- Expense breakdown ---------- */
  const expenseMap = new Map();
  for (const tx of expenseTx) {
    expenseMap.set(tx.category, round2((expenseMap.get(tx.category) || 0) + Number(tx.amount || 0)));
  }
  const expenseRows = [...expenseMap.entries()]
    .filter(([, amount]) => amount !== 0)
    .map(([category, amount]) => ({
      category,
      amount,
      color: categoryColor(category),
      share: recordedExpenses > 0 ? (amount / recordedExpenses) * 100 : 0,
    }))
    .sort((a, b) => b.amount - a.amount);

  /* ---------- Budget vs actual (selected month) ---------- */
  const budgets = Array.isArray(bucket.budgets) ? bucket.budgets : [];
  const budgetComparison = budgets
    .map(budget => {
      const limit = round2(budget.monthlyLimit);
      const actual = expenseMap.get(budget.category) || 0;
      const variance = round2(limit - actual);
      const usage = limit > 0 ? (actual / limit) * 100 : 0;
      let status = 'unbudgeted';
      if (limit > 0) {
        if (actual > limit) status = 'exceeded';
        else if (actual >= limit) status = 'limit_reached';
        else if (usage >= 80) status = 'warning';
        else status = 'on_track';
      }
      return {
        key: budget.id || `budget-${budget.category}`,
        category: budget.category,
        isFixed: Boolean(budget.isFixed),
        limit,
        actual,
        variance,
        usage,
        status,
      };
    });
  const budgetedNames = new Set(budgets.map(budget => budget.category));
  const unbudgetedRows = expenseRows
    .filter(row => !budgetedNames.has(row.category))
    .map(row => ({
      key: `unbudgeted-${row.category}`,
      category: row.category,
      isFixed: false,
      limit: 0,
      actual: row.amount,
      variance: 0,
      usage: 0,
      status: 'unbudgeted',
    }));
  const budgetRows = [...budgetComparison, ...unbudgetedRows].sort(
    (a, b) => b.actual - a.actual || b.limit - a.limit || a.category.localeCompare(b.category)
  );

  /* ---------- Business receivables / payables ---------- */
  const metrics = isBusiness ? finance.metrics : null;
  const openInvoices = isBusiness
    ? (finance.invoiceRows || [])
        .filter(row => Number(row.remainingAmount) > 0)
        .sort((a, b) => String(a.dueDate).localeCompare(String(b.dueDate)))
    : [];
  const openBills = isBusiness
    ? (finance.billRows || [])
        .filter(row => Number(row.remainingAmount) > 0)
        .sort((a, b) => String(a.dueDate).localeCompare(String(b.dueDate)))
    : [];
  const clientCollections = (() => {
    if (!isBusiness) return [];
    const totals = new Map();
    for (const payment of finance.paymentHistory || []) {
      if (!String(payment.paymentDate || '').startsWith(selectedKey)) continue;
      const name = payment.clientName || 'Client';
      totals.set(name, round2((totals.get(name) || 0) + Number(payment.amount || 0)));
    }
    return [...totals.entries()]
      .map(([name, amount]) => ({ name, amount }))
      .sort((a, b) => b.amount - a.amount)
      .slice(0, 5);
  })();

  const reportTitle = isBusiness ? 'Business Profit & Loss Statement' : 'Personal Financial Statement';
  const reportSubtitle = isBusiness
    ? `Cash-basis revenue, operating expenses and net profit · ${periodLabel}`
    : `Income, spending and savings · ${periodLabel}`;
  const incomeLabel = isBusiness ? 'Revenue' : 'Income';
  const netLabel = isBusiness ? 'Net profit' : 'Net savings';
  const rateLabel = isBusiness ? 'Net margin' : 'Savings rate';

  const exportCsv = () => {
    const rows = [
      [`FinSight AI — ${reportTitle}`],
      ['Prepared for', user?.name || '', user?.email || ''],
      ['Workspace', `${modeLabel(mode)} Mode`],
      ['Period', periodLabel],
      ['Generated', new Date().toISOString()],
      [],
      ['Summary'],
      ['Metric', 'Value', 'Unit'],
      [incomeLabel, summary.income, 'INR'],
      ['Expenses', summary.expenses, 'INR'],
      [netLabel, summary.net, 'INR'],
      [rateLabel, round2(rate), '%'],
      [],
      [`${incomeLabel} breakdown`],
      ['Source / category', 'Detail', 'Amount (INR)'],
      ...incomeRows.map(row => [row.label, row.detail, row.amount]),
      [`Total ${incomeLabel.toLowerCase()}`, '', summary.income],
      [],
      ['Expense breakdown'],
      ['Category', 'Amount (INR)', 'Share (%)'],
      ...expenseRows.map(row => [row.category, row.amount, round2(row.share)]),
      ['Total expenses', summary.expenses, 100],
      [],
      ['Budget vs actual'],
      ['Category', 'Monthly budget (INR)', 'Actual (INR)', 'Variance (INR)', 'Usage (%)', 'Status'],
      ...budgetRows.map(row => [
        row.category,
        row.limit,
        row.actual,
        row.variance,
        round2(row.usage),
        (BUDGET_STATUS[row.status] || BUDGET_STATUS.on_track).label,
      ]),
      [],
      ['6-month trend'],
      ['Month', `${incomeLabel} (INR)`, 'Expenses (INR)', `${netLabel} (INR)`],
      ...monthSeries.map(row => {
        const rowIncome = isBusiness ? row.revenue : row.income;
        const rowNet = isBusiness ? row.profit : row.savings;
        return [monthLabelFromKey(row.month, { short: false }), round2(rowIncome), round2(row.expenses), round2(rowNet)];
      }),
      [],
      ['Transactions in period'],
      ['Date', 'Type', 'Category', 'Description', 'Payment method', 'Reference', 'Source', 'Amount (INR)'],
      ...monthTx.map(tx => [
        tx.date,
        tx.type === 'income' ? (isBusiness ? 'Revenue' : 'Income') : 'Expense',
        tx.category,
        tx.description,
        tx.paymentMethod || '',
        tx.reference || '',
        SOURCE_LABELS[tx.source] || tx.source || '',
        round2(tx.amount),
      ]),
    ];

    if (isBusiness) {
      rows.push(
        [],
        ['Receivables & payables snapshot'],
        ['Total receivables (INR)', round2(metrics.totalReceivables), 'Overdue receivables (INR)', round2(metrics.overdueReceivables)],
        ['Total payables (INR)', round2(metrics.totalPayables), 'Overdue payables (INR)', round2(metrics.overduePayables)],
        [],
        ['Open invoices'],
        ['Invoice', 'Client', 'Issue date', 'Due date', 'Amount (INR)', 'Paid (INR)', 'Balance (INR)', 'Status'],
        ...openInvoices.map(row => [
          row.invoiceNumber,
          row.clientName,
          row.issueDate,
          row.dueDate,
          round2(row.amount),
          round2(row.paidAmount),
          round2(row.remainingAmount),
          (DOCUMENT_STATUS[row.status] || DOCUMENT_STATUS.unpaid).label,
        ]),
        [],
        ['Open vendor bills'],
        ['Bill', 'Vendor', 'Issue date', 'Due date', 'Amount (INR)', 'Paid (INR)', 'Balance (INR)', 'Status'],
        ...openBills.map(row => [
          row.billNumber,
          row.vendorName,
          row.issueDate,
          row.dueDate,
          round2(row.amount),
          round2(row.paidAmount),
          round2(row.remainingAmount),
          (DOCUMENT_STATUS[row.status] || DOCUMENT_STATUS.unpaid).label,
        ])
      );
    }

    rows.push(
      [],
      ['Note', 'Generated from the data recorded in your FinSight AI workspace. Statements are for planning and bookkeeping reference, not tax or audit advice.']
    );

    downloadCsv(`finsight-${mode}-${selectedKey}.csv`, rows);
    toast(`CSV exported for ${periodLabel}.`, 'success');
  };

  return (
    <>
      <div className="no-print" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <PageHeader
          eyebrow={`${modeLabel(mode)} Mode · Reports`}
          title="Reports"
          subtitle={
            isBusiness
              ? 'Pick any month in your recent history for a printable profit & loss statement, receivables and payables snapshot, and a CSV export of the underlying records.'
              : 'Pick any month in your recent history for a printable personal financial statement and a CSV export of the underlying records.'
          }
          actions={
            <>
              <Select
                value={selectedKey}
                onChange={event => setMonthKey(event.target.value)}
                aria-label="Report month"
                style={{ minWidth: 168 }}
              >
                {months.map(key => (
                  <option key={key} value={key}>{monthLabelFromKey(key, { short: false })}</option>
                ))}
              </Select>
              <Button variant="secondary" icon={Download} onClick={exportCsv}>
                Download CSV
              </Button>
              <Button icon={Printer} onClick={() => window.print()}>
                Print
              </Button>
            </>
          }
        />
      </div>

      <article className="report-sheet" aria-label={`${reportTitle} for ${periodLabel}`}>
        <header className="report-head">
          <div>
            <div className="report-brand">
              <span className="brand-mark" aria-hidden="true">
                <TrendingUp size={19} strokeWidth={2.6} />
              </span>
              <div>
                <div className="brand-name">FinSight <span>AI</span></div>
                <div className="brand-tag" style={{ color: 'var(--text-3)' }}>
                  Smart Budget Tracker &amp; Financial Analyser
                </div>
              </div>
            </div>
            <h2 className="report-title">{reportTitle}</h2>
            <div className="report-sub">{reportSubtitle}</div>
          </div>
          <div className="report-meta">
            <div>Prepared for <b>{user?.name || 'Account holder'}</b></div>
            <div><b>{user?.email || ''}</b></div>
            <div>Workspace <b>{modeLabel(mode)} Mode</b></div>
            <div>Period <b>{periodLabel}</b></div>
            <div>Generated <b>{formatDateTime(new Date())}</b></div>
          </div>
        </header>

        <div className="report-kpis">
          <ReportKpi
            label={incomeLabel}
            value={inr(summary.income)}
            meta={
              !isBusiness && sourcesActive
                ? 'Includes planned income sources'
                : incomeRows.length
                  ? `${incomeRows.length} source${incomeRows.length === 1 ? '' : 's'} / categor${incomeRows.length === 1 ? 'y' : 'ies'}`
                  : `No ${incomeLabel.toLowerCase()} recorded`
            }
          />
          <ReportKpi
            label="Expenses"
            value={inr(summary.expenses)}
            meta={
              expenseRows.length
                ? `${expenseRows.length} categor${expenseRows.length === 1 ? 'y' : 'ies'} with spending`
                : 'No expenses recorded'
            }
          />
          <ReportKpi
            label={netLabel}
            value={inr(summary.net)}
            tone={summary.net < 0 ? 'negative' : 'positive'}
            meta={`${incomeLabel} minus expenses`}
          />
          <ReportKpi
            label={rateLabel}
            value={pct(rate)}
            tone={rate < 0 ? 'negative' : undefined}
            meta={
              summary.income > 0
                ? `Share of ${incomeLabel.toLowerCase()} kept`
                : `No ${incomeLabel.toLowerCase()} recorded this month`
            }
          />
        </div>

        <section className="report-section">
          <h3>
            {incomeLabel} &amp; expenses <span className="tag">Selected month</span>
          </h3>
          <div className="report-cols">
            <div className="report-scroll">
              <table className="report-table">
                <thead>
                  <tr>
                    <th>{incomeLabel} source</th>
                    <th>Detail</th>
                    <th className="num">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {incomeRows.length === 0 ? (
                    <tr>
                      <td colSpan={3}><TableEmpty>No {incomeLabel.toLowerCase()} recorded for {periodLabel}.</TableEmpty></td>
                    </tr>
                  ) : (
                    incomeRows.map(row => (
                      <tr key={row.key}>
                        <td>
                          <span className="row-tight">
                            <span className="legend-dot" style={{ background: row.color }} />
                            {row.label}
                          </span>
                        </td>
                        <td className="soft">{row.detail}</td>
                        <td className="num">{inr(row.amount)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
                <tfoot>
                  <tr className="total">
                    <td colSpan={2}>Total {incomeLabel.toLowerCase()}</td>
                    <td className="num">{inr(summary.income)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>

            <div className="report-scroll">
              <table className="report-table">
                <thead>
                  <tr>
                    <th>Expense category</th>
                    <th className="num">Amount</th>
                    <th className="num">Share</th>
                  </tr>
                </thead>
                <tbody>
                  {expenseRows.length === 0 ? (
                    <tr>
                      <td colSpan={3}><TableEmpty>No expenses recorded for {periodLabel}.</TableEmpty></td>
                    </tr>
                  ) : (
                    expenseRows.map(row => (
                      <tr key={row.category}>
                        <td>
                          <span className="row-tight">
                            <span className="legend-dot" style={{ background: row.color }} />
                            {row.category}
                          </span>
                        </td>
                        <td className="num">{inr(row.amount)}</td>
                        <td className="num soft">{pct(row.share)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
                <tfoot>
                  <tr className="total">
                    <td>Total expenses</td>
                    <td className="num">{inr(summary.expenses)}</td>
                    <td className="num">{recordedExpenses > 0 || summary.expenses > 0 ? '100%' : '—'}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        </section>

        <section className="report-section">
          <h3>Top categories &amp; {isBusiness ? 'client collections' : 'income sources'}</h3>
          <div className="report-cols">
            <div className="report-scroll">
              <table className="report-table">
                <thead>
                  <tr>
                    <th>Top spending category</th>
                    <th className="num">Spent</th>
                    <th className="num">Share</th>
                  </tr>
                </thead>
                <tbody>
                  {expenseRows.length === 0 ? (
                    <tr>
                      <td colSpan={3}><TableEmpty>No spending to rank yet.</TableEmpty></td>
                    </tr>
                  ) : (
                    expenseRows.slice(0, 5).map(row => (
                      <tr key={row.category}>
                        <td>{row.category}</td>
                        <td className="num">{inr(row.amount)}</td>
                        <td className="num soft">{pct(row.share)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
              {expenseRows.length > 5 ? (
                <div className="hint" style={{ marginTop: 6 }}>
                  Showing the top 5 of {expenseRows.length} expense categories.
                </div>
              ) : null}
            </div>

            <div className="report-scroll">
              {isBusiness ? (
                <>
                  <table className="report-table">
                    <thead>
                      <tr>
                        <th>Client collections in {monthLabelFromKey(selectedKey, { short: true })}</th>
                        <th className="num">Received</th>
                      </tr>
                    </thead>
                    <tbody>
                      {clientCollections.length === 0 ? (
                        <tr>
                          <td colSpan={2}><TableEmpty>No invoice payments collected in this month.</TableEmpty></td>
                        </tr>
                      ) : (
                        clientCollections.map(row => (
                          <tr key={row.name}>
                            <td>{row.name}</td>
                            <td className="num">{inr(row.amount)}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                  <div className="hint" style={{ marginTop: 6 }}>
                    Ranked by payments recorded against invoices in the selected month.
                  </div>
                </>
              ) : (
                <>
                  <table className="report-table">
                    <thead>
                      <tr>
                        <th>Income source</th>
                        <th>Type</th>
                        <th className="num">Monthly</th>
                      </tr>
                    </thead>
                    <tbody>
                      {incomeSources.length === 0 ? (
                        <tr>
                          <td colSpan={3}><TableEmpty>No recurring income sources added yet.</TableEmpty></td>
                        </tr>
                      ) : (
                        incomeSources.map(source => (
                          <tr key={source.id}>
                            <td>{source.name}</td>
                            <td className="soft">{source.category} · day {source.creditDay}</td>
                            <td className="num">{inr(source.amount)}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                  <div className="hint" style={{ marginTop: 6 }}>
                    Salary and other planned sources are counted as income in the month they are active.
                  </div>
                </>
              )}
            </div>
          </div>
        </section>

        <section className="report-section">
          <h3>Budget vs actual <span className="tag">{periodLabel}</span></h3>
          <div className="report-scroll">
            <table className="report-table">
              <thead>
                <tr>
                  <th>Category</th>
                  <th>Type</th>
                  <th className="num">Monthly budget</th>
                  <th className="num">Actual</th>
                  <th className="num">Variance</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {budgetRows.length === 0 ? (
                  <tr>
                    <td colSpan={6}>
                      <TableEmpty>No budgets or expenses recorded for {periodLabel}. Set category budgets to compare plan vs actual.</TableEmpty>
                    </td>
                  </tr>
                ) : (
                  budgetRows.map(row => {
                    const status = BUDGET_STATUS[row.status] || BUDGET_STATUS.on_track;
                    const hasLimit = row.limit > 0;
                    return (
                      <tr key={row.key}>
                        <td>{row.category}</td>
                        <td className="soft">{hasLimit ? (row.isFixed ? 'Fixed' : 'Flexible') : 'Unbudgeted'}</td>
                        <td className="num">{hasLimit ? inr(row.limit) : <span className="muted">Not set</span>}</td>
                        <td className="num">{inr(row.actual)}</td>
                        <td className={`num${hasLimit && row.variance < 0 ? ' negative' : ''}`}>
                          {hasLimit ? inr(row.variance) : <span className="muted">—</span>}
                        </td>
                        <td>
                          <Badge tone={status.tone}>{status.label}</Badge>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>

        <section className="report-section">
          <h3>6-month trend</h3>
          <div className="report-scroll">
            <table className="report-table">
              <thead>
                <tr>
                  <th>Month</th>
                  <th className="num">{incomeLabel}</th>
                  <th className="num">Expenses</th>
                  <th className="num">{netLabel}</th>
                  <th className="num">{rateLabel}</th>
                </tr>
              </thead>
              <tbody>
                {monthSeries.length === 0 ? (
                  <tr>
                    <td colSpan={5}><TableEmpty>No monthly history available yet.</TableEmpty></td>
                  </tr>
                ) : (
                  monthSeries.map(row => {
                    const rowIncome = round2(isBusiness ? row.revenue : row.income);
                    const rowExpenses = round2(row.expenses);
                    const rowNet = round2(isBusiness ? row.profit : row.savings);
                    const rowRate = rowIncome > 0 ? (rowNet / rowIncome) * 100 : 0;
                    const isSelected = row.month === selectedKey;
                    return (
                      <tr key={row.month} style={isSelected ? { background: 'var(--surface-2)' } : undefined}>
                        <td>
                          {monthLabelFromKey(row.month, { short: false })}
                          {isSelected ? <span className="muted"> · selected</span> : null}
                        </td>
                        <td className="num">{inr(rowIncome)}</td>
                        <td className="num">{inr(rowExpenses)}</td>
                        <td className={`num${rowNet < 0 ? ' negative' : ''}`}>{inr(rowNet)}</td>
                        <td className="num soft">{rowIncome > 0 ? pct(rowRate) : '—'}</td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>

        {isBusiness ? (
          <section className="report-section">
            <h3>
              Receivables &amp; payables <span className="tag">As of {formatDate(workspace.today)}</span>
            </h3>
            <div className="report-kpis">
              <ReportKpi
                label="Total receivables"
                value={inr(metrics.totalReceivables)}
                meta={`${openInvoices.length} open invoice${openInvoices.length === 1 ? '' : 's'} · ${inr(metrics.totalCollected)} collected of ${inr(metrics.totalInvoiced)} invoiced`}
              />
              <ReportKpi
                label="Overdue receivables"
                value={inr(metrics.overdueReceivables)}
                tone={metrics.overdueReceivables > 0 ? 'negative' : undefined}
                meta={`${metrics.overdueInvoiceCount} overdue invoice${metrics.overdueInvoiceCount === 1 ? '' : 's'}`}
              />
              <ReportKpi
                label="Total payables"
                value={inr(metrics.totalPayables)}
                meta={`${openBills.length} open vendor bill${openBills.length === 1 ? '' : 's'}`}
              />
              <ReportKpi
                label="Overdue payables"
                value={inr(metrics.overduePayables)}
                tone={metrics.overduePayables > 0 ? 'negative' : undefined}
                meta={`${metrics.overdueBillCount} overdue bill${metrics.overdueBillCount === 1 ? '' : 's'}`}
              />
            </div>

            <div className="report-cols">
              <div className="report-scroll">
                <table className="report-table">
                  <thead>
                    <tr>
                      <th>Open invoice</th>
                      <th>Client</th>
                      <th>Due</th>
                      <th className="num">Balance</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {openInvoices.length === 0 ? (
                      <tr>
                        <td colSpan={5}><TableEmpty>No outstanding invoices. Every invoice raised is fully paid, or none have been raised yet.</TableEmpty></td>
                      </tr>
                    ) : (
                      openInvoices.slice(0, 12).map(row => {
                        const status = DOCUMENT_STATUS[row.status] || DOCUMENT_STATUS.unpaid;
                        return (
                          <tr key={row.id}>
                            <td>{row.invoiceNumber}</td>
                            <td>{row.clientName}</td>
                            <td className="soft">{formatDate(row.dueDate)}</td>
                            <td className="num">{inr(row.remainingAmount)}</td>
                            <td><Badge tone={status.tone}>{status.label}</Badge></td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
                {openInvoices.length > 12 ? (
                  <div className="hint" style={{ marginTop: 6 }}>
                    Showing the 12 nearest-due of {openInvoices.length} open invoices. The CSV export includes every open invoice.
                  </div>
                ) : null}
              </div>

              <div className="report-scroll">
                <table className="report-table">
                  <thead>
                    <tr>
                      <th>Open vendor bill</th>
                      <th>Vendor</th>
                      <th>Due</th>
                      <th className="num">Balance</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {openBills.length === 0 ? (
                      <tr>
                        <td colSpan={5}><TableEmpty>No outstanding vendor bills. Every bill recorded is fully paid, or none have been recorded yet.</TableEmpty></td>
                      </tr>
                    ) : (
                      openBills.slice(0, 12).map(row => {
                        const status = DOCUMENT_STATUS[row.status] || DOCUMENT_STATUS.unpaid;
                        return (
                          <tr key={row.id}>
                            <td>{row.billNumber}</td>
                            <td>{row.vendorName}</td>
                            <td className="soft">{formatDate(row.dueDate)}</td>
                            <td className="num">{inr(row.remainingAmount)}</td>
                            <td><Badge tone={status.tone}>{status.label}</Badge></td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
                {openBills.length > 12 ? (
                  <div className="hint" style={{ marginTop: 6 }}>
                    Showing the 12 nearest-due of {openBills.length} open bills. The CSV export includes every open bill.
                  </div>
                ) : null}
              </div>
            </div>
          </section>
        ) : null}

        <footer className="report-foot">
          <span>
            FinSight AI · {modeLabel(mode)} Mode · Statement for {periodLabel}
          </span>
          <span>
            {isBusiness
              ? 'Cash-basis statement: revenue and expenses count when cash moves (including invoice, bill and advance payments). For planning reference, not tax or audit advice.'
              : 'Generated from recorded income, expenses, budgets and goals in this workspace. For personal planning reference, not financial advice.'}
          </span>
        </footer>
      </article>

      <div className="no-print">
        <div className="hint" style={{ lineHeight: 1.6 }}>
          The statement updates whenever you change the month or record new figures. Use{' '}
          <b>Download CSV</b> for the summary, category breakdown, budget comparison, six-month trend and every
          transaction in the selected month — or <b>Print</b> to save a clean PDF copy.
        </div>
      </div>
    </>
  );
}
