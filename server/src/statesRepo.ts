import type pg from 'pg';
import { classifyDbError, DbError } from './db/errors.js';
import type { Metrics } from './metrics.js';

export interface StateSummary {
  state: string;
  population: number;
  countyCount: number;
}

export interface County {
  county: string;
  population: number;
}

export interface StateDetail {
  state: string;
  population: number;
  countyCount: number;
  countyPopulationTotal: number;
  counties: County[];
}

export interface StatesRepo {
  listStates(): Promise<StateSummary[]>;
  getStateDetail(name: string): Promise<StateDetail | null>;
}

const LIST_STATES_SQL = `
  SELECT s.name AS state, s.population, COUNT(c.id)::int AS county_count
  FROM states s
  LEFT JOIN counties c ON c.state_id = s.id
  GROUP BY s.id
  ORDER BY s.name COLLATE "C"`;

const STATE_DETAIL_SQL = `
  SELECT s.name AS state,
         s.population,
         COUNT(c.id)::int AS county_count,
         COALESCE(SUM(c.population), 0)::bigint AS county_total,
         COALESCE(
           json_agg(json_build_object('county', c.name, 'population', c.population) ORDER BY c.position)
             FILTER (WHERE c.id IS NOT NULL),
           '[]'::json
         ) AS counties
  FROM states s
  LEFT JOIN counties c ON c.state_id = s.id
  WHERE s.name = $1
  GROUP BY s.id`;

interface SummaryRow {
  state: string;
  population: number;
  county_count: number;
}

interface DetailRow extends SummaryRow {
  county_total: string;
  counties: County[];
}

export function createStatesRepo(pool: pg.Pool, metrics: Metrics): StatesRepo {
  async function run<R extends pg.QueryResultRow>(name: string, sql: string, params: unknown[] = []): Promise<R[]> {
    const stopTimer = metrics.dbQueryDuration.startTimer({ query: name });
    try {
      const result = await pool.query<R>(sql, params);
      return result.rows;
    } catch (err) {
      const kind = classifyDbError(err);
      metrics.dbErrors.inc({ kind });
      throw new DbError(kind, err);
    } finally {
      stopTimer();
    }
  }

  return {
    async listStates() {
      const rows = await run<SummaryRow>('list_states', LIST_STATES_SQL);
      return rows.map((r) => ({ state: r.state, population: r.population, countyCount: r.county_count }));
    },

    async getStateDetail(name) {
      const [row] = await run<DetailRow>('get_state_detail', STATE_DETAIL_SQL, [name]);
      if (!row) return null;
      const total = Number(row.county_total);
      if (!Number.isSafeInteger(total)) throw new Error(`county total for ${name} is not a safe integer`);
      return {
        state: row.state,
        population: row.population,
        countyCount: row.county_count,
        countyPopulationTotal: total,
        counties: row.counties,
      };
    },
  };
}
