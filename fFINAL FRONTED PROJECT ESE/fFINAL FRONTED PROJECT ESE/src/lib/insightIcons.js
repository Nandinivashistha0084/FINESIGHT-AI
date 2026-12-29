import {
  AlertOctagon,
  AlertTriangle,
  BadgeCheck,
  CalendarClock,
  CircleDollarSign,
  Clock,
  Gauge,
  HandCoins,
  Landmark,
  LineChart,
  PiggyBank,
  Receipt,
  Sparkles,
  Target,
  TrendingDown,
  TrendingUp,
  Trophy,
  WalletCards,
} from 'lucide-react';

/** Maps the kebab-case icon names returned by the AI analysis API to Lucide components. */
const ICONS = {
  'alert-octagon': AlertOctagon,
  'alert-triangle': AlertTriangle,
  'badge-check': BadgeCheck,
  'calendar-clock': CalendarClock,
  gauge: Gauge,
  'hand-coins': HandCoins,
  landmark: Landmark,
  'line-chart': LineChart,
  'piggy-bank': PiggyBank,
  receipt: Receipt,
  sparkles: Sparkles,
  target: Target,
  'trending-down': TrendingDown,
  'trending-up': TrendingUp,
  trophy: Trophy,
  'user-round-clock': Clock,
  'wallet-cards': WalletCards,
  coins: CircleDollarSign,
};

export function insightIcon(name) {
  return ICONS[String(name || '').toLowerCase()] || Sparkles;
}

export const SEVERITY_TONE = {
  critical: 'danger',
  warning: 'warning',
  success: 'success',
  info: 'info',
};

export function severityTone(severity) {
  return SEVERITY_TONE[severity] || 'info';
}
