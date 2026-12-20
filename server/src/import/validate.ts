export const STATE_NAME_RE = /^[A-Za-z][A-Za-z .'-]{0,99}$/;
const MAX_INT32 = 2_147_483_647;
const MAX_COUNTY_NAME = 200;

export interface IndexEntry {
  state: string;
  population: number;
  counties: number;
}

export interface CountyInput {
  county: string;
  population: number;
}

export interface StateInput {
  state: string;
  population: number;
  counties: CountyInput[];
}

export class ValidationError extends Error {
  override name = 'ValidationError';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function assertExactKeys(obj: Record<string, unknown>, keys: readonly string[], where: string): void {
  const actual = Object.keys(obj).sort();
  const expected = [...keys].sort();
  if (actual.length !== expected.length || actual.some((k, i) => k !== expected[i])) {
    throw new ValidationError(`${where}: expected keys [${expected.join(', ')}], got [${actual.join(', ')}]`);
  }
}

function assertCount(value: unknown, where: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > MAX_INT32) {
    throw new ValidationError(`${where}: expected an integer in [0, ${MAX_INT32}], got ${JSON.stringify(value)}`);
  }
  return value;
}

export function parseIndex(raw: unknown): IndexEntry[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new ValidationError('index: expected a non-empty array');
  }
  const seen = new Set<string>();
  return raw.map((item, i) => {
    const where = `index[${i}]`;
    if (!isRecord(item)) throw new ValidationError(`${where}: expected an object`);
    assertExactKeys(item, ['state', 'population', 'counties', 'detail'], where);
    const { state, detail } = item;
    if (typeof state !== 'string' || !STATE_NAME_RE.test(state)) {
      throw new ValidationError(`${where}: invalid state name ${JSON.stringify(state)}`);
    }
    if (typeof detail !== 'string') throw new ValidationError(`${where}: detail must be a string`);
    if (seen.has(state)) throw new ValidationError(`${where}: duplicate state ${state}`);
    seen.add(state);
    return {
      state,
      population: assertCount(item.population, `${where}.population`),
      counties: assertCount(item.counties, `${where}.counties`),
    };
  });
}

export function parseCounties(state: string, raw: unknown): CountyInput[] {
  if (!Array.isArray(raw)) throw new ValidationError(`${state}: expected an array of counties`);
  const seen = new Set<string>();
  return raw.map((item, i) => {
    const where = `${state}[${i}]`;
    if (!isRecord(item)) throw new ValidationError(`${where}: expected an object`);
    assertExactKeys(item, ['county', 'population'], where);
    const { county } = item;
    if (typeof county !== 'string' || county.trim() === '' || county.length > MAX_COUNTY_NAME) {
      throw new ValidationError(`${where}: invalid county name ${JSON.stringify(county)}`);
    }
    if (seen.has(county)) throw new ValidationError(`${where}: duplicate county ${county}`);
    seen.add(county);
    return { county, population: assertCount(item.population, `${where}.population`) };
  });
}

export function buildState(entry: IndexEntry, counties: CountyInput[]): { state: StateInput; warning?: string } {
  if (counties.length !== entry.counties) {
    throw new ValidationError(
      `${entry.state}: index says ${entry.counties} counties, file has ${counties.length}`,
    );
  }
  const total = counties.reduce((sum, c) => sum + c.population, 0);
  const state = { state: entry.state, population: entry.population, counties };
  if (total === entry.population) return { state };
  return {
    state,
    warning: `${entry.state}: county total ${total} differs from state population ${entry.population} by ${total - entry.population}`,
  };
}
