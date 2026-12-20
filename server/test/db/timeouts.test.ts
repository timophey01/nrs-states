import pg from 'pg';
import { describe, expect, it } from 'vitest';
import { classifyDbError, DbError } from '../../src/db/errors.js';
import { DbHealthMonitor } from '../../src/db/health.js';
import { createMetrics } from '../../src/metrics.js';
import { createStatesRepo } from '../../src/statesRepo.js';
import { silentLogger } from '../helpers.js';
import { testPool } from './testDb.js';

async function caught(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => {
      throw new Error('expected rejection');
    },
    (err: unknown) => err,
  );
}

describe('real PostgreSQL timeouts', () => {
  it('server-side statement_timeout cancels the query and the pool keeps working', async () => {
    const pool = testPool({ max: 1, statement_timeout: 200, query_timeout: 5000 });
    try {
      const err = await caught(pool.query('SELECT pg_sleep(2)'));
      expect(err).toBeInstanceOf(pg.DatabaseError);
      expect((err as pg.DatabaseError).code).toBe('57014');
      expect(classifyDbError(err)).toBe('timeout');

      await expect(pool.query('SELECT 1 AS ok')).resolves.toMatchObject({ rows: [{ ok: 1 }] });
      expect(pool.waitingCount).toBe(0);
    } finally {
      await pool.end();
    }
  });

  it('client-side query_timeout discards the desynchronised connection instead of reusing it', async () => {
    const pool = testPool({ max: 1, query_timeout: 200 });
    try {
      const err = await caught(pool.query('SELECT pg_sleep(2)'));
      expect((err as Error).message).toBe('Query read timeout');
      expect(classifyDbError(err)).toBe('timeout');

      const startedAt = Date.now();
      await expect(pool.query('SELECT 1 AS ok')).resolves.toMatchObject({ rows: [{ ok: 1 }] });
      expect(Date.now() - startedAt).toBeLessThan(1000);
    } finally {
      await pool.end();
    }
  });

  it('repo surfaces timeouts as DbError(timeout)', async () => {
    const pool = testPool({ max: 1, statement_timeout: 50 });
    try {
      const sleepingPool = { query: () => pool.query('SELECT pg_sleep(1)') } as unknown as pg.Pool;
      const repo = createStatesRepo(sleepingPool, createMetrics());
      const err = await caught(repo.listStates());
      expect(err).toBeInstanceOf(DbError);
      expect((err as DbError).kind).toBe('timeout');
    } finally {
      await pool.end();
    }
  });

  it('refused connections are classified as unavailable and mark the monitor down', async () => {
    const pool = new pg.Pool({ connectionString: 'postgres://nobody@127.0.0.1:1/none', connectionTimeoutMillis: 1000 });
    pool.on('error', () => undefined);
    const monitor = new DbHealthMonitor({
      ping: () => pool.query('SELECT 1'),
      logger: silentLogger,
      intervalMs: 5000,
      pingTimeoutMs: 1500,
    });
    try {
      const err = await caught(pool.query('SELECT 1'));
      expect(classifyDbError(err)).toBe('unavailable');

      monitor.start();
      await expect.poll(() => monitor.state().reason).toContain('ECONNREFUSED');
      expect(monitor.isUp()).toBe(false);
    } finally {
      await monitor.stop();
      await pool.end();
    }
  });

  it('a missing database is unavailable, not a 500', async () => {
    const url = new URL(process.env.TEST_DATABASE_URL!);
    url.pathname = '/nrs_does_not_exist';
    const pool = new pg.Pool({ connectionString: url.toString() });
    pool.on('error', () => undefined);
    try {
      const err = await caught(pool.query('SELECT 1'));
      expect((err as pg.DatabaseError).code).toBe('3D000');
      expect(classifyDbError(err)).toBe('unavailable');
    } finally {
      await pool.end();
    }
  });
});
