const crypto = require('crypto');

const SESSION_COOKIE_NAME = 'slotify_session';
const SESSION_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

/**
 * Resolve the HMAC signing secret for session cookies.
 *
 * @returns {string}
 */
function getSessionSecret() {
  if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16) {
    return process.env.SESSION_SECRET;
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error('SESSION_SECRET (at least 16 chars) is required in production.');
  }
  return 'slotify-dev-session-secret-change-me';
}

/**
 * Sign a payload into a compact base64url token (`payload.signature`).
 *
 * @param {{ userId: number, iat?: number, exp?: number }} payload
 * @param {number} [nowMs]
 * @returns {string}
 */
function signSessionToken(payload, nowMs = Date.now()) {
  const fullPayload = {
    userId: payload.userId,
    iat: payload.iat || nowMs,
    exp: payload.exp || nowMs + SESSION_TTL_MS
  };
  const encoded = Buffer.from(JSON.stringify(fullPayload), 'utf8').toString('base64url');
  const signature = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${signature}`;
}

/**
 * Verify and decode a signed session token.
 *
 * @param {string} token
 * @param {number} [nowMs]
 * @returns {{ userId: number, iat: number, exp: number } | null}
 */
function verifySessionToken(token, nowMs = Date.now()) {
  if (typeof token !== 'string' || !token.includes('.')) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;

  const [encoded, signature] = parts;
  const expectedSig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encoded)
    .digest('base64url');

  const sigBuf = Buffer.from(signature, 'utf8');
  const expBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    if (!parsed || typeof parsed.userId !== 'number' || typeof parsed.exp !== 'number') {
      return null;
    }
    if (parsed.exp <= nowMs) return null;
    return parsed;
  } catch {
    return null;
  }
}

/**
 * Build standard cookie options enforcing httpOnly and sameSite=lax.
 *
 * @returns {import('express').CookieOptions}
 */
function getCookieOptions() {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: SESSION_TTL_MS
  };
}

/**
 * Attach the signed session cookie to an Express response.
 *
 * @param {import('express').Response} res
 * @param {number} userId
 * @param {number} [nowMs]
 */
function setSessionCookie(res, userId, nowMs = Date.now()) {
  const token = signSessionToken({ userId }, nowMs);
  res.cookie(SESSION_COOKIE_NAME, token, getCookieOptions());
}

/**
 * Clear the session cookie on logout.
 *
 * @param {import('express').Response} res
 */
function clearSessionCookie(res) {
  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/'
  });
}

module.exports = {
  SESSION_COOKIE_NAME,
  SESSION_TTL_MS,
  getSessionSecret,
  signSessionToken,
  verifySessionToken,
  getCookieOptions,
  setSessionCookie,
  clearSessionCookie
};
