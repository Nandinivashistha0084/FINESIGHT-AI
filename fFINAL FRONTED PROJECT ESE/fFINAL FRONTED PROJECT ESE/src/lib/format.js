const wholeRupees = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 0,
});
const paiseRupees = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/**
 * Format a number as Indian rupees. Whole amounts drop the ".00".
 * `sign: true` prefixes positive amounts with "+".
 */
export function inr(value, { paise = false, sign = false } = {}) {
  const numeric = Number(value);
  const amount = Number.isFinite(numeric) ? Math.round(numeric * 100) / 100 : 0;
  const whole = Math.abs(amount - Math.round(amount)) < 0.005;
  const formatted = paise || !whole ? paiseRupees.format(Math.abs(amount)) : wholeRupees.format(Math.abs(amount));
  const prefix = amount < 0 ? '\u2212' : sign && amount > 0 ? '+' : '';
  return `${prefix}${formatted}`;
}

/** Compact Indian notation for chart axes: ₹0, ₹12k, ₹1.2L, ₹1.5Cr. */
export function inrCompact(value) {
  const numeric = Number(value) || 0;
  const abs = Math.abs(numeric);
  const sign = numeric < 0 ? '\u2212' : '';
  if (abs >= 1e7) return `${sign}₹${trimZero(abs / 1e7)}Cr`;
  if (abs >= 1e5) return `${sign}₹${trimZero(abs / 1e5)}L`;
  if (abs >= 1e3) return `${sign}₹${trimZero(abs / 1e3)}k`;
  return `${sign}₹${Math.round(abs)}`;
}

function trimZero(value) {
  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

export function num(value) {
  return new Intl.NumberFormat('en-IN').format(Number(value) || 0);
}

export function pct(value) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return '0%';
  return `${Math.round(numeric * 10) / 10}%`;
}

export function clampPercent(value) {
  const numeric = Number(value) || 0;
  return Math.max(0, Math.min(100, numeric));
}

function parseDateOnly(value) {
  if (!value) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value));
  if (!match) return null;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12));
  return Number.isNaN(date.getTime()) ? null : date;
}

/** "2026-12-21" → "21 Dec 2026". */
export function formatDate(value, { short = false, year = true } = {}) {
  const date = value instanceof Date ? value : parseDateOnly(value);
  if (!date) return '—';
  try {
    return new Intl.DateTimeFormat('en-IN', {
      day: 'numeric',
      month: short ? 'short' : 'short',
      year: year ? 'numeric' : undefined,
      timeZone: 'UTC',
    }).format(date);
  } catch {
    return String(value);
  }
}

/** "2026-12-21" → "21 December 2026". */
export function formatDateLong(value) {
  const date = parseDateOnly(value);
  if (!date) return '—';
  try {
    return new Intl.DateTimeFormat('en-IN', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(date);
  } catch {
    return String(value);
  }
}

export function formatDateTime(value) {
  if (!value) return '—';
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  try {
    return new Intl.DateTimeFormat('en-IN', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    }).format(date);
  } catch {
    return String(value);
  }
}

export function timeAgo(value) {
  if (!value) return '';
  const date = value instanceof Date ? value : new Date(value);
  const diff = Date.now() - date.getTime();
  if (Number.isNaN(diff)) return '';
  if (diff < 45_000) return 'just now';
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return formatDate(date, { short: true });
}

/** Local calendar date as YYYY-MM-DD (client-side default for date inputs). */
export function localDate(offsetDays = 0) {
  const now = new Date();
  now.setDate(now.getDate() + offsetDays);
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function addDaysToDate(value, days) {
  const date = parseDateOnly(value) || parseDateOnly(localDate());
  if (!date) return localDate();
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function monthLabelFromKey(monthKey, { short = false } = {}) {
  if (!monthKey) return '';
  const date = parseDateOnly(`${monthKey}-01`);
  if (!date) return monthKey;
  try {
    return new Intl.DateTimeFormat('en-IN', {
      month: short ? 'short' : 'long',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(date);
  } catch {
    return monthKey;
  }
}

export function initials(name = '') {
  const parts = String(name).trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'FS';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function firstName(name = '') {
  return String(name).trim().split(/\s+/)[0] || 'there';
}

export function greeting() {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

/** Stable non-cryptographic colour pick from a string (for category avatars). */
export function colorForText(text = '') {
  const palette = ['#10b981', '#0ea5e9', '#8b5cf6', '#f59e0b', '#ec4899', '#14b8a6', '#6366f1', '#84cc16', '#f97316', '#64748b'];
  let hash = 0;
  for (let i = 0; i < text.length; i += 1) hash = (hash * 31 + text.charCodeAt(i)) >>> 0;
  return palette[hash % palette.length];
}

/** Soft background + strong text colour pair for avatars, from a hex base. */
export function softTone(hex = '#10b981') {
  return { background: `${hex}1f`, color: hex };
}
