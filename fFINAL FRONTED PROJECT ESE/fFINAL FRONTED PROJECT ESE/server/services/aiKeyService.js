import { pool } from '../db/pool.js';
import { decryptSecret, encryptSecret } from '../utils/crypto.js';
import { badRequest } from '../utils/http.js';
import { cleanGeminiKey } from './aiService.js';

/**
 * Gemini API key management.
 *
 * Resolution order for every AI call: the signed-in user's own key (saved from
 * Settings and stored AES-256-GCM encrypted) first, then the optional
 * server-wide GEMINI_API_KEY from `.env`. When neither is present, or when
 * Gemini fails, the built-in deterministic assistant answers instead.
 */

const serverKey = () => (process.env.GEMINI_API_KEY || '').trim();
const modelName = () => (process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite').trim();

/** The user's own saved key, decrypted, or null when none is stored. */
export async function getUserGeminiKey(userId) {
  if (!userId) return null;
  const result = await pool.query(
    'SELECT gemini_api_key_encrypted FROM fs_users WHERE id = $1',
    [userId]
  );
  const stored = result.rows[0]?.gemini_api_key_encrypted;
  if (!stored) return null;
  try {
    return decryptSecret(stored).trim() || null;
  } catch (error) {
    console.error('Unable to decrypt stored Gemini key:', error.message);
    return null;
  }
}

/** Effective key for a user: their own saved key, else the server `.env` key, else ''. */
export async function resolveGeminiKey(userId) {
  const userKey = await getUserGeminiKey(userId);
  return userKey || serverKey();
}

export async function getGeminiKeyStatus(userId) {
  const userKey = await getUserGeminiKey(userId);
  const envKey = serverKey();
  return {
    configured: Boolean(userKey || envKey),
    source: userKey ? 'user' : envKey ? 'server' : 'none',
    userKeySet: Boolean(userKey),
    serverKeySet: Boolean(envKey),
    maskedKey: userKey ? `****${userKey.slice(-4)}` : null,
    model: modelName(),
  };
}

export async function saveUserGeminiKey(userId, rawKey) {
  const key = cleanGeminiKey(rawKey);
  const result = await pool.query(
    `UPDATE fs_users
     SET gemini_api_key_encrypted = $1, gemini_key_updated_at = NOW(), updated_at = NOW()
     WHERE id = $2`,
    [encryptSecret(key), userId]
  );
  if (!result.rowCount) throw badRequest('Account not found.');
  return getGeminiKeyStatus(userId);
}

export async function removeUserGeminiKey(userId) {
  await pool.query(
    `UPDATE fs_users
     SET gemini_api_key_encrypted = NULL, gemini_key_updated_at = NULL, updated_at = NOW()
     WHERE id = $1`,
    [userId]
  );
  return getGeminiKeyStatus(userId);
}
