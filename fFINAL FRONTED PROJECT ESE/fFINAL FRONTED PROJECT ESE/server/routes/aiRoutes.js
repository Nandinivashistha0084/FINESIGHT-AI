import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { asyncRoute, cleanMode, cleanText, httpError } from '../utils/http.js';
import { getFinanceSnapshot } from '../services/financeData.js';
import { answerFinancialQuestion, generateAiAnalysis, testGeminiKey } from '../services/aiService.js';
import {
  getGeminiKeyStatus,
  removeUserGeminiKey,
  resolveGeminiKey,
  saveUserGeminiKey,
} from '../services/aiKeyService.js';

const router = Router();

const aiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 80,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: (_req, res) => res.status(429).json({ error: 'Too many AI requests. Please wait a few minutes and try again.' }),
});

const keyLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: (_req, res) => res.status(429).json({ error: 'Too many key updates. Please wait a few minutes and try again.' }),
});

/** Keep only the last 12 valid user/assistant turns sent by the chat UI. */
function cleanHistory(value) {
  if (!Array.isArray(value)) return [];
  return value
    .filter(item => item && typeof item === 'object'
      && (item.role === 'user' || item.role === 'assistant')
      && typeof item.text === 'string')
    .map(item => ({ role: item.role, text: item.text.trim().slice(0, 1200) }))
    .filter(item => item.text.length > 0)
    .slice(-12);
}

/* ------------------------------------------------------- Gemini key management
   Keys are stored per account (AES-256-GCM encrypted) and never returned to
   the browser — only whether one is configured, its source and a masked hint. */

router.get('/key', keyLimiter, asyncRoute(async (req, res) => {
  res.json(await getGeminiKeyStatus(req.user.id));
}));

router.put('/key', keyLimiter, asyncRoute(async (req, res) => {
  res.json(await saveUserGeminiKey(req.user.id, req.body?.key));
}));

router.delete('/key', keyLimiter, asyncRoute(async (req, res) => {
  res.json(await removeUserGeminiKey(req.user.id));
}));

router.post('/key/test', keyLimiter, asyncRoute(async (req, res) => {
  const apiKey = await resolveGeminiKey(req.user.id);
  if (!apiKey) throw httpError(400, 'Add an API key first.');
  res.json(await testGeminiKey(apiKey));
}));

/* ------------------------------------------------------------------- Insights */

router.get('/insights', aiLimiter, asyncRoute(async (req, res) => {
  const mode = cleanMode(req.query.mode || req.user.mode || 'personal');
  const [snapshot, apiKey] = await Promise.all([
    getFinanceSnapshot(req.user.id, mode),
    resolveGeminiKey(req.user.id),
  ]);
  const analysis = await generateAiAnalysis({ mode, finance: snapshot.finance, raw: snapshot.raw, apiKey });
  res.json({ mode, analysis });
}));

router.post('/ask', aiLimiter, asyncRoute(async (req, res) => {
  const mode = cleanMode(req.body?.mode || req.user.mode || 'personal');
  const question = cleanText(req.body?.question, 'Question', 500);
  if (question.length < 3) throw Object.assign(new Error('Ask a slightly longer question.'), { status: 400 });
  const history = cleanHistory(req.body?.history);
  const [snapshot, apiKey] = await Promise.all([
    getFinanceSnapshot(req.user.id, mode),
    resolveGeminiKey(req.user.id),
  ]);
  const result = await answerFinancialQuestion({
    question,
    mode,
    finance: snapshot.finance,
    raw: snapshot.raw,
    history,
    apiKey,
  });
  res.json({ mode, ...result });
}));

export default router;
