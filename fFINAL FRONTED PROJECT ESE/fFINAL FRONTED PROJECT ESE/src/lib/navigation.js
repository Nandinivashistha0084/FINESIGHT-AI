import {
  Bell,
  FileBarChart,
  Landmark,
  LayoutDashboard,
  Mail,
  PieChart,
  ReceiptText,
  Settings,
  Sparkles,
  Target,
  Wallet,
} from 'lucide-react';

/**
 * Sidebar navigation + topbar copy for the personal workspace.
 * `key` is also the URL segment: /personal/<key>.
 */
export const NAVIGATION = [
  {
    label: 'Workspace',
    items: [
      { key: 'overview', label: 'Overview', icon: LayoutDashboard, title: 'Overview', sub: 'Your money at a glance for this month' },
      { key: 'daily', label: 'Daily Tracker', icon: Wallet, title: 'Daily Spending Tracker', sub: 'A safe-to-spend allowance that updates as you spend' },
      { key: 'insights', label: 'AI Insights', icon: Sparkles, title: 'AI Insights', sub: 'Personalised observations and a finance assistant' },
    ],
  },
  {
    label: 'Money',
    items: [
      { key: 'income', label: 'Income', icon: Landmark, title: 'Income', sub: 'Salary, freelance and other money coming in' },
      { key: 'expenses', label: 'Income & Expenses', icon: ReceiptText, title: 'Income & Expenses', sub: 'Every transaction in your workspace' },
      { key: 'budgets', label: 'Budget Planner', icon: PieChart, title: 'Budget Planner', sub: 'Monthly limits by category with live pacing' },
      { key: 'goals', label: 'Goals & Bills', icon: Target, title: 'Savings Goals & Bills', sub: 'Track goals, contributions and recurring bills' },
    ],
  },
  {
    label: 'Tools',
    items: [
      { key: 'gmail', label: 'Gmail Sync', icon: Mail, title: 'Gmail Sync', sub: 'Turn bank alerts and receipts into transactions — with review' },
      { key: 'reports', label: 'Reports', icon: FileBarChart, title: 'Reports', sub: 'Printable monthly statements and CSV exports' },
      { key: 'notifications', label: 'Notifications', icon: Bell, title: 'Notification Center', sub: 'Alerts, reminders and monthly summaries' },
      { key: 'settings', label: 'Settings', icon: Settings, title: 'Settings', sub: 'Profile, preferences, security and data' },
    ],
  },
];

export function navFor() {
  return NAVIGATION;
}

export function findNavItem(page) {
  for (const group of NAVIGATION) {
    const found = group.items.find(item => item.key === page);
    if (found) return found;
  }
  return null;
}

export function validPages() {
  return NAVIGATION.flatMap(group => group.items.map(item => item.key));
}
