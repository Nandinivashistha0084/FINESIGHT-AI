import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { pool } from './db/pool.js';
import { cleanEmail, cleanText, badRequest, httpError } from './utils/http.js';
import { randomToken, sha256 } from './utils/crypto.js';
import { DEFAULT_NOTIFICATION_PREFERENCES } from './finance/constants.js';
import { mapUser } from './utils/serializers.js';

const COOKIE_NAME = 'finsight_session';
const TOKEN_TTL = '7d';

function tokenSecret() {
  if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
    throw new Error('JWT_SECRET must be set to a random value of at least 32 characters.');
  }
  return process.env.JWT_SECRET;
}

export function validatePassword(password, label = 'Password') {
  if (typeof password !== 'string' || password.length < 8 || Buffer.byteLength(password, 'utf8') > 72) {
    throw badRequest(`${label} must be 8–72 characters long.`);
  }
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) {
    throw badRequest(`${label} must include at least one letter and one number.`);
  }
  return password;
}

export function setSessionCookie(res, userId) {
  const token = jwt.sign({ sub: userId, purpose: 'session' }, tokenSecret(), {
    expiresIn: TOKEN_TTL,
    algorithm: 'HS256',
  });
  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });
}

export function clearSessionCookie(res) {
  res.clearCookie(COOKIE_NAME, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
  });
}

export async function requireAuth(req, res, next) {
  const token = req.cookies?.[COOKIE_NAME];
  if (!token) return res.status(401).json({ error: 'Please sign in to continue.' });

  let payload;
  try {
    payload = jwt.verify(token, tokenSecret(), { algorithms: ['HS256'] });
    if (payload.purpose !== 'session') throw new Error('Unexpected token purpose');
  } catch {
    clearSessionCookie(res);
    return res.status(401).json({ error: 'Your session has expired. Please sign in again.' });
  }

  try {
    const result = await pool.query('SELECT * FROM fs_users WHERE id = $1', [payload.sub]);
    if (!result.rowCount) {
      clearSessionCookie(res);
      return res.status(401).json({ error: 'Your session is no longer valid.' });
    }
    req.user = mapUser(result.rows[0]);
    return next();
  } catch (error) {
    return next(error);
  }
}

export async function registerUser({ name, email, password }) {
  const cleanName = cleanText(name, 'Name', 100);
  const normalizedEmail = cleanEmail(email);
  validatePassword(password);

  const passwordHash = await bcrypt.hash(password, 12);
  try {
    const inserted = await pool.query(
      `INSERT INTO fs_users (name, email, password_hash)
       VALUES ($1, $2, $3)
       RETURNING *`,
      [cleanName, normalizedEmail, passwordHash]
    );
    // Intentionally no starter transactions, budgets, goals or income:
    // every new FinSight account starts with genuinely empty workspaces.
    return mapUser(inserted.rows[0]);
  } catch (error) {
    if (error.code === '23505') throw httpError(409, 'An account with this email already exists. Try signing in instead.');
    throw error;
  }
}

export async function loginUser(email, password) {
  if (typeof password !== 'string' || !password || Buffer.byteLength(password, 'utf8') > 72) {
    throw httpError(401, 'Email or password is incorrect.');
  }
  const normalizedEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
  const result = await pool.query('SELECT * FROM fs_users WHERE email = $1', [normalizedEmail]);
  const user = result.rows[0];
  const valid = user ? await bcrypt.compare(password, user.password_hash) : false;
  if (!user || !valid) throw httpError(401, 'Email or password is incorrect.');
  return mapUser(user);
}

export async function requestPasswordReset(email) {
  const normalizedEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
  const genericMessage = 'If an account exists for that email, a password reset link has been created. It expires in 30 minutes.';
  if (!normalizedEmail) return { message: genericMessage };

  const result = await pool.query('SELECT id FROM fs_users WHERE email = $1', [normalizedEmail]);
  if (!result.rowCount) return { message: genericMessage };

  const rawToken = randomToken(32);
  await pool.query(
    `UPDATE fs_users
     SET reset_token_hash = $1, reset_expires_at = NOW() + INTERVAL '30 minutes', updated_at = NOW()
     WHERE id = $2`,
    [sha256(rawToken), result.rows[0].id]
  );

  // A real deployment sends rawToken by email. For local/college demonstration
  // the token is returned only outside production so the flow can be completed
  // without an SMTP provider configured.
  if (process.env.NODE_ENV !== 'production') {
    return { message: genericMessage, devResetToken: rawToken };
  }
  return { message: genericMessage };
}

export async function resetPassword({ token, password }) {
  if (typeof token !== 'string' || token.length < 20) throw badRequest('This reset link is invalid or has expired.');
  validatePassword(password, 'New password');
  const tokenHash = sha256(token);
  const result = await pool.query(
    `SELECT id FROM fs_users WHERE reset_token_hash = $1 AND reset_expires_at > NOW()`,
    [tokenHash]
  );
  if (!result.rowCount) throw badRequest('This reset link is invalid or has expired. Request a new one.');
  const passwordHash = await bcrypt.hash(password, 12);
  await pool.query(
    `UPDATE fs_users
     SET password_hash = $1, reset_token_hash = NULL, reset_expires_at = NULL, updated_at = NOW()
     WHERE id = $2`,
    [passwordHash, result.rows[0].id]
  );
  return { message: 'Password updated. You can now sign in with your new password.' };
}

export async function changePassword(userId, { currentPassword, newPassword }) {
  const result = await pool.query('SELECT password_hash FROM fs_users WHERE id = $1', [userId]);
  if (!result.rowCount) throw httpError(404, 'Account not found.');
  const valid = typeof currentPassword === 'string' && await bcrypt.compare(currentPassword, result.rows[0].password_hash);
  if (!valid) throw badRequest('Current password is incorrect.');
  validatePassword(newPassword, 'New password');
  if (currentPassword === newPassword) throw badRequest('New password must be different from your current password.');
  const hash = await bcrypt.hash(newPassword, 12);
  await pool.query('UPDATE fs_users SET password_hash = $1, updated_at = NOW() WHERE id = $2', [hash, userId]);
  return { message: 'Password changed successfully.' };
}

export async function updateProfile(userId, { name }) {
  const cleanName = cleanText(name, 'Name', 100);
  const result = await pool.query(
    'UPDATE fs_users SET name = $1, updated_at = NOW() WHERE id = $2 RETURNING *',
    [cleanName, userId]
  );
  return mapUser(result.rows[0]);
}

export async function updatePreferences(userId, updates) {
  const current = await pool.query('SELECT preferences FROM fs_users WHERE id = $1', [userId]);
  if (!current.rowCount) throw httpError(404, 'Account not found.');
  const preferences = { ...DEFAULT_NOTIFICATION_PREFERENCES, ...(current.rows[0].preferences || {}) };
  for (const key of Object.keys(DEFAULT_NOTIFICATION_PREFERENCES)) {
    if (typeof updates?.[key] === 'boolean') preferences[key] = updates[key];
  }
  const result = await pool.query(
    'UPDATE fs_users SET preferences = $1, updated_at = NOW() WHERE id = $2 RETURNING *',
    [JSON.stringify(preferences), userId]
  );
  return mapUser(result.rows[0]);
}

export async function deleteAccount(userId, password) {
  if (typeof password !== 'string' || !password) throw badRequest('Enter your password to delete your account.');
  const result = await pool.query('SELECT password_hash FROM fs_users WHERE id = $1', [userId]);
  if (!result.rowCount) throw httpError(404, 'Account not found.');
  const valid = await bcrypt.compare(password, result.rows[0].password_hash);
  if (!valid) throw badRequest('Password is incorrect.');
  await pool.query('DELETE FROM fs_users WHERE id = $1', [userId]);
  return { deleted: true };
}

export { COOKIE_NAME };
