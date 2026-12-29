/**
 * Demo alert feed endpoints (protected, per-user).
 */
import { Router } from 'express';
import { requireAuth } from '../auth.js';
import { getRecentAlerts, setFeedEnabled } from '../feed/demoFeedService.js';

const router = Router();
router.use(requireAuth);

router.get('/recent', async (req, res, next) => {
  try {
    const alerts = await getRecentAlerts(req.user.id);
    res.json({
      alerts,
      simulated: true, // the feed is a demo simulation of a real bank
    });
  } catch (error) {
    next(error);
  }
});

router.post('/toggle', async (req, res, next) => {
  try {
    const enabled = await setFeedEnabled(req.user.id, Boolean(req.body?.enabled));
    res.json({ enabled });
  } catch (error) {
    next(error);
  }
});

export default router;
