/** Shared request helpers. Validation stays at the API boundary. */
export const asyncRoute = handler => (req, res, next) =>
  Promise.resolve(handler(req, res, next)).catch(next);

export function badRequest(message) {
  const error = new Error(message);
  error.status = 400;
  error.expose = true;
  return error;
}

export function httpError(status, message) {
  const error = new Error(message);
  error.status = status;
  error.expose = true;
  return error;
}

export function notFound(message = 'The requested record was not found.') {
  return httpError(404, message);
}

export function cleanAmount(value, { allowZero = false } = {}) {
  if (value === null || value === undefined || value === '' || typeof value === 'boolean') {
    throw badRequest('Enter a valid amount.');
  }
  const amount = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(amount) || (allowZero ? amount < 0 : amount <= 0) || amount > 999999999999.99) {
    throw badRequest(allowZero
      ? 'Amount must be zero or greater and within the supported limit.'
      : 'Amount must be greater than zero and within the supported limit.');
  }
  const rounded = Math.round((amount + Number.EPSILON) * 100) / 100;
  if (!allowZero && rounded <= 0) throw badRequest('Amount must be at least ₹0.01.');
  return rounded;
}

export function cleanText(value, label, maxLength, { required = true, fallback = '' } = {}) {
  if (typeof value !== 'string') {
    if (!required && (value === null || value === undefined || value === '')) return fallback;
    throw badRequest(`${label} must be text.`);
  }
  const text = value.trim();
  if (required && !text) throw badRequest(`${label} is required.`);
  if (text.length > maxLength) throw badRequest(`${label} must be ${maxLength} characters or fewer.`);
  return text || fallback;
}

export function cleanEmail(value, label = 'Email address', { optional = false } = {}) {
  const email = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (!email && optional) return '';
  if (!email || email.length > 255 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
    throw badRequest(`${label} is invalid.`);
  }
  return email;
}

export function cleanDate(value, label = 'Date', { optional = false } = {}) {
  if ((value === null || value === undefined || value === '') && optional) return null;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw badRequest(`${label} must use YYYY-MM-DD format.`);
  }
  const [year, month, day] = value.split('-').map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  if (
    parsed.getUTCFullYear() !== year
    || parsed.getUTCMonth() !== month - 1
    || parsed.getUTCDate() !== day
  ) {
    throw badRequest(`${label} is not a valid calendar date.`);
  }
  return value;
}

export function cleanUuid(value, label = 'Record ID') {
  if (
    typeof value !== 'string'
    || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)
  ) {
    throw badRequest(`${label} is invalid.`);
  }
  return value;
}

export function cleanInt(value, label, { min = 0, max = 100, fallback } = {}) {
  if ((value === null || value === undefined || value === '') && fallback !== undefined) return fallback;
  const number = typeof value === 'number' ? value : Number(value);
  if (!Number.isInteger(number) || number < min || number > max) {
    throw badRequest(`${label} must be a whole number between ${min} and ${max}.`);
  }
  return number;
}

export function cleanEnum(value, label, allowed, { optional = false } = {}) {
  if ((value === null || value === undefined || value === '') && optional) return null;
  if (!allowed.includes(value)) throw badRequest(`${label} must be one of: ${allowed.join(', ')}.`);
  return value;
}

export function cleanMode(value, { optional = false } = {}) {
  return cleanEnum(value, 'Workspace mode', ['personal', 'business'], { optional });
}

export function cleanBoolean(value, fallback = false) {
  if (value === undefined || value === null) return fallback;
  if (typeof value === 'boolean') return value;
  if (value === 'true') return true;
  if (value === 'false') return false;
  return Boolean(value);
}

/** Every private query is scoped to the account authenticated by requireAuth. */
export const userId = req => req.user.id;
