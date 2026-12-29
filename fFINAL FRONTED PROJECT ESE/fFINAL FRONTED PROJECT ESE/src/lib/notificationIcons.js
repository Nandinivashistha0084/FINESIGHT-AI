import {
  Bell,
  FileBarChart,
  FileText,
  HandCoins,
  Mail,
  PieChart,
  Receipt,
  ReceiptText,
  Sparkles,
  Target,
} from 'lucide-react';

/** Pick a Lucide icon for a notification `type` produced by the server. */
export function notificationIcon(type = '') {
  const key = String(type);
  if (key.startsWith('budget') || key === 'daily_limit' || key === 'monthly_budget_exceeded') return PieChart;
  if (key.startsWith('goal')) return Target;
  if (key === 'monthly_summary') return FileBarChart;
  if (key === 'ai_recommendation') return Sparkles;
  if (key.startsWith('gmail')) return Mail;
  if (key.startsWith('advance')) return HandCoins;
  if (key === 'bill_payment' || key === 'vendor_payment_pending') return ReceiptText;
  if (key.startsWith('bill')) return Receipt;
  if (key.startsWith('payment') || key.startsWith('invoice') || key.startsWith('partial') || key === 'duplicate_payment') {
    return FileText;
  }
  return Bell;
}

export const NOTIFICATION_TONES = {
  critical: 'danger',
  warning: 'warning',
  success: 'success',
  info: 'info',
};
