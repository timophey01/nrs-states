import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { requireEnv } from '../config.js';
import { createLogger, type Logger } from '../logger.js';
import { buildState, parseCounties, parseIndex, ValidationError, type StateInput } from './validate.js';

const SCHEMA_PATH = fileURLToPath(new URL('../../db/schema.sql', import.meta.url));
const IMPORT_LOCK_ID = 727_001;
const NON_RETRYABLE_SQLSTATES = new Set(['28P01', '28000', '3D000']);

export interface Dataset {
  states: StateInput[];
  warnings: string[];
}

async function readJson(file: string): Promise<unknown> {
  const text = await readFile(file, 'utf8');
  try {
    return JSON.parse(text);
  } catch (err) {
    throw new ValidationError(`${file}: invalid JSON (${(err as Error).message})`);
  }
}

export async function loadDataset(dataDir: string): Promise<Dataset> {
  const index = parseIndex(await readJson(path.join(dataDir, 'USA-states.json')));
  const states: StateInput[] = [];
  const warnings: string[] = [];
  for (const entry of index) {
    const counties = parseCounties(entry.state, await readJson(path.join(dataDir, 'states', `${entry.state}.json`)));
    const { state, warning } = buildState(entry, counties);
    states.push(state);
    if (warning) warnings.push(warning);
  }
  return { states, warnings };
}

export interface WriteHooks {
  beforeCommit?: () => Promise<void>;
}

export async function writeDataset(client: pg.PoolClient, dataset: Dataset, hooks: WriteHooks = {}): Promise<void> {
  let failure: Error | undefined;
  try {
    await client.query('BEGIN');
    await client.query("SET LOCAL lock_timeout = '30s'");
    await client.query('SELECT pg_advisory_xact_lock($1)', [IMPORT_LOCK_ID]);
    await client.query(await readFile(SCHEMA_PATH, 'utf8'));
    await client.query('DELETE FROM states');

    const { rows } = await client.query<{ id: number; name: string }>(
      'INSERT INTO states (name, population) SELECT * FROM unnest($1::text[], $2::int[]) RETURNING id, name',
      [dataset.states.map((s) => s.state), dataset.states.map((s) => s.population)],
    );
    const idByName = new Map(rows.map((r) => [r.name, r.id]));

    const stateIds: number[] = [];
    const positions: number[] = [];
    const names: string[] = [];
    const populations: number[] = [];
    for (const state of dataset.states) {
      state.counties.forEach((county, position) => {
        stateIds.push(idByName.get(state.state)!);
        positions.push(position);
        names.push(county.county);
        populations.push(county.population);
      });
    }
    await client.query(
      'INSERT INTO counties (state_id, position, name, population) SELECT * FROM unnest($1::int[], $2::int[], $3::text[], $4::int[])',
      [stateIds, positions, names, populations],
    );

    await hooks.beforeCommit?.();
    await client.query('COMMIT');
  } catch (err) {
    failure = err instanceof Error ? err : new Error(String(err));
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release(failure);
  }
}

function isRetryable(err: unknown): boolean {
  return !(err instanceof pg.DatabaseError && err.code !== undefined && NON_RETRYABLE_SQLSTATES.has(err.code));
}

export async function connectWithRetry(pool: pg.Pool, logger: Logger, maxWaitMs = 60_000): Promise<pg.PoolClient> {
  const startedAt = Date.now();
  for (let attempt = 1, delay = 500; ; attempt++, delay = Math.min(delay * 2, 5000)) {
    try {
      return await pool.connect();
    } catch (err) {
      if (!isRetryable(err) || Date.now() - startedAt + delay > maxWaitMs) throw err;
      logger.warn({ attempt, err: (err as Error).message }, 'database not reachable yet, retrying');
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
}

async function main(): Promise<void> {
  const logger = createLogger(process.env.LOG_LEVEL || 'info');
  const deadline = setTimeout(() => {
    logger.fatal('import did not finish within 120s');
    process.exit(1);
  }, 120_000);

  try {
    const dataset = await loadDataset(requireEnv(process.env, 'DATA_DIR'));
    for (const warning of dataset.warnings) logger.warn(warning);

    const pool = new pg.Pool({
      connectionString: requireEnv(process.env, 'DATABASE_URL'),
      max: 1,
      connectionTimeoutMillis: 5000,
      statement_timeout: 60_000,
      query_timeout: 90_000,
    });
    pool.on('error', (err) => logger.warn({ err: err.message }, 'idle import client error'));
    try {
      await writeDataset(await connectWithRetry(pool, logger), dataset);
    } finally {
      await pool.end();
    }

    const counties = dataset.states.reduce((n, s) => n + s.counties.length, 0);
    logger.info({ states: dataset.states.length, counties, mismatches: dataset.warnings.length }, 'import finished');
  } catch (err) {
    logger.fatal({ err }, 'import failed');
    process.exitCode = 1;
  } finally {
    clearTimeout(deadline);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  await main();
}
