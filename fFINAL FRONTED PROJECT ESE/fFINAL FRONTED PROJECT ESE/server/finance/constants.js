export const PERSONAL_EXPENSE_CATEGORIES = [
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
];

export const PERSONAL_INCOME_CATEGORIES = [
  { name: 'Salary', color: '#10b981' },
  { name: 'Freelance', color: '#3b82f6' },
  { name: 'Business', color: '#8b5cf6' },
  { name: 'Rental', color: '#f59e0b' },
  { name: 'Investments', color: '#14b8a6' },
  { name: 'Refund & Cashback', color: '#22c55e' },
  { name: 'Other Income', color: '#64748b' },
];

export const BUSINESS_EXPENSE_CATEGORIES = [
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
];

export const BUSINESS_INCOME_CATEGORIES = [
  { name: 'Client Payments', color: '#10b981' },
  { name: 'Product Sales', color: '#3b82f6' },
  { name: 'Consulting', color: '#8b5cf6' },
  { name: 'Other Income', color: '#64748b' },
];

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

export const FIXED_SUGGESTED_CATEGORIES = ['Rent', 'Electricity', 'Education', 'Healthcare', 'Payroll', 'Utilities'];

export const CATEGORY_COLORS = Object.fromEntries(
  [
    ...PERSONAL_EXPENSE_CATEGORIES,
    ...PERSONAL_INCOME_CATEGORIES,
    ...BUSINESS_EXPENSE_CATEGORIES,
    ...BUSINESS_INCOME_CATEGORIES,
  ].map(category => [category.name, category.color])
);

export function categoriesFor(mode, type = 'expense') {
  if (mode === 'business') {
    return type === 'income' ? BUSINESS_INCOME_CATEGORIES : BUSINESS_EXPENSE_CATEGORIES;
  }
  return type === 'income' ? PERSONAL_INCOME_CATEGORIES : PERSONAL_EXPENSE_CATEGORIES;
}

export function categoryColor(category) {
  return CATEGORY_COLORS[category] || '#64748b';
}

export function isKnownCategory(mode, type, category) {
  return categoriesFor(mode, type).some(item => item.name === category);
}

export const DEFAULT_NOTIFICATION_PREFERENCES = {
  budgetAlerts: true,
  goalAlerts: true,
  billAlerts: true,
  paymentAlerts: true,
  gmailAlerts: true,
  aiRecommendations: true,
  monthlySummary: true,
  browserNotifications: false,
};

export const FREQUENCIES = ['weekly', 'monthly', 'quarterly', 'yearly', 'one-time'];
