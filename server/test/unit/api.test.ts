import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app.js';
import { DbError } from '../../src/db/errors.js';
import { createMetrics } from '../../src/metrics.js';
import type { StateDetail, StatesRepo } from '../../src/statesRepo.js';
import { fakeDbHealth, silentLogger } from '../helpers.js';

const iowa: StateDetail = {
  state: 'Iowa',
  population: 3090415,
  countyCount: 2,
  countyPopulationTotal: 3090416,
  counties: [
    { county: 'Adair County', population: 3090000 },
    { county: 'Adams County', population: 416 },
  ],
};

function setup() {
  const repo = {
    listStates: vi.fn<StatesRepo['listStates']>().mockResolvedValue([
      { state: 'Iowa', population: 3090415, countyCount: 99 },
      { state: 'New York', population: 19651127, countyCount: 62 },
    ]),
    getStateDetail: vi.fn<StatesRepo['getStateDetail']>(async (name) => (name === 'Iowa' ? iowa : null)),
  };
  const dbHealth = fakeDbHealth(true);
  const metrics = createMetrics();
  const app = createApp({ repo, dbHealth, metrics, logger: silentLogger });
  return { app, repo, dbHealth, metrics };
}

let ctx: ReturnType<typeof setup>;
beforeEach(() => {
  ctx = setup();
});

describe('GET /states', () => {
  it('mirrors the provided index format with relative detail links', async () => {
    const res = await request(ctx.app).get('/states').expect(200);
    expect(res.headers['cache-control']).toBe('no-cache');
    expect(res.body).toEqual([
      { state: 'Iowa', population: 3090415, counties: 99, detail: '/state/Iowa' },
      { state: 'New York', population: 19651127, counties: 62, detail: '/state/New%20York' },
    ]);
  });

  it('answers HEAD without a body', async () => {
    const res = await request(ctx.app).head('/states').expect(200);
    expect(res.text).toBeUndefined();
  });
});

describe('GET /state/:name', () => {
  it('returns counties in order with totals and the mismatch flag', async () => {
    const res = await request(ctx.app).get('/state/Iowa').expect(200);
    expect(res.body).toEqual({
      state: 'Iowa',
      population: 3090415,
      countyCount: 2,
      countyPopulationTotal: 3090416,
      populationMatches: false,
      populationDiff: 1,
      counties: iowa.counties,
    });
  });

  it.each(['/state/New%20York', '/state/New+York', '/state/New%2BYork'])('decodes %s to "New York"', async (path) => {
    await request(ctx.app).get(path).expect(404);
    expect(ctx.repo.getStateDetail).toHaveBeenCalledWith('New York');
  });

  it('returns a JSON 404 for an unknown state', async () => {
    const res = await request(ctx.app).get('/state/Atlantis').expect(404);
    expect(res.body.error).toMatchObject({ code: 'STATE_NOT_FOUND' });
  });

  it.each([
    ['malformed percent-encoding', '/state/%E0%A4%A'],
    ['encoded slash', '/state/..%2F..%2Fetc'],
    ['double-encoded space', '/state/New%2520York'],
    ['overlong name', `/state/${'a'.repeat(101)}`],
  ])('rejects %s with 400', async (_label, path) => {
    const res = await request(ctx.app).get(path).expect(400);
    expect(res.body.error).toMatchObject({ code: 'BAD_REQUEST' });
    expect(res.headers['cache-control']).toBe('no-store');
    expect(ctx.repo.getStateDetail).not.toHaveBeenCalled();
  });
});

describe('database unavailability', () => {
  it('fails fast with 503 without touching the repo when the database is down', async () => {
    ctx.dbHealth.setUp(false);
    const res = await request(ctx.app).get('/states').expect(503);
    expect(res.headers['retry-after']).toBe('5');
    expect(res.body.error).toMatchObject({ code: 'DB_UNAVAILABLE' });
    expect(ctx.repo.listStates).not.toHaveBeenCalled();
    expect(ctx.dbHealth.nudge).toHaveBeenCalledTimes(1);
  });

  it.each(['unavailable', 'timeout'] as const)('maps a %s error from the repo to 503 and nudges the monitor', async (kind) => {
    ctx.repo.listStates.mockRejectedValue(new DbError(kind, new Error('Connection terminated')));
    await request(ctx.app).get('/states').expect(503);
    expect(ctx.dbHealth.nudge).toHaveBeenCalledTimes(1);
  });

  it('maps a query error to 500 without leaking details', async () => {
    ctx.repo.listStates.mockRejectedValue(new DbError('query', new Error('relation "states" does not exist')));
    const res = await request(ctx.app).get('/states').expect(500);
    expect(res.body.error).toMatchObject({ code: 'INTERNAL_ERROR', message: 'Internal server error' });
    expect(JSON.stringify(res.body)).not.toContain('relation');
    expect(ctx.dbHealth.nudge).not.toHaveBeenCalled();
  });

  it('maps unexpected exceptions to 500', async () => {
    ctx.repo.getStateDetail.mockRejectedValue(new TypeError('boom'));
    await request(ctx.app).get('/state/Iowa').expect(500);
  });
});

describe('probes', () => {
  it('liveness ignores the database', async () => {
    ctx.dbHealth.setUp(false);
    await request(ctx.app).get('/livez').expect(200, { status: 'ok' });
  });

  it('readiness follows the database status and reports the reason', async () => {
    await request(ctx.app).get('/readyz').expect(200);
    ctx.dbHealth.setUp(false);
    const res = await request(ctx.app).get('/readyz').expect(503);
    expect(res.body).toMatchObject({ status: 'not_ready', checks: { db: { status: 'down', reason: expect.stringContaining('ECONNREFUSED') } } });
  });
});

describe('routing errors', () => {
  it('returns JSON 404 for unknown routes', async () => {
    const res = await request(ctx.app).get('/nope').expect(404);
    expect(res.body.error).toMatchObject({ code: 'NOT_FOUND' });
    expect(res.body.error.requestId).toEqual(expect.any(String));
  });

  it('returns 405 with Allow for wrong methods, even when the database is down', async () => {
    ctx.dbHealth.setUp(false);
    const res = await request(ctx.app).post('/states').expect(405);
    expect(res.headers.allow).toBe('GET, HEAD');
    expect(res.body.error).toMatchObject({ code: 'METHOD_NOT_ALLOWED' });
    await request(ctx.app).delete('/state/Iowa').expect(405);
  });

  it('answers OPTIONS with 204 and Allow', async () => {
    const res = await request(ctx.app).options('/states').expect(204);
    expect(res.headers.allow).toBe('GET, HEAD');
  });
});

describe('request ids', () => {
  it('echoes a valid incoming X-Request-Id', async () => {
    const res = await request(ctx.app).get('/nope').set('X-Request-Id', 'abc-123');
    expect(res.headers['x-request-id']).toBe('abc-123');
    expect(res.body.error.requestId).toBe('abc-123');
  });

  it('replaces an invalid X-Request-Id', async () => {
    const res = await request(ctx.app).get('/livez').set('X-Request-Id', 'bad id\twith spaces');
    expect(res.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
  });
});

describe('GET /metrics', () => {
  it('exposes route templates, never raw paths', async () => {
    await request(ctx.app).get('/states');
    await request(ctx.app).get('/state/Iowa');
    await request(ctx.app).get('/state/Atlantis');
    await request(ctx.app).get('/does-not-exist');
    await request(ctx.app).get('/state/%E0%A4%A');

    const res = await request(ctx.app).get('/metrics').expect(200);
    expect(res.headers['content-type']).toBe(ctx.metrics.registry.contentType);
    expect(res.text).toContain('http_requests_total{method="GET",route="/states",status_code="200"} 1');
    expect(res.text).toContain('http_requests_total{method="GET",route="/state/:name",status_code="200"} 1');
    expect(res.text).toContain('http_requests_total{method="GET",route="/state/:name",status_code="404"} 1');
    expect(res.text).toContain('http_requests_total{method="GET",route="unmatched",status_code="404"} 1');
    expect(res.text).toContain('http_requests_total{method="GET",route="unmatched",status_code="400"} 1');
    expect(res.text).not.toContain('Atlantis');
    expect(res.text).toContain('process_cpu_seconds_total');
  });

  it('normalises unknown HTTP methods', async () => {
    await request(ctx.app).patch('/states');
    const res = await request(ctx.app).get('/metrics');
    expect(res.text).toContain('http_requests_total{method="PATCH",route="/states",status_code="405"} 1');
  });
});
