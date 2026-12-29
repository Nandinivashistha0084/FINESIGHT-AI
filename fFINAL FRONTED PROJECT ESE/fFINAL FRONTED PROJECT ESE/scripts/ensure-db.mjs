import 'dotenv/config';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

/**
 * Ensures the private PostgreSQL cluster used by FinSight AI is running before
 * `npm run dev` / `npm start`. On Windows this starts the cluster with pg_ctl if
 * port 5545 is not accepting connections yet. Safe to run repeatedly: if the
 * database is already running it simply returns.
 */

const DEFAULT_PORT = 5545;
const DEFAULT_PASSWORD = 'pw_local_2026';

function parsePort() {
  const url = process.env.DATABASE_URL || '';
  const match = url.match(/:(\d+)\//);
  return Number(process.env.PGPORT || match?.[1] || DEFAULT_PORT);
}

function dataDir() {
  return process.env.PGDATA || path.join(os.homedir(), 'PocketwiseDB2');
}

function findPgBin() {
  if (process.env.PG_BIN && fs.existsSync(path.join(process.env.PG_BIN, 'pg_ctl.exe'))) {
    return process.env.PG_BIN;
  }
  const base = 'C:\\Program Files\\PostgreSQL';
  if (fs.existsSync(base)) {
    const versions = fs
      .readdirSync(base, { withFileTypes: true })
      .filter(entry => entry.isDirectory())
      .map(entry => entry.name)
      .sort()
      .reverse();
    for (const version of versions) {
      const bin = path.join(base, version, 'bin');
      if (fs.existsSync(path.join(bin, 'pg_ctl.exe'))) return bin;
    }
  }
  return null;
}

function isListening(port, host = '127.0.0.1') {
  return new Promise(resolve => {
    const socket = net.connect({ port, host });
    const done = ok => {
      socket.destroy();
      resolve(ok);
    };
    socket.setTimeout(800);
    socket.once('connect', () => done(true));
    socket.once('timeout', () => done(false));
    socket.once('error', () => done(false));
  });
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

const port = parsePort();
if (await isListening(port)) {
  console.log(`[db] PostgreSQL already running on 127.0.0.1:${port}`);
  process.exit(0);
}

if (process.platform !== 'win32') {
  console.log(`[db] PostgreSQL is not reachable on 127.0.0.1:${port}. Start it with your service manager, then re-run.`);
  process.exit(0);
}

const pgBin = findPgBin();
if (!pgBin) {
  console.error('[db] PostgreSQL binary folder not found (expected C:\\Program Files\\PostgreSQL\\<version>\\bin).');
  console.error('     Install PostgreSQL or set PG_BIN, or run "Start AI Finance Tracker.bat" once.');
  process.exit(1);
}

const data = dataDir();
if (!fs.existsSync(path.join(data, 'PG_VERSION'))) {
  console.error(`[db] Database folder not found at ${data}.`);
  console.error('     Run "Start AI Finance Tracker.bat" once to initialize it, or set PGDATA.');
  process.exit(1);
}

// Remove a stale pid file if the server is definitely not listening.
const pidFile = path.join(data, 'postmaster.pid');
if (fs.existsSync(pidFile)) {
  try {
    fs.rmSync(pidFile, { force: true });
  } catch {
    // Ignore — pg_ctl will report a clear error if the pid file is still locked.
  }
}

// Keep the log OUTSIDE the data directory. If PostgreSQL has to run crash
// recovery, it fsyncs files in PGDATA; a log file held open by pg_ctl inside
// PGDATA can cause a Windows sharing violation and block startup.
const logFile = path.join(os.tmpdir(), `finsight-postgres-${port}.log`);

console.log(`[db] Starting PostgreSQL on port ${port} (data: ${data})...`);
const result = spawnSync(
  path.join(pgBin, 'pg_ctl.exe'),
  ['-D', data, '-l', logFile, '-o', `-p ${port} -c listen_addresses=127.0.0.1`, 'start'],
  {
    env: { ...process.env, PGPASSWORD: process.env.PGPASSWORD || DEFAULT_PASSWORD },
    windowsHide: true,
    // IMPORTANT: ignore stdio. The detached `postgres` process inherits these
    // handles, and piped stdio would keep spawnSync waiting forever.
    stdio: 'ignore',
  }
);

let ready = false;
for (let i = 0; i < 40; i += 1) {
  if (await isListening(port)) {
    ready = true;
    break;
  }
  await sleep(500);
}

if (!ready) {
  console.error('[db] PostgreSQL did not start in time.');
  if (result.stdout) console.error(result.stdout.trim());
  if (result.stderr) console.error(result.stderr.trim());
  console.error(`     See the log: ${logFile}`);
  process.exit(1);
}

console.log(`[db] PostgreSQL is ready on 127.0.0.1:${port}`);
