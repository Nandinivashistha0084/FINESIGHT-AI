/**
 * Routes for Gmail-based automatic transaction fetching.
 * - /api/oauth/callback is PUBLIC (Google redirects here after consent).
 * - /api/auto-fetch/* is protected like the rest of the finance API.
 */
import { Router } from 'express';
import { pool } from '../db/pool.js';
import { requireAuth } from '../auth.js';
import {
  isGmailConfigured,
  buildAuthUrl,
  exchangeCodeForTokens,
  getGmailProfile,
  syncGmailForUser,
} from '../gmail/gmailService.js';

const router = Router();
router.use(requireAuth);

router.get('/status', async (req, res, next) => {
  try {
    const result = await pool.query(
      'SELECT gmail_email, auto_sync, last_synced_at FROM gmail_connections WHERE user_id = $1',
      [req.user.id]
    );
    const connection = result.rows[0] || null;
    res.json({
      configured: isGmailConfigured(),
      connected: Boolean(connection),
      gmailEmail: connection?.gmail_email || null,
      autoSync: connection?.auto_sync || false,
      lastSyncedAt: connection?.last_synced_at || null,
    });
  } catch (error) {
    next(error);
  }
});

router.get('/connect', (req, res) => {
  if (!isGmailConfigured()) {
    return res.status(501).json({
      error: 'Gmail auto-fetch is not configured on this server yet. Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET to .env, restart, and register the OAuth redirect URI http://localhost:3000/api/oauth/callback in Google Cloud Console.',
    });
  }
  res.redirect(buildAuthUrl(req));
});

router.post('/sync', async (req, res, next) => {
  try {
    const result = await syncGmailForUser(req.user.id);
    res.json({ added: result.added, scanned: result.scanned });
  } catch (error) {
    next(error);
  }
});

router.post('/toggle', async (req, res, next) => {
  try {
    const enabled = Boolean(req.body?.enabled);
    const result = await pool.query(
      'UPDATE gmail_connections SET auto_sync = $1 WHERE user_id = $2 RETURNING auto_sync',
      [enabled, req.user.id]
    );
    if (result.rowCount === 0) {
      return res.status(400).json({ error: 'Connect Gmail before turning on auto-sync.' });
    }
    res.json({ autoSync: result.rows[0].auto_sync });
  } catch (error) {
    next(error);
  }
});

router.delete('/connection', async (req, res, next) => {
  try {
    await pool.query('DELETE FROM processed_alerts WHERE user_id = $1', [req.user.id]);
    await pool.query('DELETE FROM gmail_connections WHERE user_id = $1', [req.user.id]);
    res.status(204).end();
  } catch (error) {
    next(error);
  }
});

/** PUBLIC ROUTE but session-aware: Google redirects the logged-in user here after consent. */
export const oauthCallback = [requireAuth, async function (req, res, next) {
  try {
    if (!isGmailConfigured()) {
      return res.redirect('/transactions?autofetch=not-configured');
    }
    if (req.query.error) {
      return res.redirect('/transactions?autofetch=denied');
    }
    const code = req.query.code;
    if (!code) return res.redirect('/transactions?autofetch=error');

    const tokens = await exchangeCodeForTokens(code, `${req.protocol}://${req.get('host')}/api/oauth/callback`);
    const profile = await getGmailProfile(tokens.access_token);

    // The consented Google account must belong to the signed-in user's
    // session; store the refresh token for background polling.
    await pool.query(
      `INSERT INTO gmail_connections (user_id, refresh_token, gmail_email, auto_sync)
       VALUES ($1, $2, $3, TRUE)
       ON CONFLICT (user_id) DO UPDATE
         SET refresh_token = EXCLUDED.refresh_token,
             gmail_email = EXCLUDED.gmail_email,
             auto_sync = TRUE,
             connected_at = NOW()`,
      [req.user.id, tokens.refresh_token, profile.emailAddress]
    );

    // Pull the first batch right away so the user sees immediate value.
    try {
      await syncGmailForUser(req.user.id);
    } catch (syncError) {
      console.error('Initial Gmail sync failed:', syncError.message);
    }

    res.redirect('/transactions?autofetch=connected');
  } catch (error) {
    next(error);
  }
}];

export default router;
