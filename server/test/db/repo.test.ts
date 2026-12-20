import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadDataset, writeDataset } from '../../src/import/import.js';
import { createMetrics } from '../../src/metrics.js';
import { createStatesRepo, type StatesRepo } from '../../src/statesRepo.js';
import { DATA_DIR, testPool } from './testDb.js';

describe('statesRepo against PostgreSQL', () => {
  let pool: pg.Pool;
  let repo: StatesRepo;

  beforeAll(async () => {
    pool = testPool();
    await writeDataset(await pool.connect(), await loadDataset(DATA_DIR));
    repo = createStatesRepo(pool, createMetrics());
  });

  afterAll(async () => {
    await pool.query("DELETE FROM states WHERE name = 'Zz Empty'");
    await pool.end();
  });

  it('lists all states sorted by name with county counts', async () => {
    const states = await repo.listStates();
    expect(states).toHaveLength(51);
    expect(states.map((s) => s.state)).toEqual([...states.map((s) => s.state)].sort());
    expect(states.find((s) => s.state === 'Iowa')).toEqual({ state: 'Iowa', population: 3090415, countyCount: 99 });
    expect(states.find((s) => s.state === 'Texas')?.countyCount).toBe(254);
  });

  it('reports the Iowa mismatch', async () => {
    const iowa = await repo.getStateDetail('Iowa');
    expect(iowa).toMatchObject({ population: 3090415, countyCount: 99, countyPopulationTotal: 3090416 });
  });

  it('keeps the source order of counties, which is not byte order', async () => {
    const source = JSON.parse(await readFile(path.join(DATA_DIR, 'states', 'Colorado.json'), 'utf8')) as { county: string }[];
    const colorado = await repo.getStateDetail('Colorado');
    expect(colorado?.counties.map((c) => c.county)).toEqual(source.map((c) => c.county));
    expect(source.map((c) => c.county)).not.toEqual(source.map((c) => c.county).sort());
  });

  it('round-trips non-ASCII county names', async () => {
    const nm = await repo.getStateDetail('New Mexico');
    expect(nm?.counties.some((c) => c.county === 'Doña Ana County')).toBe(true);
  });

  it('returns an empty county list and zero total for a state without counties', async () => {
    await pool.query("INSERT INTO states (name, population) VALUES ('Zz Empty', 10)");
    expect(await repo.getStateDetail('Zz Empty')).toEqual({
      state: 'Zz Empty',
      population: 10,
      countyCount: 0,
      countyPopulationTotal: 0,
      counties: [],
    });
  });

  it('returns null for an unknown state', async () => {
    expect(await repo.getStateDetail('Atlantis')).toBeNull();
  });
});
