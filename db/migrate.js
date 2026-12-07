const fs = require('fs');
const path = require('path');
const { withTransaction, closePool } = require('../server/db');

/**
 * Execute db/schema.sql against the configured PostgreSQL database.
 */
async function runMigrations() {
  const schemaPath = path.join(__dirname, 'schema.sql');
  const sql = fs.readFileSync(schemaPath, 'utf8');

  await withTransaction(async (client) => {
    await client.query(sql);
  });
}

if (require.main === module) {
  runMigrations()
    .then(async () => {
      console.log('Database migration completed successfully.');
      await closePool();
    })
    .catch(async (err) => {
      console.error('Database migration failed:', err.message);
      await closePool();
      process.exit(1);
    });
}

module.exports = { runMigrations };
