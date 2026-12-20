import { expect, test } from '@playwright/test';
import { API_URL } from '../env';

test.describe('API contract', () => {
  test('state list mirrors the provided index format', async ({ request }) => {
    const res = await request.get(`${API_URL}/states`);
    expect(res.status()).toBe(200);
    const states = (await res.json()) as Record<string, unknown>[];
    expect(states).toHaveLength(51);
    expect(states[0]).toEqual({ state: 'Alabama', population: 4833722, counties: 67, detail: '/state/Alabama' });
    expect(states.find((s) => s.state === 'District of Columbia')?.detail).toBe('/state/District%20of%20Columbia');
  });

  test('provided-style links with + are accepted', async ({ request }) => {
    const res = await request.get(`${API_URL}/state/District+of+Columbia`);
    expect(res.status()).toBe(200);
    expect(await res.json()).toMatchObject({ state: 'District of Columbia', countyCount: 1, populationMatches: true });
  });

  test('errors are JSON with stable codes', async ({ request }) => {
    const unknownRoute = await request.get(`${API_URL}/nope`);
    expect(unknownRoute.status()).toBe(404);
    expect((await unknownRoute.json()).error.code).toBe('NOT_FOUND');

    const unknownState = await request.get(`${API_URL}/state/Atlantis`);
    expect(unknownState.status()).toBe(404);
    expect((await unknownState.json()).error.code).toBe('STATE_NOT_FOUND');

    const badEncoding = await request.get(`${API_URL}/state/%E0%A4%A`);
    expect(badEncoding.status()).toBe(400);

    const wrongMethod = await request.post(`${API_URL}/states`);
    expect(wrongMethod.status()).toBe(405);
    expect(wrongMethod.headers().allow).toBe('GET, HEAD');
  });

  test('probes and metrics are served by the API', async ({ request }) => {
    expect((await request.get(`${API_URL}/livez`)).status()).toBe(200);
    expect(await (await request.get(`${API_URL}/readyz`)).json()).toMatchObject({ status: 'ready' });
    expect((await request.get(`${API_URL}/states`)).status()).toBe(200);
    const metrics = await (await request.get(`${API_URL}/metrics`)).text();
    expect(metrics).toContain('db_up 1');
    expect(metrics).toMatch(/http_requests_total\{method="GET",route="\/states",status_code="200"\}/);
  });

  test('the web server exposes the app but not the internal endpoints', async ({ request, baseURL }) => {
    test.skip(process.env.WEB_SERVER !== 'nginx', 'only meaningful behind the production nginx config');
    expect((await request.get(`${baseURL}/`)).status()).toBe(200);
    for (const path of ['/metrics', '/readyz', '/livez', '/states/', '/nope']) {
      expect((await request.get(`${baseURL}${path}`)).status(), path).toBe(404);
    }
    expect((await request.get(`${baseURL}/states`)).status()).toBe(200);
  });
});
