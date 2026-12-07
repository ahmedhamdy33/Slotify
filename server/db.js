require('dotenv').config();
const { Pool } = require('pg');

/**
 * Build the pg Pool configuration from DATABASE_URL, handling Neon SSL cleanly
 * without triggering pg-connection-string sslmode alias deprecation warnings.
 *
 * @param {string} connectionString
 * @returns {{ connectionString: string, ssl: boolean | { rejectUnauthorized: boolean } }}
 */
function resolvePoolConfig(connectionString) {
  const requiresSsl =
    /sslmode=(require|verify-ca|verify-full|prefer)/i.test(connectionString) ||
    process.env.DB_SSL === 'true' ||
    process.env.NODE_ENV === 'production';

  if (!requiresSsl) {
    return { connectionString, ssl: false };
  }

  // Strip sslmode from URL so pg uses our explicit ssl object without warnings
  const parsed = new URL(connectionString);
  parsed.searchParams.delete('sslmode');

  return {
    connectionString: parsed.toString(),
    ssl: { rejectUnauthorized: false }
  };
}

let pool = null;

/**
 * Get or lazily initialize the shared PostgreSQL connection pool.
 *
 * @returns {import('pg').Pool}
 */
function getPool() {
  if (pool) return pool;

  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error('DATABASE_URL environment variable is required.');
  }

  pool = new Pool(resolvePoolConfig(connectionString));

  return pool;
}

/**
 * Execute a parameterized SQL query against the pool.
 *
 * @param {string} text - Parameterized SQL statement.
 * @param {Array<*>} [params] - Query parameters.
 * @returns {Promise<import('pg').QueryResult>}
 */
async function query(text, params = []) {
  return getPool().query(text, params);
}

/**
 * Execute a callback inside a PostgreSQL transaction.
 * Automatically commits on success and rolls back on error.
 *
 * @template T
 * @param {(client: import('pg').PoolClient) => Promise<T>} callback
 * @returns {Promise<T>}
 */
async function withTransaction(callback) {
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    await client.query("SET LOCAL TIME ZONE 'Africa/Cairo'");
    const result = await callback(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Close the shared connection pool (used by CLI scripts and test teardown).
 */
async function closePool() {
  if (pool) {
    const activePool = pool;
    pool = null;
    await activePool.end();
  }
}

module.exports = {
  getPool,
  query,
  withTransaction,
  closePool,
  resolvePoolConfig
};
