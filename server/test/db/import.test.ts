import { execFile } from 'node:child_process';
import { mkdtemp, cp, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadDataset, writeDataset, type Dataset } from '../../src/import/import.js';
import { DATA_DIR, SERVER_DIR, testDatabaseUrl, testPool, TSX_BIN } from './testDb.js';

const run = promisify(execFile);

async function counts(pool: pg.Pool) {
  const { rows } = await pool.query<{ states: number; counties: number }>(
    'SELECT (SELECT count(*)::int FROM states) AS states, (SELECT count(*)::int FROM counties) AS counties',
  );
  return rows[0];
}

async function runImportCli(dataDir: string) {
  return run(TSX_BIN, ['src/import/import.ts'], {
    cwd: SERVER_DIR,
    env: { ...process.env, DATABASE_URL: testDatabaseUrl(), DATA_DIR: dataDir, LOG_LEVEL: 'silent' },
    timeout: 60_000,
  }).then(
    () => 0,
    (err: { code?: number }) => err.code ?? -1,
  );
}

describe('import', () => {
  let pool: pg.Pool;
  let dataset: Dataset;

  beforeAll(async () => {
    pool = testPool();
    dataset = await loadDataset(DATA_DIR);
  });

  afterAll(async () => {
    await pool.end();
  });

  it('loads the provided dataset and flags only Iowa', () => {
    expect(dataset.states).toHaveLength(51);
    expect(dataset.states.reduce((n, s) => n + s.counties.length, 0)).toBe(3143);
    expect(dataset.warnings).toEqual(['Iowa: county total 3090416 differs from state population 3090415 by 1']);
  });

  it('is idempotent', async () => {
    await writeDataset(await pool.connect(), dataset);
    await writeDataset(await pool.connect(), dataset);
    expect(await counts(pool)).toEqual({ states: 51, counties: 3143 });
  });

  it('replaces the previous snapshot, including removed states and counties', async () => {
    const smaller: Dataset = {
      warnings: [],
      states: dataset.states.slice(1).map((s, i) => (i === 0 ? { ...s, counties: s.counties.slice(1) } : s)),
    };
    await writeDataset(await pool.connect(), smaller);
    expect(await counts(pool)).toEqual({ states: 50, counties: 3143 - 67 - 1 });

    await writeDataset(await pool.connect(), dataset);
    expect(await counts(pool)).toEqual({ states: 51, counties: 3143 });
  });

  it('rolls back everything when a statement fails inside the transaction', async () => {
    await expect(
      writeDataset(await pool.connect(), dataset, {
        beforeCommit: async () => {
          throw new Error('simulated failure after DELETE and INSERT');
        },
      }),
    ).rejects.toThrow('simulated failure');
    expect(await counts(pool)).toEqual({ states: 51, counties: 3143 });
  });

  it('does not block readers, who keep seeing the old snapshot until commit', async () => {
    const reader = testPool({ max: 1 });
    try {
      const smaller: Dataset = { warnings: [], states: dataset.states.slice(0, 3) };
      let seenDuringImport: unknown;
      await writeDataset(await pool.connect(), smaller, {
        beforeCommit: async () => {
          seenDuringImport = await counts(reader);
        },
      });
      expect(seenDuringImport).toEqual({ states: 51, counties: 3143 });
      expect((await counts(pool))?.states).toBe(3);
    } finally {
      await reader.end();
      await writeDataset(await pool.connect(), dataset);
    }
  });

  it('runs as a CLI that exits on its own with 0', async () => {
    expect(await runImportCli(DATA_DIR)).toBe(0);
    expect(await counts(pool)).toEqual({ states: 51, counties: 3143 });
  });

  it('exits with 1 and leaves the database untouched when a data file is invalid', async () => {
    const broken = await mkdtemp(path.join(os.tmpdir(), 'nrs-data-'));
    await cp(DATA_DIR, broken, { recursive: true });
    await writeFile(path.join(broken, 'states', 'Iowa.json'), '[{"county": "Adair County", "population": -1}]');

    expect(await runImportCli(broken)).toBe(1);
    expect(await counts(pool)).toEqual({ states: 51, counties: 3143 });
  });
});
