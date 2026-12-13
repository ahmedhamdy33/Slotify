const path = require('path');
const express = require('express');
const cookieParser = require('cookie-parser');
const { attachUser } = require('./middleware/auth');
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
 * @returns {import('express').Express} Configured Express app instance.
 */
function createApp() {
  const app = express();

  // Render (and most PaaS hosts) terminate TLS at a reverse proxy; trust the first hop so
  // req.secure / req.ip reflect the real client connection (NFR-08).
  app.set('trust proxy', 1);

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

  // Global error handler (avoids leaking internal stack traces)
  app.use((err, _req, res, _next) => {
    if (err && err.type === 'entity.parse.failed') {
      return res.status(400).json({
        error: 'Malformed JSON request body',
        code: 'INVALID_JSON'
      });
    }
    console.error('Unhandled server error:', err);
    return res.status(500).json({
      error: 'Internal server error',
      code: 'INTERNAL_ERROR'
    });
  });

  return app;
}

module.exports = { createApp };
