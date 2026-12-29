import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  badRequest,
  cleanAmount,
  cleanBoolean,
  cleanDate,
  cleanEmail,
  cleanEnum,
  cleanInt,
  cleanMode,
  cleanText,
  cleanUuid,
  httpError,
  notFound,
} from '../server/utils/http.js';
import { decryptSecret, encryptSecret, randomToken, sha256 } from '../server/utils/crypto.js';
import { addDays, addMonths, daysInMonth, diffDays, isDateString, lastMonthKeys, monthBounds, monthKeyOf, monthLabel, shiftMonth, todayInTimeZone } from '../server/utils/dates.js';

// auth.js imports the PostgreSQL pool module, which only needs a connection
// string to exist at import time; no query is issued by these tests.
process.env.DATABASE_URL ||= 'postgresql://postgres:unit_test@127.0.0.1:5432/finsight_test';
process.env.JWT_SECRET ||= 'unit-test-jwt-secret-that-is-at-least-32-characters';
const { validatePassword } = await import('../server/auth.js');

function expectBadRequest(callback, pattern) {
  assert.throws(callback, error => {
    assert.equal(error.status, 400);
    assert.equal(error.expose, true);
    if (pattern) assert.match(error.message, pattern);
    return true;
  });
}

test('error helpers attach status and expose flags', () => {
  const bad = badRequest('Bad input');
  assert.equal(bad.status, 400);
  assert.equal(bad.expose, true);
  assert.equal(bad.message, 'Bad input');

  const unavailable = httpError(503, 'Down for maintenance');
  assert.equal(unavailable.status, 503);
  assert.equal(unavailable.expose, true);

  const missing = notFound();
  assert.equal(missing.status, 404);
  assert.equal(missing.expose, true);
  assert.match(missing.message, /not found/i);
});

test('cleanAmount accepts positive amounts and rounds to paise', () => {
  assert.equal(cleanAmount(125), 125);
  assert.equal(cleanAmount('125.5'), 125.5);
  assert.equal(cleanAmount('125.555'), 125.56);
  assert.equal(cleanAmount('0.01'), 0.01);
  assert.equal(cleanAmount('999999999999.99'), 999999999999.99);
  assert.equal(cleanAmount(0, { allowZero: true }), 0);
  assert.equal(cleanAmount('0', { allowZero: true }), 0);
});

test('cleanAmount rejects missing, negative, non-numeric and oversized values', () => {
  for (const value of [undefined, null, '', '   ', 'abc', NaN, Infinity, true, false]) {
    expectBadRequest(() => cleanAmount(value));
  }
  expectBadRequest(() => cleanAmount(0));
  expectBadRequest(() => cleanAmount(-50));
  expectBadRequest(() => cleanAmount('0.004'));
  expectBadRequest(() => cleanAmount(1000000000000));
  expectBadRequest(() => cleanAmount(-1, { allowZero: true }));
  expectBadRequest(() => cleanAmount('abc', { allowZero: true }));
});

test('cleanDate accepts real calendar dates and rejects impossible ones', () => {
  assert.equal(cleanDate('2024-02-29'), '2024-02-29');
  assert.equal(cleanDate('2026-12-31'), '2026-12-31');
  assert.equal(cleanDate('', 'Date', { optional: true }), null);
  assert.equal(cleanDate(undefined, 'Date', { optional: true }), null);
  assert.equal(cleanDate(null, 'Date', { optional: true }), null);

  expectBadRequest(() => cleanDate(''));
  expectBadRequest(() => cleanDate('2025-02-29'), /calendar date/);
  expectBadRequest(() => cleanDate('2026-13-01'), /calendar date|valid/);
  expectBadRequest(() => cleanDate('2026-04-31'), /calendar date/);
  expectBadRequest(() => cleanDate('2026-1-1'), /YYYY-MM-DD/);
  expectBadRequest(() => cleanDate('21-12-2026'), /YYYY-MM-DD/);
  expectBadRequest(() => cleanDate('2026-12-21T00:00:00Z'), /YYYY-MM-DD/);
  expectBadRequest(() => cleanDate(20261221), /YYYY-MM-DD/);
});

test('cleanEmail normalises addresses and validates format', () => {
  assert.equal(cleanEmail('  Utkarsh.Sharma@Example.COM '), 'utkarsh.sharma@example.com');
  assert.equal(cleanEmail('', 'Email address', { optional: true }), '');
  assert.equal(cleanEmail(undefined, 'Email address', { optional: true }), '');
  expectBadRequest(() => cleanEmail('not-an-email'));
  expectBadRequest(() => cleanEmail('user@domain'));
  expectBadRequest(() => cleanEmail('user @example.com'));
  expectBadRequest(() => cleanEmail(''));
  expectBadRequest(() => cleanEmail(null));
  expectBadRequest(() => cleanEmail(`${'a'.repeat(250)}@example.com`));
  expectBadRequest(() => cleanEmail('bad', 'Contact email', { optional: true }), /Contact email is invalid/);
});

test('cleanUuid accepts UUID versions 1-8 and rejects anything else', () => {
  const id = crypto.randomUUID();
  assert.equal(cleanUuid(id), id);
  assert.equal(cleanUuid(id.toUpperCase()), id.toUpperCase());
  assert.equal(cleanUuid('123e4567-e89b-12d3-a456-426614174000'), '123e4567-e89b-12d3-a456-426614174000');
  expectBadRequest(() => cleanUuid('abc'));
  expectBadRequest(() => cleanUuid(''));
  expectBadRequest(() => cleanUuid(null));
  expectBadRequest(() => cleanUuid('123e4567-e89b-02d3-a456-426614174000'), /invalid/i);
  expectBadRequest(() => cleanUuid('123e4567-e89b-12d3-c456-426614174000'));
  expectBadRequest(() => cleanUuid('{123e4567-e89b-12d3-a456-426614174000}'));
});

test('cleanText trims, enforces limits and supports optional fallbacks', () => {
  assert.equal(cleanText('  Salary  ', 'Name', 60), 'Salary');
  assert.equal(cleanText('', 'Notes', 100, { required: false, fallback: 'none' }), 'none');
  assert.equal(cleanText(undefined, 'Notes', 100, { required: false }), '');
  expectBadRequest(() => cleanText('   ', 'Name', 60), /required/);
  expectBadRequest(() => cleanText(123, 'Name', 60), /must be text/);
  expectBadRequest(() => cleanText(null, 'Name', 60), /must be text/);
  expectBadRequest(() => cleanText('x'.repeat(61), 'Name', 60), /60 characters or fewer/);
});

test('cleanInt enforces whole numbers and bounds', () => {
  assert.equal(cleanInt(5, 'Credit day', { min: 1, max: 31 }), 5);
  assert.equal(cleanInt('31', 'Credit day', { min: 1, max: 31 }), 31);
  assert.equal(cleanInt(undefined, 'Credit day', { min: 1, max: 31, fallback: 1 }), 1);
  expectBadRequest(() => cleanInt(0, 'Credit day', { min: 1, max: 31 }));
  expectBadRequest(() => cleanInt(32, 'Credit day', { min: 1, max: 31 }));
  expectBadRequest(() => cleanInt(5.5, 'Credit day', { min: 1, max: 31 }));
  expectBadRequest(() => cleanInt('abc', 'Credit day', { min: 1, max: 31 }));
});

test('cleanEnum, cleanMode and cleanBoolean behave as guards', () => {
  assert.equal(cleanEnum('UPI', 'Payment method', ['UPI', 'Cash']), 'UPI');
  assert.equal(cleanEnum('', 'Payment method', ['UPI', 'Cash'], { optional: true }), null);
  expectBadRequest(() => cleanEnum('Barter', 'Payment method', ['UPI', 'Cash']), /must be one of/);
  assert.equal(cleanMode('personal'), 'personal');
  assert.equal(cleanMode('business'), 'business');
  assert.equal(cleanMode(undefined, { optional: true }), null);
  expectBadRequest(() => cleanMode('admin'), /Workspace mode/);
  assert.equal(cleanBoolean(true), true);
  assert.equal(cleanBoolean(false), false);
  assert.equal(cleanBoolean('true'), true);
  assert.equal(cleanBoolean('false'), false);
  assert.equal(cleanBoolean(undefined, true), true);
  assert.equal(cleanBoolean(null, false), false);
});

test('validatePassword accepts 8-72 byte passwords with a letter and a number', () => {
  assert.equal(validatePassword('abcd1234'), 'abcd1234');
  assert.equal(validatePassword('A1' + 'x'.repeat(70)), 'A1' + 'x'.repeat(70));
  assert.equal(validatePassword('NewPass123', 'New password'), 'NewPass123');
});

test('validatePassword rejects weak or malformed passwords with clear messages', () => {
  expectBadRequest(() => validatePassword('Ab1'), /8–72 characters/);
  expectBadRequest(() => validatePassword('abcdefgh'), /letter and one number/);
  expectBadRequest(() => validatePassword('12345678'), /letter and one number/);
  expectBadRequest(() => validatePassword('A1' + 'x'.repeat(71)), /8–72 characters/);
  expectBadRequest(() => validatePassword(`A1${'\u20b9'.repeat(36)}`), /8–72 characters/);
  expectBadRequest(() => validatePassword(null), /8–72 characters/);
  expectBadRequest(() => validatePassword(12345678), /8–72 characters/);
  expectBadRequest(() => validatePassword('short1', 'New password'), /New password must be/);
});

test('encryptSecret / decryptSecret round-trip and use a fresh IV per call', () => {
  const originalKey = process.env.TOKEN_ENCRYPTION_KEY;
  const originalJwt = process.env.JWT_SECRET;
  process.env.TOKEN_ENCRYPTION_KEY = 'unit-test-encryption-key-that-is-long-enough';
  try {
    const plain = 'ya29.a0AfH6SMB-example-google-refresh-token';
    const first = encryptSecret(plain);
    const second = encryptSecret(plain);
    assert.notEqual(first, second, 'same secret encrypts to different ciphertexts');
    assert.match(first, /^v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
    assert.equal(decryptSecret(first), plain);
    assert.equal(decryptSecret(second), plain);
    assert.equal(first.includes(plain), false);
    assert.equal(first.includes(Buffer.from(plain).toString('base64url')), false);

    // Tampering with ciphertext or tag must fail authentication.
    const parts = first.split('.');
    const tampered = [parts[0], parts[1], parts[2], `${parts[3].slice(0, -2)}AA`].join('.');
    assert.throws(() => decryptSecret(tampered));
    assert.throws(() => decryptSecret('v2.not-a-valid-payload'));
    assert.throws(() => decryptSecret('plain text'));
    assert.throws(() => decryptSecret(null));
    assert.throws(() => encryptSecret(''));
    assert.throws(() => encryptSecret(null));

    // Falls back to JWT_SECRET when TOKEN_ENCRYPTION_KEY is blank.
    delete process.env.TOKEN_ENCRYPTION_KEY;
    process.env.JWT_SECRET = 'unit-test-jwt-secret-that-is-definitely-32-plus-chars';
    const viaJwt = encryptSecret('token-with-jwt-key');
    assert.equal(decryptSecret(viaJwt), 'token-with-jwt-key');
  } finally {
    if (originalKey === undefined) delete process.env.TOKEN_ENCRYPTION_KEY;
    else process.env.TOKEN_ENCRYPTION_KEY = originalKey;
    if (originalJwt === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = originalJwt;
  }
});

test('sha256 and randomToken are deterministic / unique', () => {
  assert.equal(sha256('hello'), crypto.createHash('sha256').update('hello').digest('hex'));
  assert.equal(sha256('hello').length, 64);
  assert.match(sha256('hello'), /^[0-9a-f]+$/);
  assert.notEqual(sha256('hello'), sha256('Hello'));
  const a = randomToken();
  const b = randomToken();
  assert.notEqual(a, b);
  assert.match(a, /^[A-Za-z0-9_-]+$/);
  assert.equal(Buffer.from(a, 'base64url').length, 32);
  assert.equal(Buffer.from(randomToken(16), 'base64url').length, 16);
});

test('date helpers handle month boundaries, leap years and labels', () => {
  assert.equal(todayInTimeZone('UTC', new Date('2026-12-31T23:30:00Z')), '2026-12-31');
  assert.equal(todayInTimeZone('Asia/Kolkata', new Date('2026-12-31T19:00:00Z')), '2027-01-01');
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2024-02-28', 1), '2024-02-29');
  assert.equal(addDays('2025-02-28', 1), '2025-03-01');
  assert.equal(addDays('2026-01-01', -1), '2025-12-31');
  assert.equal(addMonths('2026-01-31', 1), '2026-02-28');
  assert.equal(addMonths('2024-01-31', 1), '2024-02-29');
  assert.equal(addMonths('2026-12-15', 1), '2027-01-15');
  assert.equal(diffDays('2026-12-21', '2026-12-31'), 10);
  assert.equal(diffDays('2026-12-31', '2026-12-21'), -10);
  assert.equal(daysInMonth('2024-02'), 29);
  assert.equal(daysInMonth('2026-02'), 28);
  assert.equal(daysInMonth('2026-12'), 31);
  assert.equal(monthKeyOf('2026-12-21'), '2026-12');
  assert.deepEqual(monthBounds('2026-02'), { start: '2026-02-01', end: '2026-02-28' });
  assert.equal(shiftMonth('2026-01', -1), '2025-12');
  assert.equal(shiftMonth('2026-12', 1), '2027-01');
  assert.deepEqual(lastMonthKeys(3, '2026-02'), ['2025-12', '2026-01', '2026-02']);
  assert.equal(lastMonthKeys(2, '2026-01').length, 2);
  assert.equal(isDateString('2026-12-21'), true);
  // isDateString is a shape check; cleanDate performs real calendar validation.
  assert.equal(isDateString('2026-02-30'), true);
  assert.equal(isDateString('2026-2-3'), false);
  assert.equal(isDateString('20261221'), false);
  assert.equal(isDateString(null), false);
  assert.equal(typeof monthLabel('2026-12'), 'string');
  assert.ok(monthLabel('2026-12').length > 0);
  assert.ok(monthLabel('2026-12', { short: false }).length >= monthLabel('2026-12').length);
});
