require('dotenv').config();

// Enforce Greater Cairo business timezone across Node.js runtime
process.env.TZ = process.env.TZ || 'Africa/Cairo';

const { createApp } = require('./app');

const PORT = Number(process.env.PORT) || 3000;
const app = createApp();

/**
 * Start the HTTP server on the configured port.
 */
function startServer() {
  return app.listen(PORT, () => {
    console.log(`Slotify server listening on http://localhost:${PORT} (TZ=${process.env.TZ})`);
  });
}

if (require.main === module) {
  startServer();
}

module.exports = { startServer };
