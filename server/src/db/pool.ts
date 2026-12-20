import pg from 'pg';
import type { Config } from '../config.js';
import type { Logger } from '../logger.js';

export function createPool(config: Config, logger: Logger, onIdleClientError: () => void): pg.Pool {
  const pool = new pg.Pool({
    connectionString: config.databaseUrl,
    max: 10,
    connectionTimeoutMillis: config.dbConnectTimeoutMs,
    idleTimeoutMillis: 30_000,
    statement_timeout: config.dbStatementTimeoutMs,
    query_timeout: config.dbQueryTimeoutMs,
    keepAlive: true,
    keepAliveInitialDelayMillis: 10_000,
  });
  pool.on('error', (err) => {
    logger.warn({ err: err.message }, 'idle database client error');
    onIdleClientError();
  });
  return pool;
}
