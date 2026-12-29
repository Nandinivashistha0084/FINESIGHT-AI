import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  Inbox,
  Mail,
  RefreshCw,
  ShieldCheck,
  WifiOff,
  X,
} from 'lucide-react';
import { useApp } from '../lib/store.js';
import { get, patch, post } from '../lib/api.js';
import { useAction } from '../lib/useConfirm.js';
import {
  MAIL_DECISIONS,
  MAIL_STATUS,
  categoriesFor,
  modeLabel,
} from '../lib/constants.js';
import { formatDate, formatDateTime, inr } from '../lib/format.js';
import {
  Badge,
  Banner,
  Button,
  Card,
  EmptyState,
  Field,
  PageHeader,
  Segmented,
  Select,
  Toggle,
} from '../components/ui.jsx';
import { GmailDisconnectModal } from '../components/modals.jsx';
import { useConfirm } from '../lib/useConfirm.js';
import { ConfirmHost } from '../components/parts.jsx';

const DECISION_ICONS = {
  auto_imported: CheckCircle2,
  confirmed: CheckCircle2,
  needs_review: AlertTriangle,
  duplicate: Copy,
  ignored: Mail,
};

const mailStatus = value => MAIL_STATUS[value] || { label: value || 'Unclear', tone: 'neutral' };
const mailDecision = value => MAIL_DECISIONS[value] || { label: value || 'Processed', tone: 'neutral' };

/* --------------------------------------------------------------------------
   Review queue card
   -------------------------------------------------------------------------- */

function ReviewCard({ email, mode, invoiceRows, billRows }) {
  const { run, busyKey } = useAction();
  const suggested = email.suggestedMatch || null;
  const hasAmount = email.amount !== null && email.amount !== undefined && Number(email.amount) > 0;
  const canConfirm = hasAmount && ['success', 'received'].includes(email.statusLabel);

  const openInvoices = (invoiceRows || []).filter(row => Number(row.remainingAmount) > 0);
  const openBills = (billRows || []).filter(row => Number(row.remainingAmount) > 0);
  const canInvoice = mode === 'business' && openInvoices.length > 0 && email.txnType !== 'expense';
  const canBill = mode === 'business' && openBills.length > 0 && email.txnType !== 'income';

  const defaultType = (() => {
    if (canInvoice && suggested?.kind === 'invoice' && suggested.invoiceId && openInvoices.some(row => row.id === suggested.invoiceId)) return 'invoice';
    if (canBill && suggested?.kind === 'vendor_bill' && suggested.billId && openBills.some(row => row.id === suggested.billId)) return 'bill';
    return 'ledger';
  })();

  const [confirmType, setConfirmType] = useState(defaultType);
  const [invoiceId, setInvoiceId] = useState(() => {
    if (suggested?.kind === 'invoice' && suggested.invoiceId && openInvoices.some(row => row.id === suggested.invoiceId)) {
      return suggested.invoiceId;
    }
    return openInvoices[0]?.id || '';
  });
  const [billId, setBillId] = useState(() => {
    if (suggested?.kind === 'vendor_bill' && suggested.billId && openBills.some(row => row.id === suggested.billId)) {
      return suggested.billId;
    }
    return openBills[0]?.id || '';
  });

  const ledgerType = email.txnType === 'income' ? 'income' : 'expense';
  const categories = categoriesFor(mode, ledgerType);
  const [category, setCategory] = useState(() => {
    if (email.category && categories.some(item => item.name === email.category)) return email.category;
    return categories[0]?.name || '';
  });
  const effectiveCategory = categories.some(item => item.name === category) ? category : categories[0]?.name || '';

  const options = [];
  if (canInvoice) options.push({ value: 'invoice', label: 'Match invoice' });
  if (canBill) options.push({ value: 'bill', label: 'Match vendor bill' });
  if (canConfirm) options.push({ value: 'ledger', label: 'Ledger entry only' });
  const activeType = options.some(option => option.value === confirmType) ? confirmType : (options[0]?.value || 'ledger');

  const status = mailStatus(email.statusLabel);
  const selectedInvoice = openInvoices.find(row => row.id === invoiceId) || null;
  const selectedBill = openBills.find(row => row.id === billId) || null;

  const submitConfirm = () => {
    if (!canConfirm) return;
    const payload = { mode, action: 'confirm' };
    if (activeType === 'invoice') {
      if (!invoiceId) return;
      payload.invoiceId = invoiceId;
    } else if (activeType === 'bill') {
      if (!billId) return;
      payload.billId = billId;
    } else {
      payload.txnType = ledgerType;
      payload.category = effectiveCategory;
    }
    run(
      `confirm-${email.id}`,
      () => post(`/api/gmail/messages/${email.id}/resolve`, payload),
      {
        success: result => {
          const matched = result?.matchedDocument;
          if (matched?.number) {
            return `Payment confirmed and matched to ${matched.kind === 'invoice' ? 'invoice' : 'vendor bill'} ${matched.number}.`;
          }
          return 'Payment confirmed and recorded in your ledger.';
        },
      }
    );
  };

  const submitIgnore = () => {
    run(
      `ignore-${email.id}`,
      () => post(`/api/gmail/messages/${email.id}/resolve`, { mode, action: 'ignore' }),
      { success: 'Email ignored — no transaction was created.' }
    );
  };

  return (
    <article className="review-card">
      <div className="review-top">
        <div style={{ minWidth: 0 }}>
          <div className="review-subject">{email.subject || 'Untitled email'}</div>
          <div className="review-sender">
            {email.sender || 'Unknown sender'} · received {formatDateTime(email.receivedAt)}
          </div>
        </div>
        <div className="row-tight">
          <Badge tone={status.tone}>{status.label}</Badge>
          <Badge tone="warning">Needs review</Badge>
        </div>
      </div>

      <div className="fact-row">
        {hasAmount ? (
          <span className="fact">Amount <b>{inr(email.amount)}</b></span>
        ) : (
          <span className="fact">Amount <b>unclear</b></span>
        )}
        {email.merchant ? <span className="fact">Merchant <b>{email.merchant}</b></span> : null}
        {email.txnDate ? <span className="fact">Date <b>{formatDate(email.txnDate)}</b></span> : null}
        {email.paymentMethod ? <span className="fact">Method <b>{email.paymentMethod}</b></span> : null}
        {email.reference ? <span className="fact">Reference <b>{email.reference}</b></span> : null}
        {email.category ? <span className="fact">Suggested category <b>{email.category}</b></span> : null}
        {email.confidence !== null && email.confidence !== undefined ? (
          <span className="fact">Confidence <b>{email.confidence}%</b></span>
        ) : null}
      </div>

      {email.snippet ? <div className="review-snippet">{email.snippet}</div> : null}

      {email.reason ? (
        <div className="review-reason">
          <AlertTriangle size={14} />
          <span>{email.reason}</span>
        </div>
      ) : null}

      {suggested && (suggested.number || suggested.reason) ? (
        <div className="hint" style={{ lineHeight: 1.55 }}>
          {suggested.number ? (
            <>
              Possible match:{' '}
              <b>
                {suggested.kind === 'vendor_bill' ? 'Vendor bill' : 'Invoice'} {suggested.number}
              </b>
              {suggested.partyName ? ` · ${suggested.partyName}` : ''}
              {suggested.remainingAmount !== undefined && suggested.remainingAmount !== null
                ? ` · ${inr(suggested.remainingAmount)} outstanding`
                : ''}
              {suggested.reason ? ` — ${suggested.reason}` : ''}. Nothing is marked paid until you confirm below.
            </>
          ) : (
            suggested.reason
          )}
        </div>
      ) : null}

      {!canConfirm ? (
        <Banner tone="info">
          This email cannot be confirmed as a transaction because it has no reliable amount or is not a confirmed payment.
          Choose Ignore to remove it from the review queue — no money movement will be recorded.
        </Banner>
      ) : (
        <>
          {options.length > 1 ? (
            <div>
              <div className="detail-label">How should this payment be recorded?</div>
              <Segmented
                options={options}
                value={activeType}
                onChange={setConfirmType}
                ariaLabel="Choose how to record this email payment"
              />
            </div>
          ) : null}

          {activeType === 'invoice' ? (
            <div className="review-form">
              <Field label="Match to an open invoice" htmlFor={`review-invoice-${email.id}`}>
                <Select
                  id={`review-invoice-${email.id}`}
                  value={invoiceId}
                  onChange={event => setInvoiceId(event.target.value)}
                >
                  {openInvoices.map(row => (
                    <option key={row.id} value={row.id}>
                      {row.invoiceNumber} · {row.clientName} · {inr(row.remainingAmount)} due
                    </option>
                  ))}
                </Select>
              </Field>
              <div className="hint" style={{ lineHeight: 1.55 }}>
                {selectedInvoice ? (
                  <>
                    Records {hasAmount ? inr(Math.min(Number(email.amount), Number(selectedInvoice.remainingAmount))) : 'the payment'} against{' '}
                    {selectedInvoice.invoiceNumber}. If the email amount exceeds the balance, only the outstanding balance
                    settles and the remainder is added to the ledger.
                  </>
                ) : (
                  'Choose the invoice this payment settles.'
                )}
              </div>
            </div>
          ) : null}

          {activeType === 'bill' ? (
            <div className="review-form">
              <Field label="Match to an open vendor bill" htmlFor={`review-bill-${email.id}`}>
                <Select
                  id={`review-bill-${email.id}`}
                  value={billId}
                  onChange={event => setBillId(event.target.value)}
                >
                  {openBills.map(row => (
                    <option key={row.id} value={row.id}>
                      {row.billNumber} · {row.vendorName} · {inr(row.remainingAmount)} due
                    </option>
                  ))}
                </Select>
              </Field>
              <div className="hint" style={{ lineHeight: 1.55 }}>
                {selectedBill ? (
                  <>
                    Records a payment of {hasAmount ? inr(Math.min(Number(email.amount), Number(selectedBill.remainingAmount))) : 'the amount'} against{' '}
                    {selectedBill.billNumber}. Your payable balance reduces only after you confirm.
                  </>
                ) : (
                  'Choose the vendor bill this payment settles.'
                )}
              </div>
            </div>
          ) : null}

          {activeType === 'ledger' ? (
            <div className="review-form">
              <Field
                label={`Category for this ${ledgerType === 'income' ? 'income' : 'expense'} entry`}
                htmlFor={`review-category-${email.id}`}
              >
                <Select
                  id={`review-category-${email.id}`}
                  value={effectiveCategory}
                  onChange={event => setCategory(event.target.value)}
                >
                  {categories.map(item => (
                    <option key={item.name} value={item.name}>{item.name}</option>
                  ))}
                </Select>
              </Field>
              <div className="hint" style={{ lineHeight: 1.55 }}>
                Adds {hasAmount ? inr(email.amount) : 'the amount'} as a manual ledger {ledgerType === 'income' ? 'inflow' : 'outflow'}.
                No invoice or vendor bill will be changed.
              </div>
            </div>
          ) : null}
        </>
      )}

      <div className="review-actions">
        {canConfirm ? (
          <Button
            icon={Check}
            loading={busyKey === `confirm-${email.id}`}
            disabled={Boolean(busyKey) || (activeType === 'invoice' ? !invoiceId : activeType === 'bill' ? !billId : !effectiveCategory)}
            onClick={submitConfirm}
          >
            Confirm &amp; import
          </Button>
        ) : null}
        <Button
          variant="secondary"
          icon={X}
          loading={busyKey === `ignore-${email.id}`}
          disabled={Boolean(busyKey)}
          onClick={submitIgnore}
        >
          Ignore
        </Button>
        <span className="hint">Nothing is auto-settled from review — your click decides.</span>
      </div>
    </article>
  );
}

/* --------------------------------------------------------------------------
   Gmail Sync page
   -------------------------------------------------------------------------- */

export default function GmailSyncPage() {
  const { mode, workspace, toast } = useApp();
  const [summary, setSummary] = useState(null);
  const [connecting, setConnecting] = useState(false);
  const [confirmType, setConfirmType] = useState(null);
  const [filter, setFilter] = useState('all');
  const [expandedId, setExpandedId] = useState(null);
  const { run, busyKey } = useAction();
  const dialog = useConfirm();

  const gmail = workspace.gmail || {};
  const emails = workspace.mailMessages || [];
  const finance = workspace.business?.finance;
  const isBusiness = mode === 'business';
  const demoEnabled = gmail.demoMailboxEnabled !== false && workspace.meta?.demoMailboxEnabled !== false;
  const demoAvailable = demoEnabled && gmail.demoAvailable !== false && workspace.meta?.demoMailboxAvailable !== false;
  const gmailScopeOk = String(gmail.scope || '').split(/\s+/).includes('https://www.googleapis.com/auth/gmail.readonly');
  const needsGmailPermission = Boolean(gmail.connected) && !gmailScopeOk;

  useEffect(() => {
    setSummary(null);
    setExpandedId(null);
    setFilter('all');
    setConnecting(false);
    setConfirmType(null);
  }, [mode]);

  const connectGmail = async () => {
    if (connecting) return;
    setConnecting(true);
    try {
      const data = await get(`/api/gmail/connect?mode=${encodeURIComponent(mode)}`);
      if (!data?.url) throw new Error('The server did not return a Google authorization URL.');
      window.location.assign(data.url);
    } catch (error) {
      toast(error?.message || 'Unable to start Gmail connection.', 'error');
      setConnecting(false);
    }
  };

  const syncNow = () => run(
    'sync',
    async () => {
      const result = await post('/api/gmail/sync', { mode });
      setSummary({ kind: 'live', ...result.summary });
      return result;
    },
    {
      success: result => {
        const stats = result?.summary || {};
        if (!stats.processed && stats.alreadyProcessed) {
          return `No new emails — ${stats.alreadyProcessed} message(s) were already processed.`;
        }
        return `Gmail sync finished: ${stats.autoImported || 0} auto-imported, ${stats.needsReview || 0} need review, ${stats.ignored || 0} ignored, ${stats.duplicates || 0} duplicate(s) skipped.`;
      },
    }
  );

  const runDemo = () => run(
    'demo',
    async () => {
      const result = await post('/api/gmail/demo-sync', { mode });
      setSummary({ kind: 'demo', ...result.summary });
      return result;
    },
    {
      success: result => {
        const stats = result?.summary || {};
        if (!stats.processed && stats.alreadyProcessed) {
          return `Sample mailbox already processed — ${stats.alreadyProcessed} email(s) were seen before, so nothing new was imported.`;
        }
        return `Sample mailbox processed: ${stats.autoImported || 0} auto-imported, ${stats.needsReview || 0} need review, ${stats.ignored || 0} ignored, ${stats.duplicates || 0} duplicate(s) skipped.`;
      },
    }
  );

  const toggleAutoSync = next => run(
    'auto-sync',
    async () => {
      await patch('/api/gmail/auto-sync', { mode, autoSync: next });
      return next;
    },
    {
      success: enabled => (enabled
        ? 'Auto-sync enabled. FinSight will check Gmail periodically in the background.'
        : 'Auto-sync disabled. You can still sync manually at any time.'),
    }
  );

  const disconnect = () => {
    setConfirmType({
      title: 'Disconnect Gmail?',
      message: 'Remove the Gmail connection for this workspace, or choose what to delete.',
    });
  };

  const reviewQueue = emails.filter(email => email.decision === 'needs_review');
  const otherEmails = emails.filter(email => email.decision !== 'needs_review');

  const decisionCounts = emails.reduce((counts, email) => {
    counts[email.decision] = (counts[email.decision] || 0) + 1;
    return counts;
  }, {});
  const decisionOptions = [
    { value: 'all', label: 'All', count: emails.length },
    ...Object.keys(MAIL_DECISIONS).map(key => ({
      value: key,
      label: MAIL_DECISIONS[key].label,
      count: decisionCounts[key] || 0,
    })),
  ];
  const visibleEmails = filter === 'all' ? emails : emails.filter(email => email.decision === filter);

  return (
    <div className="page">
      <PageHeader
        eyebrow={`${modeLabel(mode)} Mode · Gmail`}
        title="Gmail Sync"
        subtitle={
          isBusiness
            ? demoEnabled
              ? 'Connect a real Gmail account or load the sample business mailbox. Payment alerts are extracted into facts, matched to invoices and vendor bills for your review, and never auto-settle documents.'
              : 'Connect a real Gmail account. Payment alerts are extracted into facts, matched to invoices and vendor bills for your review, and never auto-settle documents.'
            : demoEnabled
              ? 'Connect a real Gmail account or load the sample personal mailbox. Bank alerts and receipts become ledger transactions, with unclear items waiting in a review queue instead of being guessed.'
              : 'Connect a real Gmail account. Bank alerts and receipts become ledger transactions, with unclear items waiting in a review queue instead of being guessed.'
        }
      />

      <div
        className="gmail-status-grid"
        style={demoEnabled ? undefined : { gridTemplateColumns: 'minmax(0, 1fr)' }}
      >
        <Card className="card-pad">
          <div className="card-head">
            <div>
              <div className="card-title"><Mail size={17} /> Real Gmail connection</div>
              <div className="card-sub">Read-only access · encrypted refresh tokens · one connection per workspace</div>
            </div>
            <Badge tone={needsGmailPermission ? 'warning' : gmail.connected ? 'success' : 'neutral'} dot>
              {needsGmailPermission ? 'Permission missing' : gmail.connected ? 'Connected' : 'Not connected'}
            </Badge>
          </div>

          {gmail.connected ? (
            <div className="stack-sm">
              <div className="status-line">
                <span className="legend-dot" style={{ background: 'var(--success)' }} />
                Signed in as <b>{gmail.email || 'your Gmail account'}</b>
              </div>

              {needsGmailPermission ? (
                <Banner tone="warning">
                  Gmail read permission is missing, so FinSight cannot read emails yet. Click <b>Reconnect Gmail</b> and tick the Gmail checkbox ("View your email messages and settings") on Google's consent screen before clicking Continue.
                </Banner>
              ) : null}

              <div className="detail-grid">
                <div>
                  <div className="detail-label">Connected since</div>
                  <div className="detail-value">{gmail.connectedAt ? formatDateTime(gmail.connectedAt) : '—'}</div>
                </div>
                <div>
                  <div className="detail-label">Last live sync</div>
                  <div className="detail-value">
                    {gmail.lastSyncAt ? formatDateTime(gmail.lastSyncAt) : 'Not synced yet'}
                  </div>
                </div>
                <div>
                  <div className="detail-label">Real-time updates</div>
                  <div className="detail-value">
                    {gmail.watchExpiration
                      ? 'Active'
                      : gmail.pubsubConfigured
                        ? 'Not registered yet'
                        : 'Periodic checks'}
                  </div>
                </div>
                <div>
                  <div className="detail-label">Workspace</div>
                  <div className="detail-value">{modeLabel(mode)} Mode only</div>
                </div>
              </div>

              {gmail.lastError && !needsGmailPermission ? (
                <Banner tone="warning">Last sync reported: {gmail.lastError}</Banner>
              ) : null}

              <div className="toggle-row" style={{ marginTop: 2 }}>
                <div className="toggle-info">
                  <div className="toggle-title">Automatic background sync</div>
                  <div className="toggle-desc">
                    {gmail.pubsubConfigured
                      ? 'When on, FinSight checks Gmail periodically and imports new payment emails as they arrive.'
                      : 'When on, FinSight checks Gmail periodically in the background.'}
                  </div>
                </div>
                <Toggle
                  checked={Boolean(gmail.autoSync)}
                  disabled={Boolean(busyKey)}
                  onChange={next => {
                    if (next !== Boolean(gmail.autoSync)) toggleAutoSync(next);
                  }}
                  label="Toggle automatic Gmail sync"
                />
              </div>

              {gmailScopeOk ? (
                <div className="hint" style={{ display: 'flex', alignItems: 'center', gap: 6, lineHeight: 1.55 }}>
                  <ShieldCheck size={14} /> Read-only Gmail access — FinSight can read payment-related emails and can never send, delete or modify them.
                </div>
              ) : null}
            </div>
          ) : (
            <div className="stack-sm">
              <p className="soft" style={{ fontSize: 13.3, lineHeight: 1.6 }}>
                Sign in with Google to let FinSight read recent payment-related emails from your inbox. FinSight stores
                only extracted facts — amount, date, merchant, reference, category and a short snippet — never your
                whole mailbox. Each workspace connects separately.
              </p>
              {!gmail.configured ? (
                <Banner tone="warning">
                  Gmail sync is temporarily unavailable.{' '}
                  {demoEnabled
                    ? 'You can still explore the full mailbox workflow with the sample mailbox in the meantime.'
                    : 'Please try again shortly.'}
                </Banner>
              ) : null}
              {import.meta.env.DEV ? (
                <div className="hint" style={{ lineHeight: 1.55, overflowWrap: 'anywhere' }}>
                  Authorized redirect URI for Google Cloud Console: <code>{gmail.redirectUri || '—'}</code>
                </div>
              ) : null}
              {gmail.lastError ? (
                <Banner tone="warning">Last connection error: {gmail.lastError}</Banner>
              ) : null}
            </div>
          )}

          <div className="review-actions" style={{ marginTop: 14 }}>
            {gmail.connected ? (
              <>
                {needsGmailPermission ? (
                  <Button
                    icon={Mail}
                    loading={connecting}
                    disabled={!gmail.configured || connecting}
                    onClick={connectGmail}
                  >
                    Reconnect Gmail
                  </Button>
                ) : (
                  <Button
                    icon={RefreshCw}
                    loading={busyKey === 'sync'}
                    disabled={Boolean(busyKey) || !gmail.configured}
                    onClick={syncNow}
                  >
                    Sync now
                  </Button>
                )}
                <Button
                  variant="secondary"
                  icon={WifiOff}
                  disabled={Boolean(busyKey)}
                  onClick={disconnect}
                >
                  Disconnect
                </Button>
              </>
            ) : (
              <Button
                icon={Mail}
                loading={connecting}
                disabled={!gmail.configured || connecting}
                onClick={connectGmail}
              >
                Connect Gmail
              </Button>
            )}
          </div>
          {!gmail.connected && !gmail.configured ? (
            <div className="hint" style={{ marginTop: 8 }}>
              The Connect button activates automatically once server credentials are present.
            </div>
          ) : null}
        </Card>

        {demoEnabled ? (
        <Card className="card-pad">
          <div className="card-head">
            <div>
              <div className="card-title"><Inbox size={17} /> Sample mailbox</div>
              <div className="card-sub">Demonstrate every Gmail rule without a Google account</div>
            </div>
            <Badge tone="info">Works offline</Badge>
          </div>

          <div className="stack-sm">
            <p className="soft" style={{ fontSize: 13.3, lineHeight: 1.6 }}>
              Loads a realistic set of {isBusiness ? 'business' : 'personal'} payment alert emails for this workspace:
              successful payments, an unclear email with no reliable amount, ignored payment states (failed, pending,
              request or invoice document), an unrelated message and a likely duplicate.
              {isBusiness
                ? ' When open invoices or vendor bills exist, matching payment emails wait in the review queue instead of being auto-settled.'
                : ' Confirmed payment alerts with clear amounts are auto-imported and duplicates are skipped.'}
            </p>
            <div className="fact-row">
              <span className="fact">Bank alerts</span>
              <span className="fact">UPI &amp; card payments</span>
              <span className="fact">Ignored states</span>
              <span className="fact">Duplicate detection</span>
              {isBusiness ? <span className="fact">Invoice &amp; bill matching</span> : null}
            </div>
            <div className="review-actions">
              <Button
                icon={Inbox}
                loading={busyKey === 'demo'}
                disabled={Boolean(busyKey) || !demoAvailable}
                onClick={runDemo}
              >
                {summary?.kind === 'demo' ? 'Run sample mailbox again' : 'Load sample mailbox'}
              </Button>
            </div>
            <div className="hint" style={{ lineHeight: 1.55 }}>
              Sample messages carry provider <code>demo</code> and are processed once by message ID. Running it again is
              safe: already-seen emails are counted as already processed and never double-imported.
            </div>
          </div>
        </Card>
        ) : null}
      </div>

      {summary ? (
        <Card className="card-pad">
          <div className="card-head">
            <div>
              <div className="card-title">
                {summary.kind === 'demo' ? 'Last sample mailbox run' : 'Last live Gmail sync'}
              </div>
              <div className="card-sub">
                {summary.fetched ?? 0} email{(summary.fetched ?? 0) === 1 ? '' : 's'} fetched · {summary.processed ?? 0} newly
                processed
                {summary.alreadyProcessed ? ` · ${summary.alreadyProcessed} already processed earlier` : ''}
              </div>
            </div>
            <Badge tone={(summary.needsReview || 0) > 0 ? 'warning' : 'success'}>
              {(summary.needsReview || 0) > 0 ? `${summary.needsReview} need review` : 'All clear'}
            </Badge>
          </div>

          <div className="sync-summary">
            <div className="summary-cell">
              <div className="v">{summary.processed ?? 0}</div>
              <div className="k">Processed</div>
            </div>
            <div className="summary-cell good">
              <div className="v">{summary.autoImported ?? 0}</div>
              <div className="k">Auto-imported</div>
            </div>
            <div className="summary-cell warn">
              <div className="v">{summary.needsReview ?? 0}</div>
              <div className="k">Needs review</div>
            </div>
            <div className="summary-cell">
              <div className="v">{summary.ignored ?? 0}</div>
              <div className="k">Ignored</div>
            </div>
            <div className="summary-cell">
              <div className="v">{summary.duplicates ?? 0}</div>
              <div className="k">Duplicates skipped</div>
            </div>
            <div className="summary-cell">
              <div className="v">{summary.skippedUnrelated ?? 0}</div>
              <div className="k">Unrelated skipped</div>
            </div>
          </div>

          {Array.isArray(summary.imported) && summary.imported.length > 0 ? (
            <div style={{ marginTop: 14 }}>
              <div className="detail-label">Auto-imported in this run</div>
              <div className="fact-row" style={{ marginTop: 6 }}>
                {summary.imported.slice(0, 12).map(item => (
                  <span className="fact" key={item.id}>
                    {item.type === 'income' ? '+' : '−'}{inr(item.amount)} · {item.merchant || item.category}
                    <b>{item.category}</b>
                  </span>
                ))}
                {summary.imported.length > 12 ? (
                  <span className="fact">+{summary.imported.length - 12} more</span>
                ) : null}
              </div>
            </div>
          ) : null}

          <div className="hint" style={{ marginTop: 12, lineHeight: 1.6 }}>
            {summary.provider === 'demo'
              ? 'Sample mailbox emails use the demo provider and are stored separately from real Gmail tokens. The same parser, status rules and duplicate detector run as for live mail.'
              : 'Live sync fetches only recent payment-related emails using read-only Gmail access and stores extracted facts, not full messages.'}{' '}
            {(summary.needsReview || 0) > 0
              ? 'Review the queue below to confirm or ignore each unclear item.'
              : 'Nothing is waiting for review from this run.'}
          </div>
        </Card>
      ) : null}

      <Card className="card-pad">
        <div className="card-head">
          <div>
            <div className="card-title">
              <ShieldCheck size={17} /> Review queue
              {reviewQueue.length > 0 ? (
                <Badge tone="warning" className="badge-lg">{reviewQueue.length} waiting</Badge>
              ) : null}
            </div>
            <div className="card-sub">
              Emails that look like confirmed payments but need your decision — matching a document or choosing a category
              before anything is recorded
            </div>
          </div>
        </div>

        {reviewQueue.length === 0 ? (
          <EmptyState
            size="sm"
            icon={CheckCircle2}
            title="Nothing needs review"
            text={
              emails.length === 0
                ? demoEnabled
                  ? 'Load the sample mailbox or connect Gmail and sync. Emails with unclear amounts, missing direction or possible invoice/bill matches will wait here for your confirmation.'
                  : 'Connect Gmail and sync. Emails with unclear amounts, missing direction or possible invoice/bill matches will wait here for your confirmation.'
                : 'Every processed email has either been imported automatically, confirmed by you, ignored or skipped as a duplicate.'
            }
          />
        ) : (
          <div className="stack">
            {reviewQueue.map(email => (
              <ReviewCard
                key={email.id}
                email={email}
                mode={mode}
                invoiceRows={isBusiness ? finance?.invoiceRows || [] : []}
                billRows={isBusiness ? finance?.billRows || [] : []}
              />
            ))}
          </div>
        )}
      </Card>

      <Card className="card-pad">
        <div className="card-head">
          <div>
            <div className="card-title"><Inbox size={17} /> Mailbox activity</div>
            <div className="card-sub">
              {emails.length === 0
                ? 'No emails processed for this workspace yet'
                : `${emails.length} processed email${emails.length === 1 ? '' : 's'} · ${reviewQueue.length} awaiting review`}
            </div>
          </div>
        </div>

        {emails.length === 0 ? (
          <EmptyState
            size="sm"
            icon={Mail}
            title="Mailbox activity is empty"
            text={demoEnabled
              ? 'Processed emails are listed here with the decision FinSight made, the parsed facts, and the reason. Connect Gmail or load the sample mailbox to get started.'
              : 'Processed emails are listed here with the decision FinSight made, the parsed facts, and the reason. Connect Gmail and sync to get started.'}
          />
        ) : (
          <>
            <div className="filter-bar">
              <Segmented
                options={decisionOptions}
                value={filter}
                onChange={setFilter}
                ariaLabel="Filter mailbox activity by decision"
              />
            </div>

            {visibleEmails.length === 0 ? (
              <EmptyState
                size="sm"
                icon={Mail}
                title={`No ${mailDecision(filter).label.toLowerCase()} emails`}
                text="Switch the filter back to All to see every processed email in this workspace."
                action={
                  <Button size="sm" variant="soft" onClick={() => setFilter('all')}>
                    Show all emails
                  </Button>
                }
              />
            ) : (
              <div>
                {visibleEmails.map(email => {
                  const expanded = expandedId === email.id;
                  const decision = mailDecision(email.decision);
                  const status = mailStatus(email.statusLabel);
                  const DecisionIcon = DECISION_ICONS[email.decision] || Mail;
                  return (
                    <div className="mail-item" key={email.id}>
                      <button
                        type="button"
                        className="mail-head"
                        aria-expanded={expanded}
                        onClick={() => setExpandedId(previous => (previous === email.id ? null : email.id))}
                      >
                        <span className={`mail-dot ${email.decision}`}>
                          <DecisionIcon size={16} />
                        </span>
                        <span className="mail-main">
                          <span className="mail-subject" style={{ display: 'block' }}>{email.subject || 'Untitled email'}</span>
                          <span className="mail-meta">
                            <span>{email.sender || 'Unknown sender'}</span>
                            <span>·</span>
                            <span>{formatDateTime(email.receivedAt)}</span>
                            <span>·</span>
                            <Badge tone={decision.tone}>{decision.label}</Badge>
                            <Badge tone={status.tone}>{status.label}</Badge>
                          </span>
                        </span>
                        <span className="mail-side">
                          <span className="mail-amount">
                            {email.amount !== null && email.amount !== undefined ? inr(email.amount) : 'Amount unclear'}
                          </span>
                          <span className="hint">{email.provider === 'demo' ? 'Sample mailbox' : 'Gmail'}</span>
                        </span>
                        <span style={{ color: 'var(--text-3)', flexShrink: 0, marginTop: 8 }}>
                          {expanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                        </span>
                      </button>

                      {expanded ? (
                        <div className="mail-body">
                          {email.snippet ? <div className="mail-snippet-text">{email.snippet}</div> : null}
                          <div className="fact-row">
                            <span className="fact">
                              Transaction type <b>{email.txnType === 'income' ? 'Income' : email.txnType === 'expense' ? 'Expense' : 'Unclear'}</b>
                            </span>
                            <span className="fact">
                              Amount <b>{email.amount !== null && email.amount !== undefined ? inr(email.amount) : 'Not extracted'}</b>
                            </span>
                            {email.txnDate ? <span className="fact">Transaction date <b>{formatDate(email.txnDate)}</b></span> : null}
                            {email.merchant ? <span className="fact">Merchant <b>{email.merchant}</b></span> : null}
                            {email.paymentMethod ? <span className="fact">Method <b>{email.paymentMethod}</b></span> : null}
                            {email.reference ? <span className="fact">Reference <b>{email.reference}</b></span> : null}
                            {email.category ? <span className="fact">Category <b>{email.category}</b></span> : null}
                            {email.confidence !== null && email.confidence !== undefined ? (
                              <span className="fact">Confidence <b>{email.confidence}%</b></span>
                            ) : null}
                            <span className="fact">Provider <b>{email.provider === 'demo' ? 'Sample mailbox' : 'Gmail'}</b></span>
                          </div>
                          {email.reason ? (
                            <div className="hint" style={{ lineHeight: 1.55, color: 'var(--text-2)' }}>
                              <b>Why:</b> {email.reason}
                            </div>
                          ) : null}
                          {email.decision === 'needs_review' ? (
                            <div className="review-actions">
                              <Button
                                size="sm"
                                variant="soft"
                                icon={AlertTriangle}
                                onClick={() => {
                                  setExpandedId(null);
                                  window.scrollTo({ top: 0, behavior: 'smooth' });
                                }}
                              >
                                Open review queue above
                              </Button>
                            </div>
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            )}

            <div className="hint" style={{ marginTop: 14, lineHeight: 1.6 }}>
              FinSight imports only emails that clearly describe a successful or received payment. Failed, pending,
              initiated, request and invoice-document emails are ignored — an invoice is a request for payment, not proof
              that money moved. {otherEmails.length > 0 ? `${otherEmails.length} email${otherEmails.length === 1 ? '' : 's'} have already been decided in this workspace.` : ''}
            </div>
          </>
        )}
      </Card>

      <ConfirmHost dialog={dialog} />

      {confirmType ? (
        <GmailDisconnectModal gmail={gmail} onClose={() => setConfirmType(null)} />
      ) : null}
    </div>
  );
}
