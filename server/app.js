const path = require('path');
const express = require('express');

/**
 * Create and configure the Slotify Express application.
 * Kept separate from server startup so HTTP tests can import it directly.
 *
 * @returns {import('express').Express} Configured Express app instance.
 */
function createApp() {
  const app = express();

  app.use(express.json());
  app.use(express.urlencoded({ extended: false }));

  // Serve static frontend files from public/
  const publicDir = path.join(__dirname, '..', 'public');
  app.use(express.static(publicDir));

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

  return app;
}

module.exports = { createApp };
