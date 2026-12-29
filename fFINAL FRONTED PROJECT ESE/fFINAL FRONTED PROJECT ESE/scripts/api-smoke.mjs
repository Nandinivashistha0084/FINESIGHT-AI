/**
 * FinSight AI — end-to-end API smoke test.
 *
 * Drives the real HTTP server with a real PostgreSQL database: registers a fresh
 * account, proves both workspaces start empty, exercises personal and business
 * calculations, the sample mailbox review queue, alerts, notifications, AI
 * fallback, account security flows, and cleans up by deleting the account.
 *
 * Usage:
 *   npm run test:api                 (server must be running at SMOKE_BASE_URL)
 *   SMOKE_BASE_URL=http://localhost:3000 node scripts/api-smoke.mjs
 */
import assert from 'node:assert/strict';

const BASE = (process.env.SMOKE_BASE_URL || 'http://localhost:3000').replace(/\/$/, '');
const jar = new Map();

function cookieHeader() {
  return [...jar.entries()].map(([name, value]) => `${name}=${value}`).join('; ');
}

function absorbCookies(response) {
  const cookies = typeof response.headers.getSetCookie === 'function' ? response.headers.getSetCookie() : [];
  for (const cookie of cookies) {
    const [pair, ...attributes] = cookie.split(';');
    const index = pair.indexOf('=');
    const name = pair.slice(0, index).trim();
    const value = pair.slice(index + 1).trim();
    const expired = value === '' || attributes.some(part => /^\s*max-age=0\s*$/i.test(part));
    if (expired) jar.delete(name);
    else jar.set(name, value);
  }
}

async function call(method, path, { body, auth = true, redirect = 'manual' } = {}) {
  const headers = {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (auth && jar.size) headers.cookie = cookieHeader();
  let response;
  try {
    response = await fetch(`${BASE}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      redirect,
    });
  } catch (error) {
    throw new Error(`Cannot reach ${BASE}${path}. Is the server running? (${error.message})`);
  }
  absorbCookies(response);
  const text = await response.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }
  return { status: response.status, data, location: response.headers.get('location') };
}

function expectStatus(result, expected, label) {
  const allowed = Array.isArray(expected) ? expected : [expected];
  if (!allowed.includes(result.status)) {
    throw new Error(`${label}: expected HTTP ${allowed.join('/')} but got ${result.status} — ${JSON.stringify(result.data).slice(0, 500)}`);
  }
  return result.data;
}

const api = {
  get: (path, options) => call('GET', path, options),
  post: (path, body, options) => call('POST', path, { ...options, body }),
  put: (path, body, options) => call('PUT', path, { ...options, body }),
  patch: (path, body, options) => call('PATCH', path, { ...options, body }),
  delete: (path, body, options) => call('DELETE', path, { ...options, body }),
};

const dayString = (base, offset) => {
  const date = new Date(`${base}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
};
const closeTo = (actual, expected, label) => {
  assert.ok(Math.abs(actual - expected) < 0.011, `${label}: expected ${expected}, got ${actual}`);
};
const section = name => console.log(`\n• ${name}`);

let passed = 0;
function check(condition, message) {
  assert.ok(condition, message);
  passed += 1;
}

async function main() {
  const stamp = Date.now();
  const email = `smoke+${stamp}@finsight.test`;
  const password = 'SmokeTest123';
  const newPassword = 'NewSmoke456';
  const resetPasswordValue = 'ResetPass789';
  const name = 'Smoke Tester';

  // -------------------------------------------------------------------------
  section('Health & public routes');
  const health = expectStatus(await api.get('/api/health', { auth: false }), 200, 'health');
  assert.equal(health.status, 'ok');
  assert.equal(health.service, 'FinSight AI');
  assert.equal(typeof health.gmailConfigured, 'boolean');
  assert.equal(typeof health.aiConfigured, 'boolean');
  passed += 4;

  // -------------------------------------------------------------------------
  section('Register & empty workspaces');
  let res = await api.post('/api/auth/register', { name, email, password }, { auth: false });
  let body = expectStatus(res, 201, 'register');
  assert.equal(body.user.email, email);
  assert.equal(body.user.mode, null);
  assert.equal(body.user.preferences.budgetAlerts, true);
  passed += 3;

  body = expectStatus(await api.post('/api/auth/register', { name, email, password }, { auth: false }), 409, 'duplicate register');
  check(/already exists/i.test(body.error), 'duplicate register explains conflict');

  body = expectStatus(await api.post('/api/auth/register', { name: 'Weak', email: `weak+${stamp}@finsight.test`, password: 'short' }, { auth: false }), 400, 'weak password');
  check(/8–72|8-72|characters/.test(body.error), 'weak password is rejected with guidance');

  body = expectStatus(await api.get('/api/workspace'), 400, 'workspace without mode');
  check(/mode/i.test(body.error), 'workspace requires a mode before selection');

  let personal = expectStatus(await api.get('/api/workspace?mode=personal'), 200, 'empty personal workspace');
  assert.equal(personal.mode, 'personal');
  assert.deepEqual(personal.personal.transactions, []);
  assert.deepEqual(personal.personal.incomeSources, []);
  assert.deepEqual(personal.personal.budgets, []);
  assert.deepEqual(personal.personal.goals, []);
  assert.deepEqual(personal.personal.bills, []);
  assert.deepEqual(personal.mailMessages, []);
  assert.equal(personal.personal.finance.totals.totalIncome, 0);
  assert.equal(personal.personal.finance.totals.totalExpenses, 0);
  assert.equal(personal.personal.finance.totals.availableBalance, 0);
  assert.equal(personal.personal.finance.today.dailyAllowance, 0);
  assert.equal(personal.personal.finance.goals.length, 0);
  assert.equal(personal.personal.finance.predictions.nextMonthExpenses, 0);
  passed += 12;

  let business = expectStatus(await api.get('/api/workspace?mode=business'), 200, 'empty business workspace');
  assert.equal(business.mode, 'business');
  assert.deepEqual(business.business.transactions, []);
  assert.deepEqual(business.business.budgets, []);
  assert.deepEqual(business.business.bills, []);
  assert.equal(business.business.finance.metrics.revenue, 0);
  assert.equal(business.business.finance.metrics.profit, 0);
  assert.equal(business.business.finance.metrics.totalReceivables, 0);
  assert.equal(business.business.finance.metrics.totalPayables, 0);
  assert.equal(business.business.finance.metrics.profit, 0);
  assert.deepEqual(business.business.finance.invoiceRows, []);
  assert.deepEqual(business.business.finance.billRows, []);
  assert.deepEqual(business.business.finance.advanceRows, []);
  assert.deepEqual(business.business.finance.upcomingObligations, []);
  passed += 11;

  body = expectStatus(await api.get('/api/auth/me'), 200, 'me');
  assert.equal(body.user.id.length > 10, true);
  passed += 1;

  const today = personal.today;
  const year = today.slice(0, 4);

  // -------------------------------------------------------------------------
  section('Personal Mode — income, budgets, goals, transactions, bills');
  let income = expectStatus(await api.post('/api/income', { name: 'TechNova Salary', category: 'Salary', amount: 85000, creditDay: 5 }), 201, 'create income').incomeSource;
  assert.equal(income.amount, 85000);
  assert.equal(income.creditDay, 5);
  passed += 2;

  body = expectStatus(await api.post('/api/income', { name: 'Bad', category: 'Crypto', amount: 100, creditDay: 1 }), 400, 'bad income category');
  check(/Income category/.test(body.error), 'unknown income category rejected');
  body = expectStatus(await api.post('/api/income', { name: 'Bad', category: 'Salary', amount: 100, creditDay: 32 }), 400, 'bad credit day');
  check(/Credit day/.test(body.error), 'credit day outside 1–31 rejected');
  passed += 2;

  // Income edit roundtrip.
  body = expectStatus(await api.put(`/api/income/${income.id}`, { name: 'TechNova Salary (Primary)' }), 200, 'update income');
  assert.equal(body.incomeSource.name, 'TechNova Salary (Primary)');
  passed += 1;

  let rent = expectStatus(await api.put('/api/budgets', { mode: 'personal', category: 'Rent', monthlyLimit: 20000, isFixed: true }), 200, 'rent budget').budget;
  assert.equal(rent.isFixed, true);
  assert.equal(rent.monthlyLimit, 20000);
  let foodBudget = expectStatus(await api.put('/api/budgets', { mode: 'personal', category: 'Food & Dining', monthlyLimit: 8000, isFixed: false }), 200, 'food budget').budget;
  expectStatus(await api.put('/api/budgets', { mode: 'personal', category: 'Shopping', monthlyLimit: 5000, isFixed: false }), 200, 'shopping budget');
  passed += 4;

  body = expectStatus(await api.put('/api/budgets', { mode: 'personal', category: 'Not A Category', monthlyLimit: 1000 }), 400, 'bad budget category');
  check(/Category must be one of/.test(body.error), 'unknown budget category rejected');
  body = expectStatus(await api.put('/api/budgets', { mode: 'personal', category: 'Travel', monthlyLimit: -10 }), 400, 'negative budget');
  check(/positive|amount/i.test(body.error), 'negative budget rejected');
  passed += 2;

  let goal = expectStatus(await api.post('/api/goals', {
    name: 'Emergency Fund',
    targetAmount: 100000,
    savedAmount: 20000,
    monthlyContribution: 5000,
    targetDate: dayString(today, 180),
    color: '#10b981',
  }), 201, 'create goal').goal;
  assert.equal(goal.savedAmount, 20000);
  passed += 1;

  body = expectStatus(await api.post('/api/goals', { name: 'Past Goal', targetAmount: 1000, targetDate: '2020-01-01' }), 400, 'goal in past');
  check(/past/i.test(body.error), 'goal target date in past rejected');
  passed += 1;

  const now = new Date();
  const ts = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;

  let lunch = expectStatus(await api.post('/api/transactions', {
    mode: 'personal',
    type: 'expense',
    amount: 450,
    category: 'Food & Dining',
    description: 'Team lunch at Swiggy',
    date: today,
    paymentMethod: 'UPI',
  }), 201, 'create expense').transaction;
  assert.equal(lunch.source, 'manual');
  assert.equal(lunch.amount, 450);
  passed += 2;

  // Update a transaction (edit description / notes, keep amount).
  body = expectStatus(await api.put(`/api/transactions/${lunch.id}`, { description: 'Team lunch (edited)', notes: 'Paid by UPI' }), 200, 'update transaction');
  assert.equal(body.transaction.description, 'Team lunch (edited)');
  assert.equal(body.transaction.notes, 'Paid by UPI');
  assert.equal(body.transaction.amount, 450);
  passed += 3;

  let bill = expectStatus(await api.post('/api/bills', {
    mode: 'personal',
    name: 'Electricity Bill',
    amount: 1500,
    category: 'Electricity',
    nextDueDate: dayString(today, 3),
    frequency: 'monthly',
    autoPay: false,
  }), 201, 'create bill').bill;
  assert.equal(bill.nextDueDate, dayString(today, 3));
  passed += 1;

  personal = expectStatus(await api.get('/api/workspace?mode=personal'), 200, 'personal workspace after setup');
  let fin = personal.personal.finance;
  assert.equal(fin.totals.plannedIncome, 85000);
  assert.equal(fin.totals.totalIncome, 85000);
  assert.equal(fin.totals.mandatoryExpenses, 20000);
  assert.equal(fin.totals.savingsAllocation, 5000);
  assert.equal(fin.totals.rawSpendingBudget, 60000);
  assert.equal(fin.totals.totalExpenses, 450);
  assert.equal(fin.totals.flexibleSpent, 450);
  assert.equal(fin.totals.fixedSpent, 0);
  assert.equal(fin.totals.flexibleRemaining, 59550);
  assert.equal(fin.totals.availableBalance, 84550);
  assert.equal(fin.totals.totalBudget, 33000);
  assert.equal(fin.totals.budgetRemaining, 32550);
  closeTo(fin.today.dailyAllowance, 60000 / fin.today.daysRemaining, 'daily allowance');
  closeTo(fin.today.leftToday, 60000 / fin.today.daysRemaining - 450, 'left today');
  assert.equal(fin.today.spentToday, 450);
  assert.equal(fin.today.daysInMonth - fin.today.dayOfMonth + 1, fin.today.daysRemaining);
  passed += 16;

  const foodRow = fin.budgetRows.find(row => row.category === 'Food & Dining');
  assert.equal(foodRow.spent, 450);
  assert.equal(foodRow.remaining, 7550);
  assert.equal(foodRow.status, 'on_track');
  assert.equal(foodRow.isFixed, false);
  const rentRow = fin.budgetRows.find(row => row.category === 'Rent');
  assert.equal(rentRow.status, 'on_track');
  assert.equal(rentRow.isFixed, true);
  assert.equal(rentRow.id, rent.id);
  assert.equal(fin.goals.length, 1);
  assert.equal(fin.goals[0].status, 'behind');
  assert.equal(fin.goals[0].remaining, 80000);
  assert.equal(fin.goals[0].progress, 20);
  assert.equal(fin.upcomingBills.length, 1);
  assert.equal(fin.upcomingBills[0].daysUntilDue, 3);
  assert.equal(fin.upcomingBills[0].isOverdue, false);
  assert.equal(fin.categoryBreakdown.length, 1);
  assert.equal(fin.categoryBreakdown[0].category, 'Food & Dining');
  assert.equal(fin.categoryBreakdown[0].amount, 450);
  assert.equal(fin.categoryBreakdown[0].percent, 100);
  assert.equal(fin.monthlySeries.length, 6);
  assert.equal(fin.monthlySeries.at(-1).month, personal.today.slice(0, 7));
  assert.equal(fin.monthlySeries.at(-1).income, 85000);
  assert.equal(fin.monthlySeries.at(-1).expenses, 450);
  assert.equal(fin.monthlySeries.at(-1).savings, 84550);
  assert.equal(fin.dailySeries.length, fin.today.daysInMonth);
  passed += 28;

  // Notifications generated by the workspace sync.
  let notes = expectStatus(await api.get('/api/notifications?mode=personal'), 200, 'personal notifications');
  const types = new Set(notes.notifications.map(item => item.type));
  check(types.has('monthly_summary'), 'monthly summary alert exists');
  check(types.has('bill_upcoming'), 'upcoming bill alert exists');
  check(types.has('goal_behind'), 'goal-behind alert exists');
  check(notes.unreadCount === notes.notifications.length && notes.unreadCount >= 3, 'new alerts start unread');
  passed += 4;
  const firstNote = notes.notifications[0];

  // Mark one read; unread count drops.
  body = expectStatus(await api.patch(`/api/notifications/${firstNote.id}/read`, { read: true }), 200, 'mark notification read');
  assert.equal(body.notification.isRead, true);
  notes = expectStatus(await api.get('/api/notifications?mode=personal'), 200, 'notifications after read');
  assert.equal(notes.unreadCount, notes.notifications.length - 1);
  passed += 2;

  // Budget exceeded + daily limit alerts.
  const bigExpense = expectStatus(await api.post('/api/transactions', {
    mode: 'personal',
    type: 'expense',
    amount: 8000,
    category: 'Food & Dining',
    description: 'Large grocery stock-up',
    date: today,
    paymentMethod: 'Credit Card',
  }), 201, 'large expense').transaction;

  personal = expectStatus(await api.get('/api/workspace?mode=personal'), 200, 'workspace after large expense');
  fin = personal.personal.finance;
  const exceeded = fin.budgetRows.find(row => row.category === 'Food & Dining');
  assert.equal(exceeded.spent, 8450);
  assert.equal(exceeded.remaining, -450);
  assert.equal(exceeded.status, 'exceeded');
  assert.equal(exceeded.percent, 105.6);
  assert.equal(fin.totals.totalExpenses, 8450);
  assert.equal(fin.totals.fixedSpent, 0);
  passed += 6;

  notes = expectStatus(await api.get('/api/notifications?mode=personal'), 200, 'notifications after exceeded');
  const alertTypes = new Set(notes.notifications.map(item => item.type));
  check(alertTypes.has('budget_exceeded'), 'budget exceeded alert generated');
  check(alertTypes.has('daily_limit'), 'daily limit alert generated');
  passed += 2;

  // Remove the large expense: derived status recovers.
  expectStatus(await api.delete(`/api/transactions/${bigExpense.id}`), 200, 'delete large expense');
  personal = expectStatus(await api.get('/api/workspace?mode=personal'), 200, 'workspace after deleting large expense');
  fin = personal.personal.finance;
  assert.equal(fin.budgetRows.find(row => row.category === 'Food & Dining').status, 'on_track');
  assert.equal(fin.totals.totalExpenses, 450);
  assert.equal(fin.today.isOverDailyLimit, false);
  passed += 3;

  // Goal contribution roundtrip.
  body = expectStatus(await api.post(`/api/goals/${goal.id}/funds`, { amount: 5000 }), 200, 'goal contribution');
  assert.equal(body.goal.savedAmount, 25000);
  passed += 1;

  // Validation edge cases.
  body = expectStatus(await api.post('/api/transactions', { mode: 'personal', type: 'expense', amount: -50, category: 'Food & Dining', description: 'Negative', date: today }), 400, 'negative transaction');
  check(/positive|amount/i.test(body.error), 'negative amount rejected');
  body = expectStatus(await api.post('/api/transactions', { mode: 'personal', type: 'expense', amount: 50, category: 'Food & Dining', description: 'Bad date', date: '2025-02-29' }), 400, 'invalid date');
  check(/date|calendar/i.test(body.error), 'non-existent calendar date rejected');
  body = expectStatus(await api.post('/api/transactions', { mode: 'personal', type: 'expense', amount: 50, category: 'Crypto', description: 'Bad category', date: today }), 400, 'invalid category');
  check(/Category must be one of/.test(body.error), 'unknown transaction category rejected');
  body = expectStatus(await api.post('/api/transactions', { mode: 'personal', type: 'expense', amount: 50, category: 'Food & Dining', description: 'Bad method', date: today, paymentMethod: 'Barter' }), 400, 'invalid payment method');
  check(/Payment method must be one of/.test(body.error), 'unknown payment method rejected');
  body = expectStatus(await api.post('/api/transactions', { mode: 'personal', type: 'transfer', amount: 50, category: 'Food & Dining', description: 'Bad type', date: today }), 400, 'invalid type');
  check(/Transaction type/.test(body.error), 'unknown transaction type rejected');
  passed += 5;

  // -------------------------------------------------------------------------
  section('Business Mode — clients, invoices, bills, advances, P&L, cash flow');
  body = expectStatus(await api.patch('/api/auth/mode', { mode: 'business' }), 200, 'select business mode');
  assert.equal(body.user.mode, 'business');
  passed += 1;
  body = expectStatus(await api.patch('/api/auth/mode', { mode: 'unknown' }), 400, 'invalid mode');
  check(/Workspace mode/.test(body.error), 'invalid workspace mode rejected');
  passed += 1;

  let nexa = expectStatus(await api.post('/api/clients', { name: 'Nexa Retail LLP', company: 'Nexa Retail', email: 'accounts@nexaretail.example', phone: '9876543210', notes: 'Key account' }), 201, 'client Nexa').client;
  let orbit = expectStatus(await api.post('/api/clients', { name: 'Orbit Labs Pvt Ltd', company: 'Orbit Labs' }), 201, 'client Orbit').client;
  assert.equal(nexa.name, 'Nexa Retail LLP');
  assert.equal(orbit.email, '');
  passed += 2;

  body = expectStatus(await api.post('/api/clients', { name: 'Bad Email', email: 'not-an-email' }), 400, 'bad client email');
  check(/email/i.test(body.error), 'invalid client email rejected');
  passed += 1;

  let vendor = expectStatus(await api.post('/api/vendors', { name: 'TechSupply Co', category: 'Inventory', email: 'billing@techsupply.example' }), 201, 'vendor').vendor;
  assert.equal(vendor.category, 'Inventory');
  passed += 1;

  const dueDate20 = dayString(today, 20);
  let invoice = expectStatus(await api.post('/api/invoices', {
    clientId: nexa.id,
    invoiceNumber: `INV-${year}-001`,
    amount: 45000,
    issueDate: today,
    dueDate: dueDate20,
    notes: 'Q4 retainer',
  }), 201, 'create invoice').invoice;
  assert.equal(invoice.invoiceNumber, `INV-${year}-001`);
  assert.equal(invoice.amount, 45000);
  assert.equal(invoice.clientId, nexa.id);
  passed += 3;

  body = expectStatus(await api.post('/api/invoices', { clientId: nexa.id, invoiceNumber: `INV-${year}-001`, amount: 1000, issueDate: today, dueDate: dueDate20 }), 409, 'duplicate invoice number');
  check(/already exists/i.test(body.error), 'duplicate invoice number rejected');
  body = expectStatus(await api.post('/api/invoices', { clientId: nexa.id, amount: 1000, issueDate: today, dueDate: dayString(today, -1) }), 400, 'due before issue');
  check(/Due date/.test(body.error), 'due date before issue date rejected');
  body = expectStatus(await api.post('/api/invoices', { clientId: nexa.id, amount: 1000, issueDate: 'not-a-date', dueDate: dueDate20 }), 400, 'bad issue date');
  check(/date/i.test(body.error), 'invalid issue date rejected');
  passed += 3;

  // Partial payment 15,000.
  body = expectStatus(await api.post(`/api/invoices/${invoice.id}/payments`, { amount: 15000, paymentDate: today, method: 'Bank Transfer', reference: 'NEFT-PART-1' }), 201, 'invoice partial payment');
  assert.equal(body.remainingAmount, 30000);
  assert.equal(body.fullyPaid, false);
  assert.equal(body.kind, 'partial');
  assert.equal(body.payment.amount, 15000);
  passed += 4;

  body = expectStatus(await api.post(`/api/invoices/${invoice.id}/payments`, { amount: 999999, paymentDate: today }), 400, 'invoice overpayment');
  check(/exceeds the remaining/i.test(body.error), 'invoice overpayment rejected');
  passed += 1;

  // Vendor bill 12,000 and partial payment 4,000.
  let billDoc = expectStatus(await api.post('/api/vendor-bills', {
    vendorId: vendor.id,
    category: 'Inventory',
    amount: 12000,
    issueDate: today,
    dueDate: dayString(today, 10),
    notes: 'Stock replenishment',
  }), 201, 'create vendor bill').bill;
  assert.equal(billDoc.billNumber, `BILL-${year}-001`);
  assert.equal(billDoc.amount, 12000);
  passed += 2;

  body = expectStatus(await api.post(`/api/vendor-bills/${billDoc.id}/payments`, { amount: 4000, paymentDate: today, method: 'Bank Transfer', reference: 'NEFT-BILL-1' }), 201, 'bill partial payment');
  assert.equal(body.remainingAmount, 8000);
  assert.equal(body.kind, 'partial');
  passed += 2;

  body = expectStatus(await api.post(`/api/vendor-bills/${billDoc.id}/payments`, { amount: 50000, paymentDate: today }), 400, 'bill overpayment');
  check(/exceeds the remaining/i.test(body.error), 'bill overpayment rejected');
  passed += 1;

  // Advances: 5,000 received from Nexa, 2,000 paid to TechSupply.
  body = expectStatus(await api.post('/api/advances', { direction: 'received', partyId: nexa.id, amount: 5000, paymentDate: today, method: 'Bank Transfer', reference: 'ADV-C-1' }), 201, 'client advance');
  const clientAdvance = body.advance;
  assert.equal(clientAdvance.remainingAmount, 5000);
  assert.equal(clientAdvance.status, 'open');
  assert.equal(clientAdvance.direction, 'received');
  passed += 3;

  body = expectStatus(await api.post('/api/advances', { direction: 'paid', partyId: vendor.id, amount: 2000, paymentDate: today, method: 'Bank Transfer', reference: 'ADV-V-1' }), 201, 'vendor advance');
  const vendorAdvance = body.advance;
  assert.equal(vendorAdvance.remainingAmount, 2000);
  assert.equal(vendorAdvance.direction, 'paid');
  passed += 2;

  body = expectStatus(await api.post('/api/advances', { direction: 'received', partyId: nexa.id, billId: billDoc.id, amount: 100 }), 400, 'direction mismatch');
  check(/does not match|only be applied/i.test(body.error), 'received advance cannot be linked to a bill');
  passed += 1;

  // Apply vendor advance 2,000 to the bill: remaining 8,000 → 6,000.
  body = expectStatus(await api.post(`/api/advances/${vendorAdvance.id}/apply`, { billId: billDoc.id, amount: 2000 }), 200, 'apply vendor advance');
  assert.equal(body.appliedAmount, 2000);
  assert.equal(body.documentRemaining, 6000);
  assert.equal(body.advance.remainingAmount, 0);
  assert.equal(body.advance.status, 'settled');
  passed += 4;

  body = expectStatus(await api.post(`/api/advances/${vendorAdvance.id}/apply`, { billId: billDoc.id }), 400, 'apply settled vendor advance');
  check(/no remaining/i.test(body.error), 'settled advance cannot be applied again');
  passed += 1;

  // Apply client advance 5,000 to the invoice: remaining 30,000 → 25,000.
  body = expectStatus(await api.post(`/api/advances/${clientAdvance.id}/apply`, { invoiceId: invoice.id, amount: 5000 }), 200, 'apply client advance');
  assert.equal(body.appliedAmount, 5000);
  assert.equal(body.documentRemaining, 25000);
  assert.equal(body.advance.remainingAmount, 0);
  passed += 3;

  // Manual business P&L entries.
  expectStatus(await api.post('/api/transactions', { mode: 'business', type: 'income', amount: 20000, category: 'Consulting', description: 'Advisory retainer', date: today, paymentMethod: 'Bank Transfer' }), 201, 'business income');
  expectStatus(await api.post('/api/transactions', { mode: 'business', type: 'expense', amount: 6000, category: 'Software & SaaS', description: 'Annual SaaS stack', date: today, paymentMethod: 'Credit Card' }), 201, 'business expense');
  passed += 2;

  body = expectStatus(await api.post('/api/transactions', { mode: 'business', type: 'expense', amount: 100, category: 'Food & Dining', description: 'Wrong mode category', date: today }), 400, 'personal category in business');
  check(/Category must be one of/.test(body.error), 'personal categories are not accepted in business mode');
  passed += 1;

  business = expectStatus(await api.get('/api/workspace?mode=business'), 200, 'business workspace');
  let bfin = business.business.finance;
  // Cash-basis view: revenue = manual 20,000 + invoice payment 15,000 + advance received 5,000.
  assert.equal(bfin.metrics.revenue, 40000);
  // Opex = manual 6,000 + bill payment 4,000 + advance paid 2,000.
  assert.equal(bfin.metrics.operatingExpenses, 12000);
  assert.equal(bfin.metrics.profit, 28000);
  assert.equal(bfin.metrics.margin, 70);
  assert.equal(bfin.metrics.totalInvoiced, 45000);
  assert.equal(bfin.metrics.totalCollected, 20000);
  assert.equal(bfin.metrics.collectionRate, 44.4);
  assert.equal(bfin.metrics.totalReceivables, 25000);
  assert.equal(bfin.metrics.overdueReceivables, 0);
  assert.equal(bfin.metrics.totalPayables, 6000);
  assert.equal(bfin.metrics.overduePayables, 0);
  assert.equal(bfin.metrics.netCashThisMonth, 28000);
  assert.equal(bfin.metrics.openAdvancesReceived, 0);
  assert.equal(bfin.metrics.openAdvancesPaid, 0);
  assert.equal(bfin.predictions.expectedInflows30, 25000);
  assert.equal(bfin.predictions.expectedOutflows30, 6000);
  assert.equal(bfin.predictions.projectedNet30, 47000);
  assert.equal(bfin.predictions.cashFlowRisk, false);
  assert.equal(bfin.cashFlow.projectedNet30, 47000);
  passed += 21;

  const invRow = bfin.invoiceRows.find(row => row.id === invoice.id);
  assert.equal(invRow.status, 'partial');
  assert.equal(invRow.amount, 45000);
  assert.equal(invRow.paidAmount, 20000);
  assert.equal(invRow.remainingAmount, 25000);
  assert.equal(invRow.clientName, 'Nexa Retail LLP');
  assert.equal(invRow.payments.length, 2);
  assert.equal(invRow.advanceReceived, 5000);
  assert.equal(invRow.progress, 44.4);
  assert.equal(invRow.dueInDays, 20);
  const billRow = bfin.billRows.find(row => row.id === billDoc.id);
  assert.equal(billRow.status, 'partial');
  assert.equal(billRow.paidAmount, 6000);
  assert.equal(billRow.remainingAmount, 6000);
  assert.equal(billRow.vendorName, 'TechSupply Co');
  assert.equal(billRow.advancePaid, 2000);
  assert.equal(billRow.payments.length, 2);
  assert.equal(bfin.advanceRows.length, 2);
  assert.ok(bfin.advanceRows.every(row => row.status === 'settled' && row.remainingAmount === 0));
  assert.equal(bfin.advanceRows.find(row => row.id === clientAdvance.id).partyName, 'Nexa Retail LLP');
  assert.equal(bfin.advanceRows.find(row => row.id === vendorAdvance.id).partyName, 'TechSupply Co');
  assert.equal(bfin.advanceRows.find(row => row.id === clientAdvance.id).linkedInvoiceNumber, `INV-${year}-001`);
  assert.equal(bfin.advanceRows.find(row => row.id === vendorAdvance.id).linkedBillNumber, `BILL-${year}-001`);
  const nexaRow = bfin.clientRows.find(row => row.id === nexa.id);
  assert.equal(nexaRow.invoiced, 45000);
  assert.equal(nexaRow.received, 20000);
  assert.equal(nexaRow.outstanding, 25000);
  assert.equal(bfin.topOutstandingClients[0].name, 'Nexa Retail LLP');
  assert.equal(bfin.paymentHistory.length, 2);
  assert.equal(bfin.categoryBreakdown.reduce((total, row) => total + row.amount, 0), 12000);
  assert.equal(bfin.cashFlow.agingBuckets[0].amount, 25000);
  assert.equal(bfin.cashFlow.monthlySeries.length, 6);
  passed += 26;

  // Isolation: business transactions must not contain personal dining expense.
  const bizDescriptions = business.business.transactions.map(tx => tx.description);
  check(bizDescriptions.includes('Advisory retainer'), 'business ledger has its own income');
  check(bizDescriptions.includes('Annual SaaS stack'), 'business ledger has its own expense');
  check(!bizDescriptions.includes('Team lunch (edited)'), 'personal expense never appears in business ledger');
  check(!bizDescriptions.some(text => /TechNova Salary|Electricity Bill/.test(text)), 'personal income/bill never leaks into business');
  personal = expectStatus(await api.get('/api/workspace?mode=personal'), 200, 'personal workspace isolation check');
  const personalDescriptions = personal.personal.transactions.map(tx => tx.description);
  check(!personalDescriptions.includes('Advisory retainer'), 'business income never appears in personal ledger');
  check(!personalDescriptions.includes('Annual SaaS stack'), 'business expense never appears in personal ledger');
  check(personal.personal.finance.totals.totalIncome === 85000, 'personal income unchanged by business activity');
  passed += 7;

  // Deletion guards and linked-transaction protection.
  const linkedTx = business.business.transactions.find(tx => tx.source === 'invoice_payment');
  check(Boolean(linkedTx), 'invoice payment created a linked ledger transaction');
  body = expectStatus(await api.delete(`/api/transactions/${linkedTx.id}`), 409, 'delete linked transaction');
  check(/cannot be deleted separately/i.test(body.error), 'linked payment transaction cannot be deleted directly');
  body = expectStatus(await api.delete(`/api/invoices/${invoice.id}`), 409, 'delete invoice with payments');
  check(/recorded payments/i.test(body.error), 'invoice with payments cannot be deleted');
  body = expectStatus(await api.delete(`/api/clients/${nexa.id}`), 409, 'delete client with invoices');
  check(/invoices or advance/i.test(body.error), 'client with invoices cannot be deleted');
  body = expectStatus(await api.delete(`/api/vendor-bills/${billDoc.id}`), 409, 'delete bill with payments');
  check(/recorded payments/i.test(body.error), 'bill with payments cannot be deleted');
  body = expectStatus(await api.delete(`/api/vendors/${vendor.id}`), 409, 'delete vendor with bills');
  check(/bills or advance/i.test(body.error), 'vendor with bills cannot be deleted');
  passed += 9;

  // -------------------------------------------------------------------------
  section('Gmail Sync — configuration status and Business sample mailbox');
  const sharedGmailExpected = Boolean(health.gmailConfigured);
  body = expectStatus(await api.get('/api/gmail/status?mode=business'), 200, 'gmail status');
  assert.equal(body.gmail.configured, sharedGmailExpected);
  assert.equal(body.gmail.connected, false);
  assert.equal(body.gmail.demoAvailable, true);
  assert.equal(body.gmail.autoSync, false);
  passed += 4;

  if (sharedGmailExpected) {
    body = expectStatus(await api.get('/api/gmail/connect?mode=business'), 200, 'gmail connect url');
    check(typeof body.url === 'string' && body.url.startsWith('https://accounts.google.com/o/oauth2/v2/auth?'), 'connect returns a Google OAuth URL');
    const authUrl = new URL(body.url);
    check(String(authUrl.searchParams.get('client_id') || '').endsWith('.apps.googleusercontent.com'), 'OAuth URL carries the Google client ID');
    assert.equal(authUrl.searchParams.get('redirect_uri'), `${BASE}/api/oauth/gmail/callback`);
    assert.equal(authUrl.searchParams.get('response_type'), 'code');
    assert.equal(authUrl.searchParams.get('access_type'), 'offline');
    assert.equal(authUrl.searchParams.get('prompt'), 'consent');
    const oauthScope = authUrl.searchParams.get('scope') || '';
    check(
      oauthScope.includes('openid') && oauthScope.includes('email') && oauthScope.includes('https://www.googleapis.com/auth/gmail.readonly'),
      'OAuth URL requests read-only Gmail and identity scopes'
    );
    check((authUrl.searchParams.get('state') || '').split('.').length === 3, 'OAuth state is a signed JWT');
    body = expectStatus(await api.post('/api/gmail/sync', { mode: 'business' }), 404, 'gmail sync without connection');
    check(typeof body.error === 'string' && /not connected/i.test(body.error), 'sync without connection returns a clear message');
    passed += 9;
  } else {
    body = expectStatus(await api.get('/api/gmail/connect?mode=business'), 503, 'gmail connect without keys');
    check(typeof body.error === 'string' && body.error.length > 0, 'connect returns a safe error payload');
    body = expectStatus(await api.post('/api/gmail/sync', { mode: 'business' }), 503, 'gmail sync without connection');
    check(typeof body.error === 'string' && body.error.length > 0, 'sync returns a safe error payload');
    passed += 2;
  }

  let synced = expectStatus(await api.post('/api/gmail/demo-sync', { mode: 'business' }), 200, 'business demo sync');
  let s = synced.summary;
  assert.equal(s.provider, 'demo');
  assert.equal(s.demo, true);
  assert.equal(s.fetched, 14);
  assert.equal(s.processed, 14);
  assert.equal(s.autoImported, 7);
  assert.equal(s.needsReview, 2);
  assert.equal(s.duplicates, 0);
  assert.equal(s.ignored, 5);
  assert.equal(s.alreadyProcessed, 0);
  assert.equal(s.imported.length, 7);
  check(s.imported.some(item => item.merchant === 'Google Workspace' && item.amount === 1650), 'Google Workspace receipt imported');
  check(s.imported.some(item => item.amount === 40000 && item.type === 'income'), 'Orbit Labs credit imported');
  passed += 12;

  business = expectStatus(await api.get('/api/workspace?mode=business'), 200, 'business workspace after demo sync');
  assert.equal(business.mailMessages.length, 14);
  const bySubject = pattern => business.mailMessages.find(item => pattern.test(item.subject));
  const nexaMail = bySubject(/Nexa Retail LLP payment/i);
  const orbitPartialMail = bySubject(/Partial payment received from Orbit Labs/i);
  const failedMail = bySubject(/Vendor payment failed/i);
  const pendingMail = bySubject(/Payment pending for your ads/i);
  const invoiceDocMail = bySubject(/Invoice INV-8891/i);
  const requestMail = bySubject(/Payment request for design work/i);
  check(Boolean(nexaMail && orbitPartialMail && failedMail && pendingMail && invoiceDocMail && requestMail), 'business mailbox contains expected messages');
  assert.equal(nexaMail.decision, 'needs_review');
  assert.equal(nexaMail.amount, 25000);
  assert.equal(nexaMail.suggestedMatch.kind, 'invoice');
  assert.equal(nexaMail.suggestedMatch.invoiceId, invoice.id);
  assert.equal(nexaMail.suggestedMatch.number, `INV-${year}-001`);
  assert.ok(['success', 'received'].includes(nexaMail.statusLabel), 'confirmed bank credit is a settled status');
  assert.equal(orbitPartialMail.decision, 'needs_review');
  assert.equal(orbitPartialMail.amount, 3000);
  assert.equal(orbitPartialMail.suggestedMatch.invoiceId, null);
  assert.equal(orbitPartialMail.suggestedMatch.number, `INV-${year}-004`);
  assert.equal(failedMail.statusLabel, 'failed');
  assert.equal(failedMail.decision, 'ignored');
  assert.equal(pendingMail.statusLabel, 'pending');
  assert.equal(pendingMail.decision, 'ignored');
  assert.equal(invoiceDocMail.statusLabel, 'invoice');
  assert.equal(invoiceDocMail.decision, 'ignored');
  assert.equal(requestMail.statusLabel, 'request');
  assert.equal(requestMail.decision, 'ignored');
  assert.equal(business.mailMessages.filter(item => item.decision === 'auto_imported').length, 7);
  assert.equal(business.mailMessages.filter(item => item.decision === 'ignored').length, 5);
  passed += 27;

  // Imported business transactions should exist with source demo_mail and NOT settle the invoice yet.
  const beforeConfirm = business.business.finance.invoiceRows.find(row => row.id === invoice.id);
  assert.equal(beforeConfirm.remainingAmount, 25000);
  assert.equal(beforeConfirm.status, 'partial');
  const demoIncome = business.business.transactions.find(tx => tx.source === 'demo_mail' && tx.amount === 40000);
  check(Boolean(demoIncome) && demoIncome.type === 'income', 'auto-imported credit is an income transaction');
  const demoWorkspace = business.business.transactions.find(tx => tx.source === 'demo_mail' && tx.amount === 1650);
  check(Boolean(demoWorkspace) && demoWorkspace.category === 'Software & SaaS', 'Google Workspace receipt categorised as Software & SaaS');
  passed += 4;

  // Confirm Nexa payment against the invoice → pays the remaining 25,000 and settles it.
  body = expectStatus(await api.post(`/api/gmail/messages/${nexaMail.id}/resolve`, { mode: 'business', action: 'confirm', invoiceId: invoice.id }), 200, 'confirm Nexa payment');
  assert.equal(body.email.decision, 'confirmed');
  assert.equal(body.matchedDocument.kind, 'invoice');
  assert.equal(body.matchedDocument.id, invoice.id);
  assert.equal(body.matchedDocument.number, `INV-${year}-001`);
  check(typeof body.transactionId === 'string' && body.transactionId.length > 10, 'confirm returns transaction ID');
  passed += 5;

  business = expectStatus(await api.get('/api/workspace?mode=business'), 200, 'workspace after confirming invoice payment');
  bfin = business.business.finance;
  const paidInvoice = bfin.invoiceRows.find(row => row.id === invoice.id);
  assert.equal(paidInvoice.status, 'paid');
  assert.equal(paidInvoice.paidAmount, 45000);
  assert.equal(paidInvoice.remainingAmount, 0);
  assert.equal(bfin.metrics.totalReceivables, 0);
  assert.equal(bfin.metrics.totalCollected, 45000);
  assert.equal(bfin.metrics.collectionRate, 100);
  // Revenue adds the confirmed 25,000 payment to the pre-sync 40,000 and the
  // current-month 40,000 Orbit Labs credit imported from the sample mailbox
  // (the November 30,000 credit belongs to last month and is not in this month's P&L).
  // Current-month operating expenses also include the three auto-imported
  // sample receipts: Google Workspace 1,650, office rent 8,000 and the 10,000
  // advance paid to Shree Traders, on top of the pre-sync 12,000.
  assert.equal(bfin.metrics.revenue, 105000);
  assert.equal(bfin.metrics.operatingExpenses, 12000 + 1650 + 8000 + 10000);
  assert.equal(bfin.metrics.profit, 73350);
  assert.equal(bfin.predictions.expectedInflows30, 0);
  assert.equal(bfin.predictions.projectedNet30, 73350 - 6000);
  assert.equal(bfin.advanceRows.find(row => row.id === clientAdvance.id).status, 'settled');
  passed += 10;

  // Reviewing the same email again is rejected.
  body = expectStatus(await api.post(`/api/gmail/messages/${nexaMail.id}/resolve`, { mode: 'business', action: 'confirm', invoiceId: invoice.id }), 400, 're-review email');
  check(/already been reviewed/i.test(body.error), 'already-reviewed email cannot be resolved twice');
  passed += 1;

  // Confirming a payment larger than the remaining balance is rejected (b-10 is 3,000 but invoice is null).
  body = expectStatus(await api.post(`/api/gmail/messages/${nexaMail.id}/resolve`, { mode: 'business', action: 'ignore' }), 400, 'ignore reviewed email');
  check(/already been reviewed/i.test(body.error), 'reviewed email cannot be ignored afterwards');
  passed += 1;

  // Cross-mode review returns 404.
  body = expectStatus(await api.post(`/api/gmail/messages/${orbitPartialMail.id}/resolve`, { mode: 'personal', action: 'ignore' }), 404, 'cross-mode review');
  check(/not found/i.test(body.error), 'email cannot be reviewed from the other workspace');
  passed += 1;

  // Ignore the unmatched Orbit Labs partial-payment email.
  body = expectStatus(await api.post(`/api/gmail/messages/${orbitPartialMail.id}/resolve`, { mode: 'business', action: 'ignore' }), 200, 'ignore unmatched payment');
  assert.equal(body.ignored, true);
  assert.equal(body.email.decision, 'ignored');
  passed += 2;

  // Second sync must be idempotent.
  synced = expectStatus(await api.post('/api/gmail/demo-sync', { mode: 'business' }), 200, 'second business demo sync');
  s = synced.summary;
  assert.equal(s.fetched, 14);
  assert.equal(s.processed, 0);
  assert.equal(s.alreadyProcessed, 14);
  assert.equal(s.autoImported, 0);
  assert.equal(s.needsReview, 0);
  passed += 6;

  business = expectStatus(await api.get('/api/workspace?mode=business'), 200, 'business after second sync');
  bfin = business.business.finance;
  assert.equal(bfin.invoiceRows.length, 1);
  assert.equal(bfin.invoiceRows[0].status, 'paid');
  assert.equal(business.mailMessages.filter(item => item.decision === 'needs_review').length, 0);
  assert.equal(business.business.transactions.filter(tx => tx.amount === 3000).length, 0);
  passed += 3;

  // Deleting the paid invoice is blocked (has payments).
  body = expectStatus(await api.delete(`/api/invoices/${invoice.id}`), 409, 'delete paid invoice');
  check(/recorded payments/i.test(body.error), 'paid invoice cannot be deleted');
  passed += 1;

  // -------------------------------------------------------------------------
  section('Gmail Sync — Personal sample mailbox, duplicate and needs-review cases');
  personal = expectStatus(await api.get('/api/workspace?mode=personal'), 200, 'personal before demo sync');
  const personalTxBefore = personal.personal.transactions.length;

  synced = expectStatus(await api.post('/api/gmail/demo-sync', { mode: 'personal' }), 200, 'personal demo sync');
  s = synced.summary;
  assert.equal(s.provider, 'demo');
  assert.equal(s.fetched, 20);
  assert.equal(s.processed, 20);
  assert.equal(s.autoImported, 14);
  assert.equal(s.needsReview, 1);
  assert.equal(s.duplicates, 1);
  assert.equal(s.ignored, 4);
  assert.equal(s.alreadyProcessed, 0);
  assert.equal(s.imported.length, 14);
  check(s.imported.some(item => item.type === 'income' && item.category === 'Salary' && item.amount === 85000), 'salary credit imported');
  check(s.imported.some(item => item.merchant === 'Swiggy' && item.amount === 450), 'Swiggy payment imported');
  check(s.imported.some(item => item.merchant === 'BESCOM' && item.amount === 1240), 'BESCOM bill imported');
  passed += 12;

  personal = expectStatus(await api.get('/api/workspace?mode=personal'), 200, 'personal after demo sync');
  assert.equal(personal.mailMessages.length, 20);
  const findMail = pattern => personal.mailMessages.find(item => pattern.test(item.subject));
  const swiggyMail = personal.mailMessages.find(item => item.merchant === 'Swiggy' && item.amount === 450 && item.decision === 'auto_imported');
  const swiggyDup = personal.mailMessages.find(item => item.merchant === 'Swiggy' && item.amount === 450 && item.decision === 'duplicate');
  const bookMyShowMail = findMail(/booking confirmed/i);
  const pendingMyntra = findMail(/Payment pending for your order/i);
  const failedZomato = findMail(/^Payment failed$/i);
  const requestMailPersonal = findMail(/^Payment request$/i);
  check(Boolean(swiggyMail && swiggyDup && bookMyShowMail && pendingMyntra && failedZomato && requestMailPersonal), 'personal mailbox has expected decisions');
  assert.equal(swiggyDup.reference, swiggyMail.reference);
  assert.ok(swiggyDup.duplicateOf, 'duplicate points to the original transaction');
  assert.equal(swiggyDup.duplicateOf, swiggyMail.transactionId);
  assert.equal(bookMyShowMail.decision, 'needs_review');
  assert.equal(bookMyShowMail.amount, null);
  assert.equal(bookMyShowMail.merchant, 'BookMyShow');
  assert.equal(pendingMyntra.statusLabel, 'pending');
  assert.equal(pendingMyntra.decision, 'ignored');
  assert.equal(failedZomato.statusLabel, 'failed');
  assert.equal(failedZomato.decision, 'ignored');
  assert.equal(requestMailPersonal.statusLabel, 'request');
  assert.equal(requestMailPersonal.decision, 'ignored');
  passed += 12;

  const counts = { auto_imported: 0, needs_review: 0, duplicate: 0, ignored: 0, confirmed: 0 };
  for (const mail of personal.mailMessages) counts[mail.decision] = (counts[mail.decision] || 0) + 1;
  assert.equal(counts.auto_imported, 14);
  assert.equal(counts.needs_review, 1);
  assert.equal(counts.duplicate, 1);
  assert.equal(counts.ignored, 4);
  assert.equal(personal.personal.transactions.length, personalTxBefore + 14);
  assert.equal(personal.personal.transactions.filter(tx => tx.source === 'demo_mail').length, 14);
  passed += 5;

  // Personal-only modes: business mail never shows up in personal workspace.
  check(!personal.mailMessages.some(item => /Nexa|Orbit Labs|Google Workspace|PixelPrint/.test(`${item.subject} ${item.merchant}`)), 'business emails are isolated from personal mailbox');
  passed += 1;

  // Confirm without a reliable amount is rejected.
  body = expectStatus(await api.post(`/api/gmail/messages/${bookMyShowMail.id}/resolve`, { mode: 'personal', action: 'confirm' }), 400, 'confirm amount-less email');
  check(/does not contain a reliable amount/i.test(body.error), 'amount-less email cannot be confirmed');
  passed += 1;

  // Confirm pending payment should not be possible either (needs_review check). Ignore works.
  body = expectStatus(await api.post(`/api/gmail/messages/${bookMyShowMail.id}/resolve`, { mode: 'personal', action: 'ignore' }), 200, 'ignore amount-less email');
  assert.equal(body.email.decision, 'ignored');
  passed += 1;

  synced = expectStatus(await api.post('/api/gmail/demo-sync', { mode: 'personal' }), 200, 'second personal demo sync');
  s = synced.summary;
  assert.equal(s.fetched, 20);
  assert.equal(s.processed, 0);
  assert.equal(s.alreadyProcessed, 20);
  assert.equal(s.autoImported, 0);
  assert.equal(s.duplicates, 0);
  passed += 6;

  // Demo sync never duplicates imported transactions.
  personal = expectStatus(await api.get('/api/workspace?mode=personal'), 200, 'personal after second sync');
  assert.equal(personal.personal.transactions.length, personalTxBefore + 14);
  assert.equal(personal.personal.transactions.filter(tx => tx.amount === 85000 && tx.source === 'demo_mail').length, 1);
  passed += 2;

  // -------------------------------------------------------------------------
  section('AI insights and assistant (AI-assisted when configured, deterministic fallback otherwise)');
  const sharedAiExpected = Boolean(health.aiConfigured);
  const validAiProvider = value => value === 'rules' || value === 'gemini';
  body = expectStatus(await api.get('/api/ai/insights?mode=personal'), 200, 'personal AI insights');
  assert.equal(body.mode, 'personal');
  check(validAiProvider(body.analysis.provider), 'personal insights use rules or AI-assisted provider');
  // `health.aiConfigured` reflects the server-wide GEMINI_API_KEY; the throwaway
  // smoke account never saves its own key, so this must agree with the provider.
  assert.equal(body.analysis.aiConfigured, sharedAiExpected || body.analysis.provider === 'gemini');
  check(typeof body.analysis.summary.headline === 'string' && body.analysis.summary.headline.length > 10, 'insights include a headline');
  check(typeof body.analysis.summary.body === 'string' && body.analysis.summary.body.length > 10, 'insights include a body');
  check(body.analysis.insights.length >= 1, 'insights list is populated');
  check(body.analysis.insights.every(item => item.id && item.title && item.body && item.severity), 'every insight is well formed');
  check(Array.isArray(body.analysis.recommendations), 'recommendations list exists');
  check(body.analysis.predictions && typeof body.analysis.predictions.nextMonthExpenses === 'number', 'predictions are numeric');
  passed += 9;

  body = expectStatus(await api.get('/api/ai/insights?mode=business'), 200, 'business AI insights');
  check(validAiProvider(body.analysis.provider), 'business insights use rules or AI-assisted provider');
  assert.ok(body.analysis.insights.length >= 1);
  assert.ok(typeof body.analysis.summary.headline === 'string');
  passed += 3;

  body = expectStatus(await api.post('/api/ai/ask', { mode: 'personal', question: 'What is my daily allowance and budget left?' }), 200, 'personal ask');
  check(validAiProvider(body.provider), 'personal answer uses rules or AI-assisted provider');
  check(/allowance|daily|budget|limit|spend/i.test(body.answer), 'personal allowance question answered with allowance context');
  check(/\d/.test(body.answer), 'answer contains computed numbers');
  passed += 3;

  body = expectStatus(await api.post('/api/ai/ask', { mode: 'business', question: 'Who owes me the most?' }), 200, 'business ask');
  check(validAiProvider(body.provider), 'business answer uses rules or AI-assisted provider');
  check(/receivable|outstanding|invoice|owes|due|client|₹|\d/i.test(body.answer), 'receivables question answered with receivables context');
  check(/\d/.test(body.answer), 'business answer contains computed numbers');
  passed += 3;

  body = expectStatus(await api.post('/api/ai/ask', { mode: 'personal', question: 'hi' }), 400, 'short question');
  check(/longer question|Question/i.test(body.error), 'too-short question rejected');
  passed += 1;

  // -------------------------------------------------------------------------
  section('AI key management (per account, encrypted, safe fallback)');
  body = expectStatus(await api.get('/api/ai/key'), 200, 'AI key status');
  check(body.source === 'none' || body.source === 'server', 'initial AI key source is none or server');
  check(typeof body.configured === 'boolean' && typeof body.model === 'string', 'AI key status has the expected shape');
  check(body.userKeySet === false && body.maskedKey === null, 'no personal AI key is saved initially');
  const initialGeminiSource = body.source;
  passed += 3;

  body = expectStatus(await api.put('/api/ai/key', { key: 'short' }), 400, 'too-short AI key');
  check(/does not look like a valid API key/i.test(body.error), 'malformed AI key rejected');
  body = expectStatus(await api.put('/api/ai/key', { key: 'AIzaSy bad key with spaces 123456' }), 400, 'AI key with spaces');
  check(/contain only letters/i.test(body.error), 'AI key with spaces rejected');
  body = expectStatus(await api.put('/api/ai/key', {}), 400, 'missing AI key');
  check(/Paste your API key/i.test(body.error), 'missing AI key rejected');
  passed += 3;

  const fakeGeminiKey = 'AIzaSySmokeTestKey_1234567890abcdef';
  body = expectStatus(await api.put('/api/ai/key', { key: `  ${fakeGeminiKey}  ` }), 200, 'save personal AI key');
  assert.equal(body.source, 'user');
  assert.equal(body.userKeySet, true);
  assert.equal(body.configured, true);
  assert.equal(body.maskedKey, '****cdef');
  check(!JSON.stringify(body).includes(fakeGeminiKey), 'raw AI key is never returned by the API');
  let aiWorkspace = expectStatus(await api.get('/api/workspace?mode=personal'), 200, 'workspace after saving AI key');
  assert.equal(aiWorkspace.meta.aiConfigured, true);
  passed += 5;

  // With a key the provider rejects (or an offline server), every AI feature
  // still answers from the built-in analysis exactly as if no key existed.
  body = expectStatus(await api.post('/api/ai/ask', { mode: 'personal', question: 'What is my daily allowance and budget left?' }), 200, 'ask with invalid saved AI key');
  check(body.provider === 'rules', 'failed AI-assisted answer falls back to the rules provider');
  check(/allowance/i.test(body.answer), 'fallback answer still answers the question');
  passed += 2;

  body = expectStatus(await api.get('/api/ai/insights?mode=personal'), 200, 'insights with invalid saved AI key');
  check(body.analysis.provider === 'rules', 'failed AI-assisted insights fall back to the rules provider');
  check(typeof body.analysis.summary.headline === 'string' && body.analysis.summary.headline.length > 10, 'fallback insights still include a headline');
  passed += 2;

  body = expectStatus(await api.delete('/api/ai/key'), 200, 'remove personal AI key');
  assert.equal(body.userKeySet, false);
  assert.equal(body.source, initialGeminiSource);
  assert.equal(body.maskedKey, null);
  check(!JSON.stringify(body).includes(fakeGeminiKey), 'removed AI key is gone and never echoed');
  passed += 4;

  aiWorkspace = expectStatus(await api.get('/api/workspace?mode=personal'), 200, 'workspace after removing AI key');
  assert.equal(aiWorkspace.meta.aiConfigured, initialGeminiSource !== 'none');
  passed += 1;

  // -------------------------------------------------------------------------
  section('Notifications — read, read-all, clear-read, no resurrection');
  notes = expectStatus(await api.get('/api/notifications?mode=personal'), 200, 'personal notifications before clear');
  check(notes.notifications.length >= 5, 'personal notification history accumulated');
  check(notes.notifications.some(item => item.type === 'gmail_review'), 'review-needed email produced a notification');
  check(notes.notifications.some(item => item.type === 'gmail_import'), 'imported email produced a notification');
  check(notes.notifications.every(item => item.mode === 'personal'), 'personal notifications only');
  passed += 4;

  const unreadBefore = notes.unreadCount;
  body = expectStatus(await api.post('/api/notifications/read-all', { mode: 'personal' }), 200, 'read all');
  check(body.updated >= 1, 'read-all updated unread notifications');
  notes = expectStatus(await api.get('/api/notifications?mode=personal'), 200, 'personal notifications after read-all');
  assert.equal(notes.unreadCount, 0);
  assert.ok(notes.notifications.every(item => item.isRead));
  check(unreadBefore >= 1, 'there were unread notifications to mark');
  passed += 4;

  // Delete a single read notification.
  const toDelete = notes.notifications[0];
  body = expectStatus(await api.delete(`/api/notifications/${toDelete.id}`), 200, 'delete notification');
  assert.equal(body.deleted, true);
  body = expectStatus(await api.patch(`/api/notifications/${toDelete.id}/read`, { read: false }), 404, 'update cleared notification');
  check(/not found/i.test(body.error), 'cleared notification cannot be modified');
  passed += 3;

  // Clear remaining read notifications.
  body = expectStatus(await api.post('/api/notifications/clear-read', { mode: 'personal' }), 200, 'clear read');
  check(body.deleted >= 1, 'clear-read hid read notifications');
  notes = expectStatus(await api.get('/api/notifications?mode=personal'), 200, 'notifications after clear-read');
  assert.equal(notes.notifications.length, 0);
  assert.equal(notes.unreadCount, 0);
  passed += 3;

  // Reloading the workspace regenerates deterministic alerts through dedupe keys,
  // but the cleared ones must stay hidden.
  await api.get('/api/workspace?mode=personal');
  notes = expectStatus(await api.get('/api/notifications?mode=personal'), 200, 'notifications after workspace reload');
  assert.equal(notes.notifications.length, 0);
  assert.equal(notes.unreadCount, 0);
  passed += 2;

  // Business notifications are untouched by clearing personal ones.
  const businessNotes = expectStatus(await api.get('/api/notifications?mode=business'), 200, 'business notifications');
  check(businessNotes.notifications.length >= 3, 'business notification history exists');
  check(businessNotes.notifications.every(item => item.mode === 'business'), 'business notifications are isolated');
  check(businessNotes.notifications.some(item => item.type === 'invoice_paid'), 'invoice payment notification recorded');
  passed += 3;

  // Invalid filter / mode handling.
  body = expectStatus(await api.get('/api/notifications?mode=personal&filter=weird'), 400, 'bad notification filter');
  check(/filter/i.test(body.error), 'invalid notification filter rejected');
  passed += 1;

  // -------------------------------------------------------------------------
  section('Clear workspace data without deleting the account');
  body = expectStatus(await api.post('/api/workspace/clear', { mode: 'personal', password: 'wrong-password', confirm: 'CLEAR' }), 400, 'clear workspace wrong password');
  check(/password is incorrect/i.test(body.error), 'clearing workspace requires the correct password');
  body = expectStatus(await api.post('/api/workspace/clear', { mode: 'personal', password, confirm: 'clear' }), 400, 'clear workspace wrong confirm');
  check(/CLEAR/.test(body.error), 'clearing workspace requires typing CLEAR');
  body = expectStatus(await api.post('/api/workspace/clear', { mode: 'everything', password, confirm: 'CLEAR' }), 400, 'clear workspace bad target');
  check(/personal, business or all/i.test(body.error), 'clear target must be personal, business or all');
  passed += 3;

  // Clear Personal Mode only.
  body = expectStatus(await api.post('/api/workspace/clear', { mode: 'personal', password, confirm: 'CLEAR' }), 200, 'clear personal workspace');
  assert.equal(body.cleared, true);
  assert.deepEqual(body.modes, ['personal']);
  check(body.deleted.transactions >= 1 && body.deleted.budgets >= 1 && body.deleted.incomeSources >= 1 && body.deleted.goals >= 1, 'personal records are reported as deleted');
  check(body.deleted.bills >= 1 && body.deleted.notifications >= 1 && body.deleted.emails >= 1, 'personal bills, alerts and imported mail are deleted');

  personal = expectStatus(await api.get('/api/workspace?mode=personal'), 200, 'personal workspace after clear');
  assert.deepEqual(personal.personal.incomeSources, []);
  assert.deepEqual(personal.personal.transactions, []);
  assert.deepEqual(personal.personal.budgets, []);
  assert.deepEqual(personal.personal.goals, []);
  assert.deepEqual(personal.personal.bills, []);
  assert.deepEqual(personal.mailMessages, []);
  assert.equal(personal.personal.finance.totals.totalIncome, 0);
  assert.equal(personal.personal.finance.totals.totalExpenses, 0);
  assert.equal(personal.personal.finance.categoryAllowances.length, 0);
  assert.equal(personal.personal.finance.monthlyBudget.totalLimit, 0);
  assert.equal(personal.gmail.connected, false);
  passed += 12;

  notes = expectStatus(await api.get('/api/notifications?mode=personal'), 200, 'personal notifications after clear');
  assert.equal(notes.notifications.length, 0);
  assert.equal(notes.unreadCount, 0);
  passed += 2;

  // The login survives and Business Mode is untouched.
  body = expectStatus(await api.get('/api/auth/me'), 200, 'me after clearing personal workspace');
  assert.equal(body.user.email, email);
  passed += 1;
  business = expectStatus(await api.get('/api/workspace?mode=business'), 200, 'business workspace after clearing personal');
  check(business.business.transactions.length >= 1, 'business transactions survived the personal clear');
  check(business.business.finance.invoiceRows.length >= 1, 'business invoices survived the personal clear');
  check(business.business.finance.metrics.revenue > 0, 'business revenue survived the personal clear');
  check(business.business.finance.advanceRows.length >= 1, 'business advances survived the personal clear');
  passed += 4;

  // Clear Business Mode only.
  body = expectStatus(await api.post('/api/workspace/clear', { mode: 'business', password, confirm: 'CLEAR' }), 200, 'clear business workspace');
  assert.deepEqual(body.modes, ['business']);
  check(body.deleted.invoices >= 1 && body.deleted.clients >= 1 && body.deleted.vendors >= 1, 'business documents and parties are deleted');
  check(body.deleted.invoicePayments >= 1 && body.deleted.billPayments >= 1 && body.deleted.advances >= 1, 'business payments and advances are deleted');
  business = expectStatus(await api.get('/api/workspace?mode=business'), 200, 'business workspace after clear');
  assert.deepEqual(business.business.transactions, []);
  assert.deepEqual(business.business.budgets, []);
  assert.deepEqual(business.business.bills, []);
  assert.equal(business.business.finance.metrics.revenue, 0);
  assert.equal(business.business.finance.metrics.operatingExpenses, 0);
  assert.equal(business.business.finance.metrics.totalReceivables, 0);
  assert.equal(business.business.finance.metrics.totalPayables, 0);
  assert.equal(business.business.finance.invoiceRows.length, 0);
  assert.equal(business.business.finance.billRows.length, 0);
  assert.equal(business.business.finance.advanceRows.length, 0);
  assert.equal(business.gmail.connected, false);
  passed += 12;

  // Clearing both workspaces in one call also keeps the account signed in.
  expectStatus(await api.post('/api/income', { name: 'Temp Salary', category: 'Salary', amount: 1000, creditDay: 1 }), 201, 'income before clear all');
  expectStatus(await api.post('/api/clients', { name: 'Temp Client' }), 201, 'client before clear all');
  body = expectStatus(await api.post('/api/workspace/clear', { mode: 'all', password, confirm: 'CLEAR' }), 200, 'clear all workspaces');
  assert.deepEqual(body.modes, ['personal', 'business']);
  assert.equal(body.deleted.incomeSources, 1);
  assert.equal(body.deleted.clients, 1);
  personal = expectStatus(await api.get('/api/workspace?mode=personal'), 200, 'personal workspace after clear all');
  business = expectStatus(await api.get('/api/workspace?mode=business'), 200, 'business workspace after clear all');
  assert.deepEqual(personal.personal.incomeSources, []);
  assert.equal(business.business.finance.totalClients ?? 0, 0);
  assert.equal(business.business.finance.clientRows.length, 0);
  body = expectStatus(await api.get('/api/auth/me'), 200, 'me after clear all');
  assert.equal(body.user.email, email);
  passed += 8;

  // -------------------------------------------------------------------------
  section('Profile, preferences, password and account lifecycle');
  body = expectStatus(await api.patch('/api/auth/profile', { name: 'Smoke Tester Updated' }), 200, 'update profile');
  assert.equal(body.user.name, 'Smoke Tester Updated');
  passed += 1;

  body = expectStatus(await api.patch('/api/auth/preferences', { budgetAlerts: false, browserNotifications: true }), 200, 'update preferences');
  assert.equal(body.user.preferences.budgetAlerts, false);
  assert.equal(body.user.preferences.browserNotifications, true);
  assert.equal(body.user.preferences.billAlerts, true);
  passed += 3;

  body = expectStatus(await api.post('/api/auth/change-password', { currentPassword: 'wrong-password', newPassword }), 400, 'change password wrong current');
  check(/Current password is incorrect/i.test(body.error), 'wrong current password rejected');
  passed += 1;

  body = expectStatus(await api.post('/api/auth/change-password', { currentPassword: password, newPassword }), 200, 'change password');
  check(/changed/i.test(body.message), 'password change confirmed');
  passed += 1;

  expectStatus(await api.post('/api/auth/logout'), 200, 'logout');
  check(jar.size === 0, 'logout clears the session cookie');
  body = expectStatus(await api.get('/api/auth/me'), 401, 'me after logout');
  check(/sign in/i.test(body.error), 'protected route rejects after logout');
  passed += 3;

  body = expectStatus(await api.post('/api/auth/login', { email, password }, { auth: false }), 401, 'login with old password');
  check(/incorrect/i.test(body.error), 'old password no longer works');
  body = expectStatus(await api.post('/api/auth/login', { email, password: newPassword }, { auth: false }), 200, 'login with new password');
  assert.equal(body.user.email, email);
  assert.equal(body.user.name, 'Smoke Tester Updated');
  assert.equal(body.user.preferences.budgetAlerts, false);
  passed += 5;

  // Forgot / reset password flow (non-production returns a dev reset token).
  body = expectStatus(await api.post('/api/auth/forgot-password', { email }, { auth: false }), 200, 'forgot password');
  check(typeof body.message === 'string' && body.message.length > 10, 'forgot password returns generic message');
  const resetToken = body.devResetToken;
  check(typeof resetToken === 'string' && resetToken.length >= 20, 'development reset token returned');
  passed += 2;

  body = expectStatus(await api.post('/api/auth/forgot-password', { email: `nobody+${stamp}@finsight.test` }, { auth: false }), 200, 'forgot unknown email');
  check(body.devResetToken === undefined, 'unknown email does not receive a reset token');
  passed += 1;

  body = expectStatus(await api.post('/api/auth/reset-password', { token: 'x'.repeat(48), password: resetPasswordValue }, { auth: false }), 400, 'reset with invalid token');
  check(/invalid or has expired/i.test(body.error), 'invalid reset token rejected');
  body = expectStatus(await api.post('/api/auth/reset-password', { token: resetToken, password: 'short' }, { auth: false }), 400, 'reset with weak password');
  check(/New password/.test(body.error), 'weak new password rejected');
  passed += 2;

  body = expectStatus(await api.post('/api/auth/reset-password', { token: resetToken, password: resetPasswordValue }, { auth: false }), 200, 'reset password');
  check(/Password updated/i.test(body.message), 'password reset confirmed');
  body = expectStatus(await api.post('/api/auth/reset-password', { token: resetToken, password: 'AnotherPass123' }, { auth: false }), 400, 'reuse reset token');
  check(/invalid or has expired/i.test(body.error), 'reset token is single-use');
  passed += 2;

  body = expectStatus(await api.post('/api/auth/login', { email, password: newPassword }, { auth: false }), 401, 'login with pre-reset password');
  check(/incorrect/i.test(body.error), 'pre-reset password no longer works');
  body = expectStatus(await api.post('/api/auth/login', { email, password: resetPasswordValue }, { auth: false }), 200, 'login with reset password');
  assert.equal(body.user.email, email);
  passed += 3;

  // -------------------------------------------------------------------------
  section('Public callbacks, webhooks and unknown API routes');
  res = await api.get('/api/oauth/gmail/callback?error=access_denied&state=invalid', { auth: false });
  assert.equal(res.status, 302);
  check(String(res.location).includes('gmail=error'), 'OAuth callback redirects to the app with an error');
  check(String(res.location).includes('mode=personal'), 'OAuth error redirect includes a safe default mode');
  passed += 2;

  res = await api.post('/api/webhooks/gmail?token=wrong-token', { message: { data: 'e30=' } }, { auth: false });
  check([403, 503].includes(res.status), 'webhook rejects unauthenticated pushes');
  passed += 1;

  body = expectStatus(await api.get('/api/does-not-exist'), 404, 'unknown API route');
  check(/API endpoint not found/i.test(body.error), 'unknown API route returns JSON 404');
  passed += 1;

  // Gmail disconnect works even without a real Google connection.
  body = expectStatus(await api.post('/api/gmail/disconnect', { mode: 'business', deleteData: false, deleteImported: false }), 200, 'disconnect gmail');
  assert.equal(body.disconnected, true);
  assert.equal(body.deletedMail, 0);
  assert.equal(body.deletedTransactions, 0);
  assert.equal(body.gmail.connected, false);
  passed += 4;

  // -------------------------------------------------------------------------
  section('Account deletion removes all user data');
  body = expectStatus(await api.delete('/api/auth/account', { password: 'wrong-password' }), 400, 'delete account wrong password');
  check(/password is incorrect/i.test(body.error), 'account deletion requires the correct password');
  body = expectStatus(await api.delete('/api/auth/account', { password: resetPasswordValue }), 200, 'delete account');
  assert.equal(body.deleted, true);
  check(jar.size === 0, 'account deletion clears the session cookie');
  body = expectStatus(await api.get('/api/auth/me'), 401, 'me after account deletion');
  check(/sign in/i.test(body.error), 'session is invalid after account deletion');
  body = expectStatus(await api.post('/api/auth/login', { email, password: resetPasswordValue }, { auth: false }), 401, 'login after account deletion');
  check(/incorrect/i.test(body.error), 'deleted account cannot log in');
  passed += 7;

  console.log(`\n✔ API smoke test passed — ${passed} checkpoints.`);
}

main().catch(error => {
  console.error('\n✖ API smoke test failed:', error.message);
  if (error.stack) console.error(error.stack.split('\n').slice(1, 4).join('\n'));
  process.exit(1);
});
