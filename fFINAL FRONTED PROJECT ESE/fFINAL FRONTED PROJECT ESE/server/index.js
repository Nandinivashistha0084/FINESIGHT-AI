import 'dotenv/config';
import path from 'node:path';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import { pool, runMigrations } from './db/pool.js';
import { isDemoMailboxEnabled, renewExpiringWatches, syncAllAutoUsers } from './services/gmailService.js';
import { app, projectRoot } from './app.js';

const PORT = Number(process.env.PORT || 3000);
const AUTO_FETCH_INTERVAL_MS = Number(process.env.AUTO_FETCH_INTERVAL_MINUTES || 15) * 60 * 1000;
const WATCH_RENEW_INTERVAL_MS = 6 * 60 * 60 * 1000;

async function start() {
  if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
    throw new Error('Set JWT_SECRET in .env to a random value of at least 32 characters.');
  }

  await runMigrations();

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      configFile: path.join(projectRoot, 'vite.config.js'),
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const buildDirectory = path.join(projectRoot, 'dist');
    app.use(express.static(buildDirectory, { index: false }));
    app.get('*', (_req, res) => res.sendFile(path.join(buildDirectory, 'index.html')));
  }

  const server = app.listen(PORT, () => {
    console.log(`FinSight AI is running at http://localhost:${PORT}`);
    if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) {
      console.log(
        isDemoMailboxEnabled()
          ? 'Gmail OAuth not configured — sample mailbox available for demos.'
          : 'Gmail OAuth not configured — set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET to connect real Gmail.'
      );
    }
    if (!process.env.GEMINI_API_KEY) {
      console.log('Gemini not configured — built-in financial analysis and chat fallback are active.');
    }
  });

  // Background polling: every Gmail connection with auto-sync enabled is
  // scanned for new finance-related messages. Demo mailbox sync is manual.
  const autoFetchTimer = setInterval(() => {
    syncAllAutoUsers().catch(error => console.error('Scheduled Gmail sync failed:', error.message));
  }, AUTO_FETCH_INTERVAL_MS);
  autoFetchTimer.unref?.();

  // Gmail watches expire after ~7 days; renew ones that lapse within two days.
  const watchTimer = setInterval(() => {
    renewExpiringWatches().catch(error => console.error('Gmail watch renewal failed:', error.message));
  }, WATCH_RENEW_INTERVAL_MS);
  watchTimer.unref?.();

  const shutdown = signal => {
    console.log(`${signal} received. Closing HTTP and database connections…`);
    clearInterval(autoFetchTimer);
    clearInterval(watchTimer);
    server.close(async () => {
      await pool.end().catch(() => {});
      process.exit(0);
    });
  };

  process.once('SIGINT', () => shutdown('SIGINT'));
  process.once('SIGTERM', () => shutdown('SIGTERM'));
}

start().catch(error => {
  console.error('Application startup failed:', error);
  process.exit(1);
});
