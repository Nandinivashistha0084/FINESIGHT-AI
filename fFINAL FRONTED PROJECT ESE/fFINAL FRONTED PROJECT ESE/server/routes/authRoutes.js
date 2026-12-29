import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import {
  changePassword,
  clearSessionCookie,
  deleteAccount,
  loginUser,
  registerUser,
  requestPasswordReset,
  requireAuth,
  resetPassword,
  setSessionCookie,
  updatePreferences,
  updateProfile,
  validatePassword,
} from '../auth.js';
import { pool } from '../db/pool.js';
import { asyncRoute, badRequest, cleanEnum, cleanText } from '../utils/http.js';
import { mapUser } from '../utils/serializers.js';

const router = Router();

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 25,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: (_req, res) => res.status(429).json({ error: 'Too many authentication attempts. Please wait a few minutes and try again.' }),
});

const resetLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 15,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: (_req, res) => res.status(429).json({ error: 'Too many password reset requests. Please wait a few minutes and try again.' }),
});

router.post('/register', authLimiter, asyncRoute(async (req, res) => {
  const user = await registerUser(req.body || {});
  setSessionCookie(res, user.id);
  res.status(201).json({ user });
}));

router.post('/login', authLimiter, asyncRoute(async (req, res) => {
  const user = await loginUser(req.body?.email, req.body?.password);
  setSessionCookie(res, user.id);
  res.json({ user });
}));

router.post('/logout', (_req, res) => {
  clearSessionCookie(res);
  res.json({ success: true });
});

router.get('/me', requireAuth, (req, res) => {
  res.json({ user: req.user });
});

router.post('/forgot-password', resetLimiter, asyncRoute(async (req, res) => {
  const result = await requestPasswordReset(req.body?.email);
  res.json(result);
}));

router.post('/reset-password', resetLimiter, asyncRoute(async (req, res) => {
  const result = await resetPassword({ token: req.body?.token, password: req.body?.password });
  res.json(result);
}));

router.patch('/mode', requireAuth, asyncRoute(async (req, res) => {
  const mode = cleanEnum(req.body?.mode, 'Workspace mode', ['personal', 'business']);
  const result = await pool.query(
    'UPDATE fs_users SET selected_mode = $1, updated_at = NOW() WHERE id = $2 RETURNING *',
    [mode, req.user.id]
  );
  res.json({ user: mapUser(result.rows[0]) });
}));

router.patch('/profile', requireAuth, asyncRoute(async (req, res) => {
  const user = await updateProfile(req.user.id, req.body || {});
  res.json({ user });
}));

router.patch('/preferences', requireAuth, asyncRoute(async (req, res) => {
  const user = await updatePreferences(req.user.id, req.body || {});
  res.json({ user });
}));

router.post('/change-password', requireAuth, resetLimiter, asyncRoute(async (req, res) => {
  if (typeof req.body?.newPassword === 'string') validatePassword(req.body.newPassword, 'New password');
  const result = await changePassword(req.user.id, req.body || {});
  res.json(result);
}));

router.delete('/account', requireAuth, asyncRoute(async (req, res) => {
  const deleted = await deleteAccount(req.user.id, req.body?.password);
  clearSessionCookie(res);
  res.json(deleted);
}));

export default router;
