import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Bot,
  Lightbulb,
  RefreshCw,
  Send,
  Sparkles,
  TrendingUp,
  UserRound,
} from 'lucide-react';
import { useApp } from '../lib/store.js';
import { post } from '../lib/api.js';
import { useInsights } from '../lib/useInsights.js';
import { modeLabel } from '../lib/constants.js';
import { inr, timeAgo } from '../lib/format.js';
import { insightIcon, severityTone } from '../lib/insightIcons.js';
import { Badge, Button, Card, EmptyState, PageHeader } from '../components/ui.jsx';

const SEVERITY_LABELS = {
  critical: 'Critical',
  warning: 'Warning',
  success: 'Positive',
  info: 'Info',
};

const SUGGESTIONS = {
  personal: [
    'Can I afford ₹2,000 on food this week?',
    'How much can I safely spend today?',
    'Where is most of my money going?',
    'How can I reduce my spending?',
  ],
  business: [
    'Who owes me the most right now?',
    'Can I afford ₹15,000 this month?',
    'What does my 30-day cash flow look like?',
    'How can I reduce operating expenses?',
  ],
};

function predictionsFor(mode, analysis, finance) {
  const predictions = analysis?.predictions || {};
  if (mode === 'business') {
    const projectedNet30 = predictions.projectedNet30 ?? finance?.predictions?.projectedNet30 ?? 0;
    return [
      {
        label: 'Next month revenue',
        value: inr(predictions.nextMonthRevenue),
        hint: 'Projected from this month’s pace and recent history',
        tone: 'positive',
      },
      {
        label: 'Next month expenses',
        value: inr(predictions.nextMonthExpenses),
        hint: 'Projected operating costs',
        tone: '',
      },
      {
        label: 'Next month net profit',
        value: inr(predictions.nextMonthProfit),
        hint: 'Projected revenue minus projected expenses',
        tone: Number(predictions.nextMonthProfit) < 0 ? 'negative' : 'positive',
      },
      {
        label: 'Projected net cash · 30 days',
        value: inr(projectedNet30),
        hint: 'This month’s net cash plus expected collections, less obligations',
        tone: Number(projectedNet30) < 0 ? 'negative' : 'positive',
      },
    ];
  }
  return [
    {
      label: 'Next month expenses',
      value: inr(predictions.nextMonthExpenses),
      hint: 'Projected from this month’s pace and recent months',
      tone: '',
    },
    {
      label: 'Next month income',
      value: inr(predictions.nextMonthIncome),
      hint: 'Planned income plus recent extra income',
      tone: 'positive',
    },
    {
      label: 'Expected savings next month',
      value: inr(predictions.expectedSavings),
      hint: 'Projected income minus projected expenses',
      tone: Number(predictions.expectedSavings) < 0 ? 'negative' : 'positive',
    },
    {
      label: 'Savings shortfall',
      value: inr(predictions.savingsShortfall),
      hint: 'Gap versus your monthly goal contributions',
      tone: Number(predictions.savingsShortfall) > 0 ? 'negative' : 'positive',
    },
  ];
}

export default function AiInsightsPage() {
  const { mode, workspace, toast, navigate } = useApp();
  const [version, setVersion] = useState(0);
  const [messages, setMessages] = useState([]);
  const [question, setQuestion] = useState('');
  const [asking, setAsking] = useState(false);
  const logRef = useRef(null);

  const isBusiness = mode === 'business';
  const finance = isBusiness ? workspace.business?.finance : workspace.personal?.finance;
  const { loading, analysis, error } = useInsights(mode, `${workspace.meta?.generatedAt || ''}:${version}`);
  const modelName = isBusiness ? 'business' : 'personal';

  useEffect(() => {
    const example = isBusiness
      ? '“Can I afford ₹15,000 this month?” or “Who owes me the most?”'
      : '“Can I afford ₹2,000 on food this week?” or “Why does my budget feel tight?”';
    setMessages([
      {
        id: 'welcome',
        role: 'assistant',
        text: `Hi! I'm FinSight AI. Tell me what's on your mind about your ${modelName} money in your own words — like ${example} I'll answer using the real numbers in this workspace and explain the reasoning in plain language.`,
        provider: 'rules',
      },
    ]);
    setQuestion('');
    setAsking(false);
  }, [mode, modelName, isBusiness]);

  useEffect(() => {
    const node = logRef.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [messages, asking]);

  const reload = () => setVersion(value => value + 1);

  const send = async text => {
    const trimmed = String(text ?? question).trim();
    if (asking) return;
    if (trimmed.length < 3) {
      toast('Ask a slightly longer question.', 'error');
      return;
    }
    const userMessage = { id: `u-${Date.now()}`, role: 'user', text: trimmed };
    const history = messages
      .filter(message => message.id !== 'welcome' && message.text)
      .slice(-12)
      .map(message => ({ role: message.role, text: message.text }));
    setMessages(previous => [...previous, userMessage]);
    setQuestion('');
    setAsking(true);
    try {
      const data = await post('/api/ai/ask', { mode, question: trimmed, history });
      setMessages(previous => [
        ...previous,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          text: data?.answer || 'I could not produce an answer for that question.',
          provider: data?.provider || 'rules',
        },
      ]);
    } catch (err) {
      const message = err?.message || 'The assistant could not answer right now.';
      toast(message, 'error');
      setMessages(previous => [
        ...previous,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          text: `Sorry — I couldn't answer that just now (${message}). Please try asking again in a moment.`,
          provider: 'rules',
        },
      ]);
    } finally {
      setAsking(false);
    }
  };

  const handleKeyDown = event => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      send();
    }
  };

  const predictions = predictionsFor(mode, analysis, finance);

  const aiRecommendations = (analysis?.aiRecommendations || []).map((body, index) => ({
    title: `AI recommendation ${index + 1}`,
    body,
    ai: true,
  }));
  const ruleRecommendations = (analysis?.recommendations || []).map(item => ({
    title: item.title,
    body: item.body,
    ai: false,
  }));
  const recommendations = [...aiRecommendations, ...ruleRecommendations].slice(0, 6);

  const isGemini = analysis?.provider === 'gemini';

  return (
    <div className="page">
      <PageHeader
        eyebrow={`${modeLabel(mode)} Mode${finance?.monthName ? ` · ${finance.monthName}` : ''}`}
        title="AI Insights"
        subtitle={
          isBusiness
            ? 'Plain-language observations on margins, dues and cash risk — computed from your business books and enhanced with AI when available.'
            : 'Plain-language observations on spending, budgets, savings pace and daily allowance — computed from your personal figures and enhanced with AI when available.'
        }
        actions={
          <Button variant="secondary" icon={RefreshCw} loading={loading} onClick={reload}>
            Refresh analysis
          </Button>
        }
      />

      {loading && !analysis ? (
        <div className="card card-pad stack">
          <div className="skeleton skeleton-line w-40" style={{ height: 16 }} />
          <div className="skeleton" style={{ height: 150 }} />
          <div className="skeleton skeleton-line w-80" />
          <div className="skeleton skeleton-line w-60" />
        </div>
      ) : error && !analysis ? (
        <Card className="card-pad">
          <EmptyState
            icon={AlertCircle}
            title="Unable to load your analysis"
            text={error}
            action={
              <Button size="sm" variant="soft" icon={RefreshCw} onClick={reload}>
                Try again
              </Button>
            }
          />
        </Card>
      ) : analysis ? (
        <>
          <section className="summary-hero" aria-label="AI executive summary">
            <div className="row-between" style={{ alignItems: 'flex-start' }}>
              <div className="eyebrow">
                <Sparkles size={13} /> {modeLabel(mode)} snapshot
              </div>
              <span className={`provider-pill${isGemini ? '' : ' rules'}`}>
                {isGemini ? <Sparkles size={12} /> : <TrendingUp size={12} />}
                {isGemini ? 'AI-assisted' : 'Built-in analysis'}
              </span>
            </div>
            <h2 className="summary-headline">{analysis.summary?.headline}</h2>
            <p className="summary-body">{analysis.summary?.body}</p>
            <div className="summary-foot">
              <span>Updated {analysis.generatedAt ? timeAgo(analysis.generatedAt) : 'just now'}</span>
              <span>·</span>
              <span>
                {isBusiness
                  ? 'Based on your latest invoices, bills and cash flow.'
                  : 'Based on your latest income, spending and budgets.'}
              </span>
            </div>
          </section>

          <Card className="card-pad">
            <div className="card-head">
              <div>
                <div className="card-title">Forward projections</div>
                <div className="card-sub">
                  Simple run-rate forecasts from your recorded figures — useful for planning, not a guarantee
                </div>
              </div>
              <Badge tone="primary">Live data</Badge>
            </div>
            <div className="mini-grid">
              {predictions.map(item => (
                <div className="mini-metric" key={item.label}>
                  <div className="mini-label">{item.label}</div>
                  <div className={`mini-value ${item.tone}`}>{item.value}</div>
                  <div className="hint">{item.hint}</div>
                </div>
              ))}
            </div>
          </Card>

          <div className="grid-main-side">
            <div className="stack">
              <div className="row-between">
                <div>
                  <h2 className="card-title" style={{ fontSize: 16 }}>Signals detected</h2>
                  <div className="card-sub">
                    {analysis.insights?.length || 0} observation{analysis.insights?.length === 1 ? '' : 's'} ranked by importance
                  </div>
                </div>
              </div>

              {analysis.insights?.length ? (
                analysis.insights.map(insight => {
                  const severity = insight.severity || 'info';
                  const Icon = insightIcon(insight.icon);
                  const hasPage = Boolean(insight.page);
                  return (
                    <article className={`insight-card ${severity}`} key={insight.id}>
                      <span className="insight-icon">
                        <Icon size={17} />
                      </span>
                      <div className="insight-main">
                        <div className="insight-head">
                          <div className="insight-title">{insight.title}</div>
                          <Badge tone={severityTone(severity)}>{SEVERITY_LABELS[severity] || 'Info'}</Badge>
                        </div>
                        {insight.metric ? <span className="insight-metric">{insight.metric}</span> : null}
                        <div className="insight-body">{insight.body}</div>
                        {insight.action ? (
                          <div className="insight-action">
                            <Lightbulb size={14} />
                            <span>{insight.action}</span>
                          </div>
                        ) : null}
                        <div className="insight-foot">
                          <Badge tone={severityTone(severity)}>{SEVERITY_LABELS[severity] || 'Info'}</Badge>
                          {hasPage ? (
                            <button
                              type="button"
                              className="card-link no-print"
                              onClick={() => navigate(`/${mode}/${insight.page}`)}
                            >
                              Open {insight.page} <ArrowRight size={13} />
                            </button>
                          ) : null}
                        </div>
                      </div>
                    </article>
                  );
                })
              ) : (
                <Card className="card-pad">
                  <EmptyState
                    size="sm"
                    icon={Lightbulb}
                    title="No signals yet"
                    text="As you add income, budgets, expenses or invoices, FinSight will surface observations and suggested next steps here."
                  />
                </Card>
              )}
            </div>

            <div className="stack">
              <Card className="card-pad">
                <div className="card-head">
                  <div>
                    <div className="card-title">Recommendations</div>
                    <div className="card-sub">Small, specific next steps based on your numbers</div>
                  </div>
                </div>
                {recommendations.length ? (
                  <div className="rec-list">
                    {recommendations.map((item, index) => (
                      <div className="rec-item" key={`${item.ai ? 'ai' : 'rules'}-${index}`}>
                        <span
                          className="rec-num"
                          style={
                            item.ai
                              ? { background: 'var(--violet-soft)', color: 'var(--violet-text)' }
                              : undefined
                          }
                        >
                          {index + 1}
                        </span>
                        <div style={{ minWidth: 0 }}>
                          <div className="rec-title">
                            {item.title}
                            {item.ai ? (
                              <span className="provider-pill" style={{ marginLeft: 7, padding: '2px 7px', fontSize: 10.5 }}>
                                AI
                              </span>
                            ) : null}
                          </div>
                          <div className="rec-body">{item.body}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <EmptyState
                    size="sm"
                    icon={Lightbulb}
                    title="No recommendations right now"
                    text="Nothing looks stretched or overdue. Keep recording transactions and FinSight will flag opportunities as they appear."
                  />
                )}
              </Card>

              <Card className="card-pad">
                <div className="card-head">
                  <div>
                    <div className="card-title">How this works</div>
                    <div className="card-sub">Transparent analysis, no black box</div>
                  </div>
                </div>
                <div className="stack-sm" style={{ gap: 10 }}>
                  <p className="soft" style={{ fontSize: 12.9, lineHeight: 1.55 }}>
                    Every insight is calculated from your totals, budgets, goals, invoices and bills. No number is
                    invented.
                  </p>
                  <p className="soft" style={{ fontSize: 12.9, lineHeight: 1.55 }}>
                    When AI assistance is available, FinSight uses it to polish the summary and add up to three
                    recommendations drawn only from those figures. Otherwise, insights come straight from FinSight&apos;s
                    built-in analysis.
                  </p>
                  <p className="hint" style={{ lineHeight: 1.55 }}>
                    Insights are educational observations, not tax, legal or investment advice. Double-check large
                    decisions against your own records.
                  </p>
                </div>
              </Card>
            </div>
          </div>
        </>
      ) : null}

      <Card className="card-pad">
        <div className="card-head">
          <div>
            <div className="card-title"><Bot size={17} /> Ask FinSight AI</div>
            <div className="card-sub">
              Ask about a purchase, a category, a goal or your cash flow in plain language.
            </div>
          </div>
          <Badge tone="violet"><Sparkles size={11} /> Finance assistant</Badge>
        </div>

        <div className="chat-log" ref={logRef} aria-live="polite">
          {messages.map(message => (
            <div className={`chat-msg ${message.role === 'user' ? 'user' : 'assistant'}`} key={message.id}>
              <span className="chat-avatar">
                {message.role === 'user' ? <UserRound size={15} /> : <Sparkles size={15} />}
              </span>
              <div style={{ minWidth: 0 }}>
                <div className="chat-bubble">{message.text}</div>
                {message.role === 'assistant' ? (
                  <div className="chat-meta">
                    <span>FinSight AI</span>
                    <span>·</span>
                    <span>{message.provider === 'gemini' ? 'AI-assisted' : 'Built-in'}</span>
                  </div>
                ) : null}
              </div>
            </div>
          ))}
          {asking ? (
            <div className="chat-msg assistant">
              <span className="chat-avatar"><Sparkles size={15} /></span>
              <div>
                <div className="chat-bubble">
                  <span className="typing" aria-label="FinSight AI is thinking">
                    <i /><i /><i />
                  </span>
                </div>
                <div className="chat-meta">Analysing your figures…</div>
              </div>
            </div>
          ) : null}
        </div>

        <div className="suggestions" style={{ marginTop: 12 }} aria-label="Suggested questions">
          {SUGGESTIONS[isBusiness ? 'business' : 'personal'].map(suggestion => (
            <button
              type="button"
              className="chip"
              key={suggestion}
              disabled={asking}
              onClick={() => send(suggestion)}
            >
              {suggestion}
            </button>
          ))}
        </div>

        <form
          className="chat-input-row"
          onSubmit={event => {
            event.preventDefault();
            send();
          }}
        >
          <textarea
            className="textarea"
            rows={1}
            maxLength={500}
            value={question}
            placeholder="Ask about your spending, budgets, receivables or cash flow…"
            aria-label="Ask FinSight AI a question"
            onChange={event => setQuestion(event.target.value)}
            onKeyDown={handleKeyDown}
          />
          <Button type="submit" icon={Send} loading={asking} disabled={!question.trim()}>
            Send
          </Button>
        </form>
        <div className="hint" style={{ marginTop: 8 }}>
          Answers use only your workspace figures. Press Enter to send, Shift+Enter for a new line. Guidance is
          educational — not tax, legal or investment advice.
        </div>
      </Card>
    </div>
  );
}
