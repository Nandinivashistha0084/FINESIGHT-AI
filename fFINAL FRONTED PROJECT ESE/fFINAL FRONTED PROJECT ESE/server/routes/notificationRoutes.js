import { Router } from 'express';
import { pool } from '../db/pool.js';
import {
  asyncRoute,
  cleanBoolean,
  cleanEnum,
  cleanInt,
  cleanMode,
  cleanUuid,
  notFound,
} from '../utils/http.js';
import { mapNotification } from '../utils/serializers.js';

const router = Router();

router.get('/', asyncRoute(async (req, res) => {
  const mode = cleanMode(req.query.mode || req.user.mode || 'personal');
  const filter = cleanEnum(req.query.filter || 'all', 'Notification filter', ['all', 'unread', 'read']);
  const limit = cleanInt(req.query.limit ?? 50, 'Limit', { min: 1, max: 100 });
  const conditions = ['user_id = $1', 'mode = $2', 'cleared_at IS NULL'];
  const params = [req.user.id, mode];
  if (filter === 'unread') conditions.push('is_read = FALSE');
  if (filter === 'read') conditions.push('is_read = TRUE');
  params.push(limit);
  const result = await pool.query(
    `SELECT * FROM fs_notifications
     WHERE ${conditions.join(' AND ')}
     ORDER BY created_at DESC
     LIMIT $${params.length}`,
    params
  );
  const unread = await pool.query(
    `SELECT COUNT(*)::int AS count FROM fs_notifications
     WHERE user_id = $1 AND mode = $2 AND is_read = FALSE AND cleared_at IS NULL`,
    [req.user.id, mode]
  );
  res.json({
    mode,
    notifications: result.rows.map(mapNotification),
    unreadCount: unread.rows[0].count,
  });
}));

router.patch('/:id/read', asyncRoute(async (req, res) => {
  const id = cleanUuid(req.params.id, 'Notification ID');
  const read = cleanBoolean(req.body?.read, true);
  const result = await pool.query(
    `UPDATE fs_notifications SET is_read = $1
     WHERE id = $2 AND user_id = $3 AND cleared_at IS NULL RETURNING *`,
    [read, id, req.user.id]
  );
  if (!result.rowCount) throw notFound('Notification not found.');
  res.json({ notification: mapNotification(result.rows[0]) });
}));

router.post('/read-all', asyncRoute(async (req, res) => {
  const mode = cleanMode(req.body?.mode || req.user.mode || 'personal');
  const result = await pool.query(
    `UPDATE fs_notifications SET is_read = TRUE
     WHERE user_id = $1 AND mode = $2 AND is_read = FALSE AND cleared_at IS NULL`,
    [req.user.id, mode]
  );
  res.json({ updated: result.rowCount });
}));

// "Clear read" hides read notifications instead of deleting their rows, so
// deterministic alert sync can never resurrect a notification the user cleared.
router.post('/clear-read', asyncRoute(async (req, res) => {
  const mode = cleanMode(req.body?.mode || req.user.mode || 'personal');
  const result = await pool.query(
    `UPDATE fs_notifications
     SET cleared_at = NOW(), is_read = TRUE
     WHERE user_id = $1 AND mode = $2 AND is_read = TRUE AND cleared_at IS NULL`,
    [req.user.id, mode]
  );
  res.json({ deleted: result.rowCount });
}));

router.delete('/:id', asyncRoute(async (req, res) => {
  const id = cleanUuid(req.params.id, 'Notification ID');
  const result = await pool.query(
    `UPDATE fs_notifications
     SET cleared_at = NOW(), is_read = TRUE
     WHERE id = $1 AND user_id = $2 AND cleared_at IS NULL RETURNING id`,
    [id, req.user.id]
  );
  if (!result.rowCount) throw notFound('Notification not found.');
  res.json({ deleted: true });
}));

export default router;
