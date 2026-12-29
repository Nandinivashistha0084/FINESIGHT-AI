import express from 'express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { requireAuth } from './auth.js';
import authRoutes from './routes/authRoutes.js';
import workspaceRoutes from './routes/workspaceRoutes.js';
import transactionRoutes, { routerBudgets } from './routes/transactionRoutes.js';
import personalRoutes from './routes/personalRoutes.js';
import businessRoutes from './routes/businessRoutes.js';
import gmailRoutes from './routes/gmailRoutes.js';
import notificationRoutes from './routes/notificationRoutes.js';
import aiRoutes from './routes/aiRoutes.js';
import { handleGmailCallback, handleGmailPush } from './services/gmailService.js';

const app = express();
const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

app.disable('x-powered-by');
if (process.env.TRUST_PROXY === 'true') app.set('trust proxy', 1);
const isDevelopment = process.env.NODE_ENV !== 'production';

app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      // Vite's dev middleware injects inline scripts for React refresh. Production
      // keeps a strict script policy.
      scriptSrc: isDevelopment ? ["'self'", "'unsafe-inline'"] : ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
      fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
      imgSrc: ["'self'", 'data:', 'blob:'],
      connectSrc: ["'self'", 'ws:', 'wss:'],
      objectSrc: ["'none'"],
      baseUri: ["'self'"],
      frameAncestors: ["'none'"],
      formAction: ["'self'"],
    },
  },
  crossOriginResourcePolicy: { policy: 'cross-origin' },
}));
app.use(express.json({ limit: '512kb' }));
app.use(cookieParser());

app.get('/api/health', (_req, res) => {
  res.json({
    status: 'ok',
    service: 'FinSight AI',
    aiConfigured: Boolean((process.env.GEMINI_API_KEY || '').trim()),
    gmailConfigured: Boolean((process.env.GOOGLE_CLIENT_ID || '').trim() && (process.env.GOOGLE_CLIENT_SECRET || '').trim()),
  });
});

// ---------------------------------------------------------------------------
// Public endpoints (never behind requireAuth)
// ---------------------------------------------------------------------------
app.use('/api/auth', authRoutes);

function frontendRedirect(res, params) {
  const base = (process.env.APP_URL || '').replace(/\/$/, '');
  res.redirect(`${base}/?${new URLSearchParams(params).toString()}`);
}

async function gmailCallbackRoute(req, res) {
  const mode = (() => {
    try {
      const state = String(req.query.state || '');
      const payload = JSON.parse(Buffer.from(state.split('.')[1] || '', 'base64url').toString('utf8'));
      return ['personal', 'business'].includes(payload.mode) ? payload.mode : 'personal';
    } catch {
      return 'personal';
    }
  })();

  try {
    const result = await handleGmailCallback({
      code: req.query.code ? String(req.query.code) : '',
      state: req.query.state ? String(req.query.state) : '',
      error: req.query.error ? String(req.query.error) : '',
    });
    frontendRedirect(res, { gmail: 'connected', mode: result.mode });
  } catch (error) {
    console.error('Gmail OAuth callback failed:', error.message);
    frontendRedirect(res, {
      gmail: 'error',
      mode,
      message: String(error.message || 'Gmail connection failed.').slice(0, 220),
    });
  }
}

// Google redirects the browser back to this public endpoint after consent.
app.get('/api/oauth/gmail/callback', gmailCallbackRoute);
// Backwards-compatible alias for OAuth clients configured with the old path.
app.get('/api/oauth/callback', gmailCallbackRoute);

// Gmail API push notifications (Google Cloud Pub/Sub) delivered as a webhook.
// When GMAIL_PUBSUB_TOKEN is configured it must be supplied as ?token=... or
// the X-PubSub-Token header. Without it the endpoint refuses pushes.
app.post('/api/webhooks/gmail', (req, res) => {
  const expected = process.env.GMAIL_PUBSUB_TOKEN;
  if (!expected) {
    return res.status(503).json({ error: 'Gmail push notifications are not configured.' });
  }
  const supplied = req.query.token ? String(req.query.token) : String(req.headers['x-pubsub-token'] || '');
  if (supplied !== expected) {
    return res.status(403).json({ error: 'Invalid push token.' });
  }

  const data = req.body?.message?.data;
  let notification = null;
  try {
    notification = data ? JSON.parse(Buffer.from(String(data), 'base64').toString('utf8')) : null;
  } catch {
    notification = null;
  }
  // Acknowledge quickly so Pub/Sub does not retry; processing runs async.
  res.status(200).json({ received: true, processing: Boolean(notification?.emailAddress) });

  if (notification?.emailAddress) {
    handleGmailPush({
      emailAddress: notification.emailAddress,
      historyId: notification.historyId || null,
    }).catch(error => console.error('Gmail push processing failed:', error.message));
  }
  return undefined;
});

// ---------------------------------------------------------------------------
// Authenticated API
// ---------------------------------------------------------------------------
const protectedApi = express.Router();
protectedApi.use(requireAuth);
protectedApi.use(workspaceRoutes);
protectedApi.use(transactionRoutes);
protectedApi.use(routerBudgets);
protectedApi.use(personalRoutes);
protectedApi.use(businessRoutes);
protectedApi.use('/gmail', gmailRoutes);
protectedApi.use('/notifications', notificationRoutes);
protectedApi.use('/ai', aiRoutes);

// Anything under /api that did not match a route is a JSON 404, not the SPA.
protectedApi.use((_req, res) => res.status(404).json({ error: 'API endpoint not found.' }));
app.use('/api', protectedApi);

// ---------------------------------------------------------------------------
// Central error handler
// ---------------------------------------------------------------------------
const BAD_DATABASE_INPUT = new Set(['23514', '22P02', '22007', '22003', '22001']);

app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);

  let status = error.status || error.statusCode;
  if (!status) {
    if (error.code === '23505') status = 409;
    else if (error.code === '23503') status = 409;
    else if (BAD_DATABASE_INPUT.has(error.code)) status = 400;
    else if (error.type === 'entity.parse.failed') status = 400;
    else status = 500;
  }

  let message;
  if (error.code === '23505') message = 'A record with those details already exists.';
  else if (error.code === '23503') message = 'This record is still referenced by other data and cannot be changed.';
  else if (error.type === 'entity.parse.failed') message = 'Request body is not valid JSON.';
  else if (status >= 500) message = 'Something went wrong on the server. Please try again.';
  else message = error.message || 'The request could not be processed.';

  if (status >= 500 && !error.expose) {
    console.error(`[${req.method} ${req.originalUrl}]`, error);
  }
  res.status(status).json({ error: message });
  return undefined;
});

export { app, projectRoot };
