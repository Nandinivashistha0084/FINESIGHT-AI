import test from 'node:test';
import assert from 'node:assert/strict';
import { computePersonalFinance } from '../server/finance/personal.js';
import { computeBusinessFinance } from '../server/finance/business.js';
import { generateInsights } from '../server/finance/analysis.js';
import {
  answerFinancialQuestion,
  categoriseWithAI,
  cleanGeminiKey,
  generateAiAnalysis,
  isGeminiConfigured,
} from '../server/services/aiService.js';

const TODAY = '2026-12-21';

function personalFixture() {
  return computePersonalFinance({
    today: TODAY,
    incomeSources: [{ id: 'i1', name: 'Salary', category: 'Salary', amount: 50000, creditDay: 1, createdAt: '2026-11-01' }],
    budgets: [
      { id: 'b1', category: 'Rent', monthlyLimit: 15000, isFixed: true },
      { id: 'b2', category: 'Food & Dining', monthlyLimit: 5000, isFixed: false },
    ],
    goals: [
      { id: 'g1', name: 'Emergency Fund', targetAmount: 100000, savedAmount: 10000, monthlyContribution: 2000, targetDate: '2027-12-31' },
    ],
    bills: [{ id: 'bill1', name: 'Electricity Bill', amount: 1500, nextDueDate: '2026-12-23' }],
    transactions: [
      { id: 't1', type: 'expense', amount: 6000, category: 'Food & Dining', description: 'Catering order', date: '2026-12-21', paymentMethod: 'UPI' },
      { id: 't2', type: 'expense', amount: 5000, category: 'Shopping', description: 'Headphones', date: '2026-12-10', paymentMethod: 'Credit Card' },
      { id: 't3', type: 'expense', amount: 4000, category: 'Shopping', description: 'Shoes', date: '2026-12-11', paymentMethod: 'UPI' },
      { id: 't4', type: 'expense', amount: 4500, category: 'Shopping', description: 'Jacket', date: '2026-12-12', paymentMethod: 'UPI' },
    ],
  });
}

function businessFixture() {
  return computeBusinessFinance({
    today: '2026-12-31',
    clients: [{ id: 'c1', name: 'Orbit Labs', email: 'accounts@orbitlabs.example' }],
    vendors: [{ id: 'v1', name: 'TechSupply Co' }],
    invoices: [
      { id: 'inv1', clientId: 'c1', invoiceNumber: 'INV-2026-101', amount: 10000, issueDate: '2026-11-25', dueDate: '2026-12-10' },
    ],
    vendorBills: [
      { id: 'bill1', vendorId: 'v1', billNumber: 'BILL-2026-101', category: 'Inventory', amount: 5000, issueDate: '2026-12-01', dueDate: '2026-12-20' },
    ],
    recurringBills: [
      { id: 'r1', name: 'Warehouse Rent', amount: 9000, nextDueDate: '2027-01-05', category: 'Rent', autoPay: false },
    ],
    advances: [
      {
        id: 'a1', direction: 'received', partyType: 'client', partyId: 'c1', amount: 4000,
        allocatedAmount: 0, remainingAmount: 4000, linkedInvoiceId: null, linkedBillId: null,
        status: 'open', paymentDate: '2026-12-28', method: 'UPI',
      },
    ],
    budgets: [{ id: 'b1', category: 'Marketing', monthlyLimit: 1000 }],
    transactions: [
      { type: 'income', amount: 2000, category: 'Client Payments', date: '2026-12-02' },
      { type: 'expense', amount: 3000, category: 'Marketing', date: '2026-12-03' },
    ],
  });
}

test('empty personal workspace gets a single welcome insight and zero predictions', () => {
  const finance = computePersonalFinance({ today: TODAY });
  const result = generateInsights({ mode: 'personal', finance });
  assert.equal(result.provider, 'rules');
  assert.equal(result.insights.length, 1);
  assert.equal(result.insights[0].id, 'welcome');
  assert.equal(result.insights[0].severity, 'info');
  assert.equal(result.insights[0].page, 'income');
  assert.ok(result.insights[0].title.length > 10);
  assert.ok(result.insights[0].body.length > 30);
  assert.equal(result.recommendations.length, 1);
  assert.equal(result.recommendations[0].title, result.insights[0].title);
  assert.equal(result.predictions.nextMonthExpenses, 0);
  assert.ok(typeof result.summary.headline === 'string' && result.summary.headline.length > 10);
  assert.ok(typeof result.summary.body === 'string' && result.summary.body.length > 10);
});

test('empty business workspace gets a welcome insight and no fake metrics', () => {
  const finance = computeBusinessFinance({ today: '2026-12-31' });
  const result = generateInsights({ mode: 'business', finance });
  assert.equal(result.insights.length, 1);
  assert.equal(result.insights[0].id, 'welcome-business');
  assert.equal(result.insights[0].page, 'clients');
  assert.equal(result.recommendations.length, 1);
  assert.equal(result.predictions.projectedNet30, 0);
});

test('personal insights surface exceeded budgets, daily limit, falling-behind goals and due bills', () => {
  const finance = personalFixture();
  const result = generateInsights({
    mode: 'personal',
    finance,
    transactions: finance.transactions,
    budgets: finance.budgets,
    goals: finance.goals,
    bills: finance.bills,
  });
  const byId = Object.fromEntries(result.insights.map(item => [item.id, item]));

  assert.equal(byId['budget-Food & Dining'].severity, 'critical');
  assert.match(byId['budget-Food & Dining'].title, /Food & Dining budget is over/);
  assert.equal(byId['budget-Food & Dining'].page, 'budgets');

  assert.equal(byId['daily-limit'].severity, 'warning');
  assert.equal(byId['daily-limit'].page, 'daily');

  assert.equal(byId['goal-behind-g1'].severity, 'warning');
  assert.equal(byId['goal-behind-g1'].page, 'goals');

  assert.equal(byId['upcoming-bills'].severity, 'info');
  assert.match(byId['upcoming-bills'].body, /Electricity Bill/);

  assert.ok(byId['expense-forecast']);
  assert.equal(byId['unusual-t4'], undefined, 'a 4,500 jacket against a 4,500 average is not unusual');
  // Severity ordering: critical insights come first.
  assert.equal(result.insights[0].severity, 'critical');
  assert.ok(result.insights.every(item => item.id && item.title && item.body && item.severity && item.icon));
  assert.ok(result.recommendations.length >= 1 && result.recommendations.length <= 4);
  assert.ok(result.recommendations.every(item => item.title && item.body));
  assert.match(result.summary.headline, /cash-flow positive/);
  assert.match(result.summary.body, /income/);
  assert.equal(result.predictions.nextMonthExpenses > 0, true);
});

test('personal insights flag an unusually large flexible transaction in a category', () => {
  const transactions = [
    { id: 'u1', type: 'expense', amount: 300, category: 'Food & Dining', description: 'Tea', date: '2026-12-05' },
    { id: 'u2', type: 'expense', amount: 200, category: 'Food & Dining', description: 'Snacks', date: '2026-12-08' },
    { id: 'u3', type: 'expense', amount: 3000, category: 'Food & Dining', description: 'Party dinner', date: '2026-12-12' },
  ];
  const finance = computePersonalFinance({ today: TODAY, transactions });
  const result = generateInsights({ mode: 'personal', finance, transactions });
  const unusual = result.insights.find(item => item.id === 'unusual-u3');
  assert.ok(unusual, 'outlier transaction produces an insight');
  assert.equal(unusual.severity, 'warning');
  assert.match(unusual.title, /Unusual Food & Dining spend/);
  assert.match(unusual.body, /Party dinner/);
  assert.equal(unusual.page, 'expenses');
});

test('personal insight summary warns when spending exceeds income', () => {
  const finance = computePersonalFinance({
    today: TODAY,
    transactions: [
      { id: 't1', type: 'income', amount: 1000, category: 'Freelance', date: '2026-12-01' },
      { id: 't2', type: 'expense', amount: 2500, category: 'Shopping', date: '2026-12-02' },
    ],
  });
  const result = generateInsights({ mode: 'personal', finance, transactions: finance.transactions });
  assert.match(result.summary.headline, /more than your income/);
  assert.equal(result.insights.some(item => item.id === 'expense-forecast'), true);
});

test('business insights cover receivables, overdue clients, cash risk, losses and budget overruns', () => {
  const finance = businessFixture();
  const result = generateInsights({ mode: 'business', finance, budgets: finance.expenseBudgets });
  const byId = Object.fromEntries(result.insights.map(item => [item.id, item]));

  assert.equal(result.provider, 'rules');
  assert.ok(byId.receivables, 'receivables insight exists');
  assert.equal(byId.receivables.severity, 'warning');
  assert.equal(byId.receivables.page, 'invoices');

  assert.equal(byId['overdue-client'].severity, 'warning');
  assert.match(byId['overdue-client'].title, /Orbit Labs/);
  assert.match(byId['overdue-client'].action, /accounts@orbitlabs\.example/);

  assert.equal(byId['cash-flow-risk'].severity, 'critical');
  assert.equal(byId['cash-flow-risk'].page, 'cashflow');
  assert.match(byId['cash-flow-risk'].title, /cash flow may become insufficient/);

  assert.equal(byId.loss.severity, 'critical');
  assert.equal(byId['budget-Marketing'].severity, 'critical');
  assert.equal(byId['open-advances'].severity, 'info');

  assert.equal(byId['business-forecast'].severity, 'warning');

  assert.equal(result.insights[0].severity, 'critical');
  assert.ok(result.recommendations.length >= 1 && result.recommendations.length <= 4);
  assert.match(result.summary.headline, /Expenses exceed revenue/);
  assert.match(result.summary.body, /receivable/);
  assert.ok(result.insights.every(item => item.id && item.title && item.body && item.severity && item.icon));
});

test('business insights report profit, growth and healthy cash cover', () => {
  const finance = computeBusinessFinance({
    today: '2026-12-31',
    clients: [{ id: 'c1', name: 'Nexa Retail LLP' }],
    vendors: [{ id: 'v1', name: 'TechSupply Co' }],
    invoices: [
      { id: 'inv1', clientId: 'c1', invoiceNumber: 'INV-2026-001', amount: 20000, issueDate: '2026-12-01', dueDate: '2027-01-15' },
    ],
    invoicePayments: [
      { id: 'p1', invoiceId: 'inv1', clientId: 'c1', amount: 5000, paymentDate: '2026-12-10', kind: 'payment' },
    ],
    vendorBills: [
      { id: 'bill1', vendorId: 'v1', billNumber: 'BILL-2026-001', category: 'Software & SaaS', amount: 5000, issueDate: '2026-12-10', dueDate: '2027-01-10' },
    ],
    transactions: [
      { type: 'income', amount: 40000, category: 'Consulting', date: '2026-12-05' },
      { type: 'expense', amount: 10000, category: 'Software & SaaS', date: '2026-12-06' },
      { type: 'income', amount: 20000, category: 'Consulting', date: '2026-11-10' },
      { type: 'expense', amount: 8000, category: 'Software & SaaS', date: '2026-11-12' },
    ],
  });
  const result = generateInsights({ mode: 'business', finance });
  const byId = Object.fromEntries(result.insights.map(item => [item.id, item]));

  assert.equal(byId['revenue-growth'].severity, 'success');
  assert.equal(byId.profit.severity, 'success');
  assert.equal(byId['cash-flow-cover'].severity, 'info');
  assert.equal(byId['cash-flow-risk'], undefined);
  assert.equal(byId.loss, undefined);
  assert.equal(byId['invoices-due-soon'], undefined);
  assert.match(result.summary.headline, /Revenue is/);
});

test('AI service uses deterministic rules when Gemini is not configured', async () => {
  const saved = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  try {
    assert.equal(isGeminiConfigured(), false);

    const personalFinance = personalFixture();
    const personal = await generateAiAnalysis({
      mode: 'personal',
      finance: personalFinance,
      raw: {
        transactions: personalFinance.transactions,
        budgets: personalFinance.budgets,
        goals: personalFinance.goals,
        bills: personalFinance.bills,
      },
    });
    assert.equal(personal.provider, 'rules');
    assert.equal(personal.aiConfigured, false);
    assert.ok(personal.insights.length >= 4);
    assert.ok(personal.summary.headline.length > 0);

    const businessFinance = businessFixture();
    const business = await generateAiAnalysis({ mode: 'business', finance: businessFinance });
    assert.equal(business.provider, 'rules');
    assert.equal(business.aiConfigured, false);
    assert.ok(business.insights.some(item => item.id === 'receivables'));

    assert.equal(await categoriseWithAI({ mode: 'personal', type: 'expense', merchant: 'Swiggy', description: 'dinner' }), null);
  } finally {
    if (saved === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = saved;
  }
});

test('personal assistant answers cover savings, categories, allowance and advice', async () => {
  const saved = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  try {
    const finance = personalFixture();
    const raw = {
      transactions: finance.transactions,
      budgets: finance.budgets,
      goals: finance.goals,
      bills: finance.bills,
    };
    const ask = question => answerFinancialQuestion({ question, mode: 'personal', finance, raw });

    const allowance = await ask('What is my daily allowance and how much budget is left?');
    assert.equal(allowance.provider, 'rules');
    assert.match(allowance.answer, /flexible spending budget/i);
    assert.match(allowance.answer, /allowance/i);
    assert.match(allowance.answer, /\d/);

    const savings = await ask('How can I save more for my goals?');
    assert.match(savings.answer, /Emergency Fund/);
    assert.match(savings.answer, /funded/);

    const spending = await ask('Where is my money going?');
    assert.match(spending.answer, /Total spending this month/);
    assert.match(spending.answer, /Food & Dining/);

    const advice = await ask('Give me advice to reduce spending');
    assert.match(advice.answer, /Food & Dining|Pause|budget/i);

    const general = await ask('Hello, how are things looking?');
    assert.match(general.answer, /cash-flow positive/);
  } finally {
    if (saved === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = saved;
  }
});

test('empty personal assistant still answers sanely without inventing earnings', async () => {
  const saved = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  try {
    const finance = computePersonalFinance({ today: TODAY });
    const allowance = await answerFinancialQuestion({
      question: 'What is my daily allowance?',
      mode: 'personal',
      finance,
    });
    assert.equal(allowance.provider, 'rules');
    assert.match(allowance.answer, /flexible spending budget/i);
    assert.match(allowance.answer, /allowance/i);
    assert.match(allowance.answer, /\d/);
    const spending = await answerFinancialQuestion({
      question: 'Where did I spend?',
      mode: 'personal',
      finance,
    });
    assert.match(spending.answer, /Total spending this month/);
  } finally {
    if (saved === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = saved;
  }
});

test('conversational personal assistant explains affordability, category allowances and follow-ups', async () => {
  const saved = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  try {
    const finance = personalFixture();
    const raw = { transactions: finance.transactions, budgets: finance.budgets, goals: finance.goals, bills: finance.bills };
    const ask = (question, history) => answerFinancialQuestion({ question, mode: 'personal', finance, raw, history });

    const foodAfford = await ask('Can I afford ₹2,000 on food this week?');
    assert.equal(foodAfford.provider, 'rules');
    assert.match(foodAfford.answer, /Food & Dining/);
    assert.match(foodAfford.answer, /₹2,000/);
    assert.match(foodAfford.answer, /exceed|over|budget/i);

    const shoppingAfford = await ask('Can I afford ₹100 on shopping?');
    assert.match(shoppingAfford.answer, /Shopping/);
    assert.match(shoppingAfford.answer, /monthly|flexible/i);

    const food = await ask('How much did I spend on food?');
    assert.match(food.answer, /Food & Dining/);
    assert.match(food.answer, /₹6,000/);
    assert.match(food.answer, /allowance/i);

    const rent = await ask('How much is my rent?');
    assert.match(rent.answer, /fixed monthly budget/i);
    assert.match(rent.answer, /split/i);

    const safeToday = await ask('How much can I safely spend today?');
    assert.match(safeToday.answer, /daily allowance/i);
    assert.match(safeToday.answer, /food & dining/i);

    const followUp = await ask('Why?', [
      { role: 'user', text: 'How much did I spend on food?' },
      { role: 'assistant', text: 'Here is the breakdown.' },
    ]);
    assert.match(followUp.answer, /Food & Dining/);

    const thanks = await ask('Thanks!');
    assert.match(thanks.answer, /welcome/i);
  } finally {
    if (saved === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = saved;
  }
});

test('business assistant checks affordability against projected cash', async () => {
  const saved = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  try {
    const finance = businessFixture();
    const result = await answerFinancialQuestion({
      question: 'Can I afford ₹15,000 this month?',
      mode: 'business',
      finance,
    });
    assert.equal(result.provider, 'rules');
    assert.match(result.answer, /15,000/);
    assert.match(result.answer, /projected 30-day net cash/i);
  } finally {
    if (saved === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = saved;
  }
});

test('business assistant answers cover receivables, cash flow, expenses, profit and general queries', async () => {
  const saved = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  try {
    const finance = businessFixture();
    const ask = question => answerFinancialQuestion({ question, mode: 'business', finance });

    const receivables = await ask('Who owes me the most?');
    assert.equal(receivables.provider, 'rules');
    assert.match(receivables.answer, /pending across \d+ open invoice/i);
    assert.match(receivables.answer, /Orbit Labs owes the most/);
    assert.match(receivables.answer, /overdue/);

    const cash = await ask('What is my cash flow risk?');
    assert.match(cash.answer, /Projected 30-day net cash/);
    assert.match(cash.answer, /negative/);

    const expenses = await ask('Where are my expenses going?');
    assert.match(expenses.answer, /Operating expenses are/);
    assert.match(expenses.answer, /Marketing/);

    const profit = await ask('Am I profitable this month?');
    assert.match(profit.answer, /loss of/);
    assert.match(profit.answer, /Revenue is/);

    const general = await ask('Hello FinSight');
    assert.match(general.answer, /Expenses exceed revenue/);
  } finally {
    if (saved === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = saved;
  }
});

test('Gemini requests carry the system instruction and chat history when a key is configured', async () => {
  const savedKey = process.env.GEMINI_API_KEY;
  const originalFetch = globalThis.fetch;
  try {
    process.env.GEMINI_API_KEY = '  test-gemini-key  ';
    assert.equal(isGeminiConfigured(), true);
    const finance = personalFixture();
    const raw = { transactions: finance.transactions, budgets: finance.budgets, goals: finance.goals, bills: finance.bills };
    let capturedUrl = '';
    let capturedBody = null;
    globalThis.fetch = async (url, options) => {
      capturedUrl = String(url);
      capturedBody = JSON.parse(options.body);
      return new Response(
        JSON.stringify({ candidates: [{ content: { parts: [{ text: 'Gemini conversational answer.' }] } }] }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    };

    const result = await answerFinancialQuestion({
      question: 'Can I afford ₹2,000 on food this week?',
      mode: 'personal',
      finance,
      raw,
      history: [
        { role: 'user', text: 'How much did I spend on food?' },
        { role: 'assistant', text: 'Here is the breakdown.' },
      ],
    });

    assert.equal(result.provider, 'gemini');
    assert.equal(result.answer, 'Gemini conversational answer.');
    // The key is trimmed before it reaches the URL.
    assert.match(capturedUrl, /models\/gemini-3\.5-flash-lite:generateContent\?key=test-gemini-key$/);
    assert.ok(capturedBody.systemInstruction.parts[0].text.includes('Computed financial context'));
    assert.ok(capturedBody.systemInstruction.parts[0].text.includes('"categoryDailyAllowances"'));
    // Scope guardrails travel with every Gemini question.
    assert.match(capturedBody.systemInstruction.parts[0].text, /ONLY FinSight's financial assistant/);
    assert.match(capturedBody.systemInstruction.parts[0].text, /unrelated to finance/i);
    assert.match(capturedBody.systemInstruction.parts[0].text, /do NOT answer it/);
    assert.match(capturedBody.systemInstruction.parts[0].text, /No stock, mutual-fund or crypto picks/);
    assert.equal(capturedBody.contents.length, 3);
    assert.equal(capturedBody.contents[0].role, 'user');
    assert.equal(capturedBody.contents[1].role, 'model');
    assert.equal(capturedBody.contents[2].role, 'user');
    assert.match(capturedBody.contents[2].parts[0].text, /Can I afford/);
    assert.equal(capturedBody.generationConfig.temperature, 0.45);
  } finally {
    globalThis.fetch = originalFetch;
    if (savedKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = savedKey;
  }
});

test('Gemini failures (network errors or API errors) fall back to the same built-in answers', async () => {
  const savedKey = process.env.GEMINI_API_KEY;
  const originalFetch = globalThis.fetch;
  try {
    delete process.env.GEMINI_API_KEY;
    const finance = personalFixture();
    const raw = { transactions: finance.transactions, budgets: finance.budgets, goals: finance.goals, bills: finance.bills };
    const baselineAnswer = await answerFinancialQuestion({
      question: 'Can I afford ₹2,000 on food this week?',
      mode: 'personal',
      finance,
      raw,
    });
    const baselineInsights = await generateAiAnalysis({ mode: 'personal', finance, raw });

    process.env.GEMINI_API_KEY = 'test-key-that-fails';
    assert.equal(isGeminiConfigured(), true);

    // 1) Network failure.
    globalThis.fetch = async () => { throw new Error('network is unreachable'); };
    const networkAsk = await answerFinancialQuestion({
      question: 'Can I afford ₹2,000 on food this week?',
      mode: 'personal',
      finance,
      raw,
    });
    assert.equal(networkAsk.provider, 'rules');
    assert.equal(networkAsk.answer, baselineAnswer.answer);

    const networkAnalysis = await generateAiAnalysis({ mode: 'personal', finance, raw });
    assert.equal(networkAnalysis.provider, 'rules');
    assert.equal(networkAnalysis.aiConfigured, true);
    assert.equal(networkAnalysis.summary.headline, baselineInsights.summary.headline);
    assert.equal(networkAnalysis.summary.body, baselineInsights.summary.body);
    assert.deepEqual(networkAnalysis.insights.map(item => item.id), baselineInsights.insights.map(item => item.id));

    // 2) API error response (invalid key, quota, outage).
    globalThis.fetch = async () => new Response(
      JSON.stringify({ error: { code: 400, message: 'API key not valid. Please pass a valid API key.' } }),
      { status: 400, headers: { 'Content-Type': 'application/json' } }
    );
    const rejectedAsk = await answerFinancialQuestion({ question: 'How much can I safely spend today?', mode: 'personal', finance, raw });
    assert.equal(rejectedAsk.provider, 'rules');
    assert.match(rejectedAsk.answer, /daily allowance/i);
    assert.match(rejectedAsk.answer, /Food & Dining/);

    const rejectedAnalysis = await generateAiAnalysis({ mode: 'personal', finance, raw });
    assert.equal(rejectedAnalysis.provider, 'rules');
    assert.equal(rejectedAnalysis.summary.headline, baselineInsights.summary.headline);

    // 3) Empty / unusable Gemini reply also falls back.
    globalThis.fetch = async () => new Response(
      JSON.stringify({ candidates: [{ content: { parts: [{ text: '' }] } }] }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
    const emptyAsk = await answerFinancialQuestion({ question: 'Thanks!', mode: 'personal', finance, raw });
    assert.equal(emptyAsk.provider, 'rules');
    assert.match(emptyAsk.answer, /welcome/i);

    // 4) AI categorisation returns null so Gmail sync keeps its rule-based category.
    globalThis.fetch = async () => { throw new Error('network is unreachable'); };
    assert.equal(await categoriseWithAI({ mode: 'personal', type: 'expense', merchant: 'Swiggy', description: 'Lunch' }), null);
  } finally {
    globalThis.fetch = originalFetch;
    if (savedKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = savedKey;
  }
});

test('per-user Gemini keys are validated and override the server key only for that call', async () => {
  const savedKey = process.env.GEMINI_API_KEY;
  const originalFetch = globalThis.fetch;
  try {
    delete process.env.GEMINI_API_KEY;

    // Validation accepts a trimmed key and rejects empty, short or malformed input.
    assert.equal(cleanGeminiKey('  AIzaSyExample_Key-1234567890abcd  '), 'AIzaSyExample_Key-1234567890abcd');
    assert.throws(() => cleanGeminiKey(''), /Paste your API key/);
    assert.throws(() => cleanGeminiKey('   '), /Paste your API key/);
    assert.throws(() => cleanGeminiKey('short-key'), /does not look like a valid API key/);
    assert.throws(() => cleanGeminiKey('AIzaSy key with spaces 1234567890'), /contain only letters/);
    assert.throws(() => cleanGeminiKey(null), /Paste your API key/);

    // Explicit key flags: blank means "built-in AI", non-empty means Gemini.
    assert.equal(isGeminiConfigured(''), false);
    assert.equal(isGeminiConfigured('AIzaSyUserOwnKey_1234567890'), true);

    const finance = personalFixture();
    const raw = { transactions: finance.transactions, budgets: finance.budgets, goals: finance.goals, bills: finance.bills };
    let usedUrl = '';
    let capturedBody = null;
    globalThis.fetch = async (url, options) => {
      usedUrl = String(url);
      capturedBody = JSON.parse(options.body);
      return new Response(
        JSON.stringify({ candidates: [{ content: { parts: [{ text: 'Answer from the user key.' }] } }] }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    };

    // A key passed per call is used instead of the (empty) server key.
    const result = await answerFinancialQuestion({
      question: 'How much did I spend today?',
      mode: 'personal',
      finance,
      raw,
      apiKey: 'AIzaSyUserOwnKey_1234567890',
    });
    assert.equal(result.provider, 'gemini');
    assert.equal(result.answer, 'Answer from the user key.');
    assert.match(usedUrl, /key=AIzaSyUserOwnKey_1234567890$/);
    assert.ok(capturedBody.systemInstruction.parts[0].text.includes('Computed financial context'));

    // Insights and categorisation also honour the per-call key.
    globalThis.fetch = async () => new Response(
      JSON.stringify({ candidates: [{ content: { parts: [{ text: '{"headline":"H","body":"B","recommendations":["R"],"category":"Food & Dining"}' }] } }] }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
    const analysis = await generateAiAnalysis({ mode: 'personal', finance, raw, apiKey: 'AIzaSyUserOwnKey_1234567890' });
    assert.equal(analysis.provider, 'gemini');
    assert.equal(analysis.summary.headline, 'H');
    assert.equal(await categoriseWithAI({ mode: 'personal', type: 'expense', merchant: 'Swiggy', description: 'Lunch', apiKey: 'AIzaSyUserOwnKey_1234567890' }), 'Food & Dining');

    // A blank explicit key must mean built-in AI even when the server .env key exists.
    process.env.GEMINI_API_KEY = 'server-env-key-1234567890';
    let fetchCalls = 0;
    globalThis.fetch = async () => {
      fetchCalls += 1;
      throw new Error('should not be called');
    };
    assert.equal(isGeminiConfigured(), true);
    assert.equal(isGeminiConfigured(''), false);
    const blankKey = await answerFinancialQuestion({ question: 'Hello FinSight', mode: 'personal', finance, raw, apiKey: '' });
    assert.equal(blankKey.provider, 'rules');
    assert.equal(fetchCalls, 0);
  } finally {
    globalThis.fetch = originalFetch;
    if (savedKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = savedKey;
  }
});
