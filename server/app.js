const path = require('path');
const express = require('express');
const cookieParser = require('cookie-parser');
const helmet = require('helmet');
const { attachUser } = require('./middleware/auth');
const { createAuthRateLimiter } = require('./middleware/rateLimit');
const authRouter = require('./routes/auth');
const profileRouter = require('./routes/profile');
const catalogRouter = require('./routes/catalog');
const courtsRouter = require('./routes/courts');
const bookingsRouter = require('./routes/bookings');
const ownerRouter = require('./routes/owner');
const complaintsRouter = require('./routes/complaints');
const adminRouter = require('./routes/admin');

/**
 * Create and configure the Slotify Express application.
 * Kept separate from server startup so HTTP tests can import it directly.
 *
 * @param {object} [options]
 * @param {object} [options.authRateLimit] - Optional overrides for auth rate limiters (used in tests).
 * @returns {import('express').Express} Configured Express app instance.
 */
function createApp(options = {}) {
  const app = express();

  // Render (and most PaaS hosts) terminate TLS at a reverse proxy; trust the first hop so
  // req.secure / req.ip reflect the real client connection (NFR-08).
  app.set('trust proxy', 1);

  // Security headers and Content-Security-Policy (Phase 11 hardening)
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'", 'https://cdn.jsdelivr.net'],
          styleSrc: ["'self'", 'https://fonts.googleapis.com'],
          fontSrc: ["'self'", 'https://fonts.gstatic.com'],
          imgSrc: ["'self'", 'data:', 'https:'],
          connectSrc: ["'self'"],
          objectSrc: ["'none'"],
          frameAncestors: ["'self'"]
        }
      }
    })
  );

  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: false }));
  app.use(cookieParser());

  // Serve static frontend files from public/
  const publicDir = path.join(__dirname, '..', 'public');
  app.use(express.static(publicDir));

  // Populate req.user from session cookie when authenticated
  app.use('/api', attachUser);

  /**
   * Health check endpoint used for uptime monitoring and Phase 0 verification.
   */
  app.get('/api/health', (_req, res) => {
    res.status(200).json({
      status: 'ok',
      service: 'slotify',
      timezone: process.env.TZ || 'Africa/Cairo',
      timestamp: new Date().toISOString()
    });
  });

  // Rate limiters on sensitive auth endpoints (login, OTP verify, OTP resend)
  app.use('/api/auth/login', createAuthRateLimiter(options.authRateLimit));
  app.use('/api/auth/verify-otp', createAuthRateLimiter(options.authRateLimit));
  app.use('/api/auth/resend-otp', createAuthRateLimiter(options.authRateLimit));

  app.use('/api/auth', authRouter);
  app.use('/api/profile', profileRouter);
  app.use('/api', catalogRouter);
  app.use('/api/courts', courtsRouter);
  app.use('/api/bookings', bookingsRouter);
  app.use('/api/owner', ownerRouter);
  app.use('/api/complaints', complaintsRouter);
  app.use('/api/admin', adminRouter);

  // Unknown API route handler
  app.use('/api', (_req, res) => {
    res.status(404).json({
      error: 'API endpoint not found',
      code: 'NOT_FOUND'
    });
  });

  // Bilingual 404 page for unknown web routes
  app.use((_req, res) => {
    res.status(404).sendFile(path.join(publicDir, '404.html'));
  });

  // Global error handler (avoids leaking internal stack traces)
  app.use((err, req, res, _next) => {
    if (err && err.type === 'entity.parse.failed') {
      return res.status(400).json({
        error: 'Malformed JSON request body',
        code: 'INVALID_JSON'
      });
    }
    console.error('Unhandled server error:', err);
    if (req.originalUrl.startsWith('/api') || req.accepts(['html', 'json']) === 'json') {
      return res.status(500).json({
        error: 'Something went wrong on our end. Please try again later.',
        code: 'INTERNAL_ERROR'
      });
    }
    return res.status(500).sendFile(path.join(publicDir, 'error.html'));
  });

  return app;
}

module.exports = { createApp };
