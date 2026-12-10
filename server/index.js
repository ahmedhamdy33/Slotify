// .env is optional: in production (e.g. Render) variables come from the host environment.
// dotenv never overrides variables that are already set and does not throw if the file is missing.
require('dotenv').config({ quiet: true });

// Enforce Greater Cairo business timezone across Node.js runtime
process.env.TZ = process.env.TZ || 'Africa/Cairo';

const { createApp } = require('./app');
const { getSessionSecret } = require('./services/sessionService');

const PORT = Number(process.env.PORT) || 3000;
// Bind to all interfaces so the host's reverse proxy can reach the service.
const HOST = process.env.HOST || '0.0.0.0';

/**
 * Fail fast in production when required environment variables are missing.
 */
function assertProductionConfig() {
  if (process.env.NODE_ENV !== 'production') return;
  const missing = [];
  if (!process.env.DATABASE_URL) missing.push('DATABASE_URL');
  if (!process.env.SESSION_SECRET || process.env.SESSION_SECRET.length < 16) {
    missing.push('SESSION_SECRET (min 16 chars)');
  }
  if (missing.length > 0) {
    throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
  }
  getSessionSecret(); // validates the secret as well
}

/**
 * Start the HTTP server on process.env.PORT.
 */
function startServer() {
  assertProductionConfig();
  const app = createApp();
  return app.listen(PORT, HOST, () => {
    console.log(
      `Slotify server listening on ${HOST}:${PORT} (NODE_ENV=${process.env.NODE_ENV || 'development'}, TZ=${process.env.TZ})`
    );
  });
}

if (require.main === module) {
  startServer();
}

module.exports = { startServer };
