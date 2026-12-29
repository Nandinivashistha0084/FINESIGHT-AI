import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { asyncRoute, cleanMode } from '../utils/http.js';
import { clearWorkspaceData, getWorkspace } from '../services/workspaceService.js';

const router = Router();

const clearLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: (_req, res) => res.status(429).json({ error: 'Too many workspace reset attempts. Please wait a few minutes and try again.' }),
});

router.get('/workspace', asyncRoute(async (req, res) => {
  const requested = req.query.mode || req.user.mode;
  if (!requested) throw Object.assign(new Error('Choose Personal Mode or Business Mode to open a workspace.'), { status: 400 });
  const mode = cleanMode(requested);
  res.json(await getWorkspace(req.user.id, mode, req.user.preferences));
}));

router.post('/workspace/clear', clearLimiter, asyncRoute(async (req, res) => {
  const result = await clearWorkspaceData(req.user.id, {
    mode: req.body?.mode,
    password: req.body?.password,
    confirm: req.body?.confirm,
  });
  res.json(result);
}));

export default router;
