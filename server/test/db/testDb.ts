import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

export const DATA_DIR = fileURLToPath(new URL('../../../data', import.meta.url));
export const SERVER_DIR = fileURLToPath(new URL('../..', import.meta.url));
export const TSX_BIN = path.join(SERVER_DIR, 'node_modules', '.bin', 'tsx');

export function testDatabaseUrl(): string {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) throw new Error('TEST_DATABASE_URL must point to a disposable database');
  return url;
}

export function testPool(options: pg.PoolConfig = {}): pg.Pool {
  const pool = new pg.Pool({ connectionString: testDatabaseUrl(), max: 4, ...options });
  pool.on('error', () => undefined);
  return pool;
}
