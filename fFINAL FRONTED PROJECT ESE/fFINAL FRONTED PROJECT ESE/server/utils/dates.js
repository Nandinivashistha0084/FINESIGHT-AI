/** Date-only helpers. Calendar dates are stored as YYYY-MM-DD and calculated in UTC. */
export function todayInTimeZone(timeZone = process.env.APP_TIME_ZONE || 'Asia/Kolkata', now = new Date()) {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(now);
    const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
    return `${values.year}-${values.month}-${values.day}`;
  } catch {
    return now.toISOString().slice(0, 10);
  }
}

export function parseDateOnly(value) {
  const [year, month, day] = String(value).slice(0, 10).split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day));
}

export function formatDateOnly(date) {
  return date.toISOString().slice(0, 10);
}

export function addDays(date, days) {
  const parsed = parseDateOnly(date);
  parsed.setUTCDate(parsed.getUTCDate() + days);
  return formatDateOnly(parsed);
}

export function addMonths(date, months) {
  const [year, month, day] = String(date).slice(0, 10).split('-').map(Number);
  const target = new Date(Date.UTC(year, month - 1 + months, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(day, lastDay));
  return formatDateOnly(target);
}

export function diffDays(fromDate, toDate) {
  return Math.round((parseDateOnly(toDate) - parseDateOnly(fromDate)) / 86400000);
}

export function daysInMonth(monthKey) {
  const [year, month] = String(monthKey).split('-').map(Number);
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function monthKeyOf(date) {
  return String(date).slice(0, 7);
}

export function monthBounds(monthKey) {
  return {
    start: `${monthKey}-01`,
    end: `${monthKey}-${String(daysInMonth(monthKey)).padStart(2, '0')}`,
  };
}

export function shiftMonth(monthKey, delta) {
  const [year, month] = String(monthKey).split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1 + delta, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function monthLabel(monthKey, { short = true } = {}) {
  const [year, month] = String(monthKey).split('-').map(Number);
  return new Intl.DateTimeFormat('en-IN', {
    month: short ? 'short' : 'long',
    year: short ? '2-digit' : 'numeric',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(year, month - 1, 1)));
}

export function lastMonthKeys(count, fromMonth) {
  return Array.from({ length: count }, (_, index) => shiftMonth(fromMonth, index - (count - 1)));
}

export function isDateString(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
}
