import { Router } from 'express';
import { pool } from '../db/pool.js';
import {
  asyncRoute,
  cleanBoolean,
  cleanEnum,
  cleanMode,
  cleanUuid,
} from '../utils/http.js';
import {
  buildGmailAuthUrl,
  disconnectGmail,
  getGmailStatus,
  resolveFinancialEmail,
  syncDemoMailbox,
  syncGmail,
} from '../services/gmailService.js';
import { refreshAlerts } from '../services/notificationService.js';

const router = Router();

const resolveMode = req => cleanMode(req.body?.mode || req.query.mode || req.user.mode || 'personal');

router.get('/status', asyncRoute(async (req, res) => {
  const mode = resolveMode(req);
  res.json({ gmail: await getGmailStatus(req.user.id, mode) });
}));

router.get('/connect', asyncRoute(async (req, res) => {
  const mode = resolveMode(req);
  res.json({ url: buildGmailAuthUrl(req.user.id, mode) });
}));

router.post('/sync', asyncRoute(async (req, res) => {
  const mode = resolveMode(req);
  const summary = await syncGmail(req.user.id, mode);
  res.json({ summary, gmail: await getGmailStatus(req.user.id, mode) });
}));

router.post('/demo-sync', asyncRoute(async (req, res) => {
  const mode = resolveMode(req);
  const summary = await syncDemoMailbox(req.user.id, mode);
  res.json({ summary, gmail: await getGmailStatus(req.user.id, mode) });
}));

router.post('/messages/:id/resolve', asyncRoute(async (req, res) => {
  const mode = resolveMode(req);
  const emailId = cleanUuid(req.params.id, 'Email record');
  const action = cleanEnum(req.body?.action, 'Review action', ['confirm', 'ignore']);
  const invoiceId = req.body?.invoiceId ? cleanUuid(req.body.invoiceId, 'Invoice') : null;
  const billId = req.body?.billId ? cleanUuid(req.body.billId, 'Vendor bill') : null;
  const txnType = req.body?.txnType ? cleanEnum(req.body.txnType, 'Transaction type', ['income', 'expense']) : null;
  const result = await resolveFinancialEmail({
    userId: req.user.id,
    mode,
    emailId,
    action,
    invoiceId,
    billId,
    category: req.body?.category || null,
    txnType,
  });
  res.json(result);
}));

router.patch('/auto-sync', asyncRoute(async (req, res) => {
  const mode = resolveMode(req);
  const autoSync = cleanBoolean(req.body?.autoSync, true);
  await pool.query(
    'UPDATE fs_gmail_connections SET auto_sync = $1, updated_at = NOW() WHERE user_id = $2 AND mode = $3',
    [autoSync, req.user.id, mode]
  );
  res.json({ gmail: await getGmailStatus(req.user.id, mode) });
}));

router.post('/disconnect', asyncRoute(async (req, res) => {
  const mode = resolveMode(req);
  const result = await disconnectGmail({
    userId: req.user.id,
    mode,
    deleteData: cleanBoolean(req.body?.deleteData, false),
    deleteImported: cleanBoolean(req.body?.deleteImported, false),
  });
  if (result.deletedTransactions > 0) await refreshAlerts(req.user.id, mode);
  res.json({ ...result, gmail: await getGmailStatus(req.user.id, mode) });
}));

export default router;
