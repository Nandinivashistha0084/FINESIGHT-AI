/** Client-side mirrors of server/finance/constants.js (kept intentionally in sync). */

export const EXPENSE_CATEGORIES = {
  personal: [
    { name: 'Food & Dining', color: '#f59e0b' },
    { name: 'Shopping', color: '#8b5cf6' },
    { name: 'Transportation', color: '#3b82f6' },
    { name: 'Rent', color: '#6366f1' },
    { name: 'Electricity', color: '#eab308' },
    { name: 'Entertainment', color: '#ec4899' },
    { name: 'Education', color: '#0ea5e9' },
    { name: 'Healthcare', color: '#14b8a6' },
    { name: 'Groceries', color: '#22c55e' },
    { name: 'Subscriptions', color: '#f97316' },
    { name: 'Travel', color: '#84cc16' },
    { name: 'Investments', color: '#64748b' },
    { name: 'Other', color: '#94a3b8' },
  ],
  business: [
    { name: 'Payroll', color: '#6366f1' },
    { name: 'Rent', color: '#8b5cf6' },
    { name: 'Utilities', color: '#eab308' },
    { name: 'Marketing', color: '#ec4899' },
    { name: 'Inventory', color: '#f97316' },
    { name: 'Vendor Payments', color: '#0ea5e9' },
    { name: 'Software & SaaS', color: '#14b8a6' },
    { name: 'Professional Services', color: '#22c55e' },
    { name: 'Travel', color: '#84cc16' },
    { name: 'Other Expense', color: '#94a3b8' },
  ],
};

export const INCOME_CATEGORIES = {
  personal: [
    { name: 'Salary', color: '#10b981' },
    { name: 'Freelance', color: '#3b82f6' },
    { name: 'Business', color: '#8b5cf6' },
    { name: 'Rental', color: '#f59e0b' },
    { name: 'Investments', color: '#14b8a6' },
    { name: 'Refund & Cashback', color: '#22c55e' },
    { name: 'Other Income', color: '#64748b' },
  ],
  business: [
    { name: 'Client Payments', color: '#10b981' },
    { name: 'Product Sales', color: '#3b82f6' },
    { name: 'Consulting', color: '#8b5cf6' },
    { name: 'Other Income', color: '#64748b' },
  ],
};

export const PAYMENT_METHODS = [
  'UPI',
  'Credit Card',
  'Debit Card',
  'Net Banking',
  'Bank Transfer',
  'Cash',
  'Wallet',
  'Auto Debit',
  'Cheque',
  'Other',
];

export const FREQUENCIES = [
  { value: 'weekly', label: 'Weekly' },
  { value: 'monthly', label: 'Monthly' },
  { value: 'quarterly', label: 'Quarterly' },
  { value: 'yearly', label: 'Yearly' },
  { value: 'one-time', label: 'One-time' },
];

export const GOAL_COLORS = ['#10b981', '#0ea5e9', '#8b5cf6', '#f59e0b', '#ec4899', '#14b8a6', '#6366f1', '#f97316'];

export const BUDGET_COLORS = ['#10b981', '#0ea5e9', '#8b5cf6', '#f59e0b', '#ec4899', '#14b8a6', '#6366f1', '#f97316', '#64748b'];

export const ALL_CATEGORY_COLORS = Object.fromEntries(
  [
    ...EXPENSE_CATEGORIES.personal,
    ...INCOME_CATEGORIES.personal,
    ...EXPENSE_CATEGORIES.business,
    ...INCOME_CATEGORIES.business,
  ].map(category => [category.name, category.color])
);

export const BUDGET_STATUS = {
  on_track: { label: 'On track', tone: 'success', bar: 'bar-green' },
  warning: { label: 'Watch · 80%+ used', tone: 'warning', bar: 'bar-amber' },
  limit_reached: { label: 'Limit reached', tone: 'warning', bar: 'bar-amber' },
  exceeded: { label: 'Over budget', tone: 'danger', bar: 'bar-red' },
  unbudgeted: { label: 'No budget', tone: 'neutral', bar: 'bar-slate' },
};

export const GOAL_STATUS = {
  achieved: { label: 'Achieved', tone: 'success' },
  on_track: { label: 'On track', tone: 'success' },
  behind: { label: 'Behind schedule', tone: 'warning' },
  active: { label: 'In progress', tone: 'info' },
};

export const DOCUMENT_STATUS = {
  paid: { label: 'Paid', tone: 'success', bar: 'bar-green' },
  partial: { label: 'Partially paid', tone: 'info', bar: 'bar-blue' },
  overdue: { label: 'Overdue', tone: 'danger', bar: 'bar-red' },
  unpaid: { label: 'Unpaid', tone: 'warning', bar: 'bar-amber' },
};

export const INVOICE_STATUS_FILTERS = [
  { value: 'all', label: 'All' },
  { value: 'unpaid', label: 'Unpaid' },
  { value: 'partial', label: 'Partial' },
  { value: 'overdue', label: 'Overdue' },
  { value: 'paid', label: 'Paid' },
];

export const MAIL_DECISIONS = {
  auto_imported: { label: 'Auto-imported', tone: 'success' },
  confirmed: { label: 'Confirmed', tone: 'success' },
  needs_review: { label: 'Needs review', tone: 'warning' },
  duplicate: { label: 'Duplicate skipped', tone: 'info' },
  ignored: { label: 'Ignored', tone: 'neutral' },
};

export const MAIL_STATUS = {
  success: { label: 'Payment successful', tone: 'success' },
  received: { label: 'Money received', tone: 'success' },
  pending: { label: 'Pending', tone: 'warning' },
  initiated: { label: 'Initiated', tone: 'info' },
  request: { label: 'Payment request', tone: 'warning' },
  failed: { label: 'Failed', tone: 'danger' },
  invoice: { label: 'Invoice document', tone: 'violet' },
  unknown: { label: 'Unclear', tone: 'neutral' },
};

export const PREFERENCE_ITEMS = [
  { key: 'budgetAlerts', title: 'Budget alerts', desc: 'Warn when a category reaches 80% or exceeds its budget.' },
  { key: 'goalAlerts', title: 'Savings goal alerts', desc: 'Updates when a goal is achieved or falls behind schedule.' },
  { key: 'billAlerts', title: 'Bill reminders', desc: 'Reminders for upcoming and overdue recurring bills.' },
  { key: 'paymentAlerts', title: 'Invoice & vendor bill alerts', desc: 'Receivables and payables that are overdue or due soon.' },
  { key: 'gmailAlerts', title: 'Gmail sync alerts', desc: 'Tell me when synced mail needs review or is imported.' },
  { key: 'aiRecommendations', title: 'AI recommendations', desc: 'Allow FinSight to surface optimisation suggestions.' },
  { key: 'monthlySummary', title: 'Monthly summary', desc: 'A wrap-up of income, spending and savings each month.' },
];

export const VENDOR_CATEGORIES = [
  'General',
  'Supplies',
  'Logistics',
  'Software & SaaS',
  'Marketing',
  'Professional Services',
  'Rent',
  'Utilities',
  'Inventory',
  'Other',
];

export const SOURCE_LABELS = {
  manual: 'Manual',
  gmail: 'Gmail',
  demo_mail: 'Sample mailbox',
  recurring_bill: 'Recurring bill',
  invoice_payment: 'Invoice payment',
  vendor_bill_payment: 'Vendor bill payment',
  advance: 'Advance',
};

export const PAYMENT_KIND_LABELS = {
  advance: 'Advance',
  partial: 'Part payment',
  final: 'Final payment',
};

export const ADVANCE_STATUS = {
  open: { label: 'Open', tone: 'warning' },
  partially_settled: { label: 'Partially applied', tone: 'info' },
  settled: { label: 'Settled', tone: 'success' },
};

export const INSIGHT_ICONS = {
  sparkles: 'Sparkles',
  'trending-up': 'TrendingUp',
  'trending-down': 'TrendingDown',
  'alert-triangle': 'AlertTriangle',
  clock: 'Clock',
  target: 'Target',
  wallet: 'Wallet',
  'check-circle': 'CheckCircle2',
  receipt: 'Receipt',
  mail: 'Mail',
};

export const modeLabel = mode => (mode === 'business' ? 'Business' : 'Personal');

export function categoriesFor(mode, type = 'expense') {
  const bucket = mode === 'business' ? 'business' : 'personal';
  return type === 'income' ? INCOME_CATEGORIES[bucket] : EXPENSE_CATEGORIES[bucket];
}

export function categoryColor(category) {
  return ALL_CATEGORY_COLORS[category] || '#64748b';
}

export function goalColor(goal, index = 0) {
  return goal?.color || GOAL_COLORS[index % GOAL_COLORS.length];
}

export function chartColor(key) {
  const map = {
    income: 'var(--chart-1)',
    revenue: 'var(--chart-1)',
    expenses: 'var(--chart-2)',
    savings: 'var(--chart-4)',
    profit: 'var(--chart-3)',
    flexible: 'var(--chart-1)',
    fixed: 'var(--chart-3)',
    spending: 'var(--chart-4)',
  };
  return map[key] || 'var(--chart-1)';
}
