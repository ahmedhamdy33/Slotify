const { rateLimit } = require('express-rate-limit');

/**
 * Create a rate limiter for sensitive auth endpoints (login, OTP verify, OTP resend).
 * Disabled automatically during test runs unless `forceEnable` is true.
 *
 * @param {object} [options]
 * @param {number} [options.windowMs] - Time window in milliseconds (default 15 minutes).
 * @param {number} [options.limit] - Max requests per IP per window (default 10).
 * @param {boolean} [options.forceEnable] - Force-enable even when running under test runner.
 * @returns {import('express').RequestHandler}
 */
function createAuthRateLimiter(options = {}) {
  const windowMs = options.windowMs ?? Number(process.env.AUTH_RATE_LIMIT_WINDOW_MS || 15 * 60 * 1000);
  const limit = options.limit ?? Number(process.env.AUTH_RATE_LIMIT_MAX || 10);
  const forceEnable = Boolean(options.forceEnable);

  return rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    skip: () => {
      if (forceEnable) return false;
      return process.env.NODE_ENV === 'test' || Boolean(process.env.NODE_TEST_CONTEXT);
    },
    handler: (_req, res) => {
      res.status(429).json({
        error: 'Too many attempts. Please wait 15 minutes and try again.',
        code: 'RATE_LIMIT_EXCEEDED'
      });
    }
  });
}

module.exports = { createAuthRateLimiter };
