import { execSync } from 'node:child_process';
import { expect, test, type APIRequestContext } from '@playwright/test';
import { API_URL, BEHIND_NGINX } from '../env';
import { StatesPage } from '../app';

const commands = {
  stop: process.env.DB_STOP_CMD ?? 'docker compose stop db',
  start: process.env.DB_START_CMD ?? 'docker compose start db',
  pause: process.env.DB_PAUSE_CMD ?? 'docker compose pause db',
  unpause: process.env.DB_UNPAUSE_CMD ?? 'docker compose unpause db',
};

function sh(command: string, quiet = false): void {
  execSync(command, { stdio: quiet ? 'ignore' : 'inherit', timeout: 60_000 });
}

async function processStartTime(request: APIRequestContext): Promise<string> {
  const metrics = await (await request.get(`${API_URL}/metrics`)).text();
  const line = metrics.split('\n').find((l) => l.startsWith('process_start_time_seconds '));
  if (!line) throw new Error('process_start_time_seconds metric missing');
  return line;
}

async function readyStatus(request: APIRequestContext): Promise<number> {
  return request.get(`${API_URL}/readyz`).then((res) => res.status(), () => 0);
}

test.describe.configure({ mode: 'serial' });

test.describe('database outages', () => {
  test.afterEach(async ({ request }) => {
    try {
      sh(commands.unpause, true);
    } catch {
      // the database was not paused
    }
    try {
      sh(commands.start, true);
    } catch {
      // the database was already running
    }
    await expect.poll(() => readyStatus(request), { timeout: 60_000 }).toBe(200);
  });

  test('stopped database: fail fast with 503, recover without restarting the API', async ({ page, request }) => {
    const startedAt = await processStartTime(request);
    const app = new StatesPage(page);
    await app.open();

    sh(commands.stop);
    await expect.poll(() => readyStatus(request), { timeout: 20_000 }).toBe(503);

    const t0 = Date.now();
    const res = await request.get(`${API_URL}/states`);
    expect(Date.now() - t0).toBeLessThan(1000);
    expect(res.status()).toBe(503);
    expect(res.headers()['retry-after']).toBe('5');
    expect((await res.json()).error.code).toBe('DB_UNAVAILABLE');
    expect((await request.get(`${API_URL}/livez`)).status()).toBe(200);

    await app.state(app.list1, 'Ohio').click();
    await expect(app.detail.getByRole('alert')).toContainText('temporarily unavailable');

    sh(commands.start);
    await expect.poll(() => readyStatus(request), { timeout: 30_000 }).toBe(200);
    await app.detail.getByRole('button', { name: 'Retry' }).click();
    await expect(app.detail.getByTestId('detail-name')).toHaveText('Ohio');
    expect((await request.get(`${API_URL}/states`)).status()).toBe(200);
    expect(await processStartTime(request)).toBe(startedAt);
  });

  test('frozen database: requests time out instead of hanging, then recover', async ({ request }) => {
    const startedAt = await processStartTime(request);
    sh(commands.pause);

    const t0 = Date.now();
    const res = await request.get(`${API_URL}/state/Iowa`, { timeout: 30_000 });
    const elapsed = Date.now() - t0;
    expect(res.status()).toBe(503);
    expect(elapsed).toBeLessThan(10_000);
    await expect.poll(() => readyStatus(request), { timeout: 20_000 }).toBe(503);

    sh(commands.unpause);
    await expect.poll(() => readyStatus(request), { timeout: 30_000 }).toBe(200);
    expect((await request.get(`${API_URL}/state/Iowa`)).status()).toBe(200);
    expect(await processStartTime(request)).toBe(startedAt);
  });
});

test.describe('API outage behind the web server', () => {
  test.skip(!BEHIND_NGINX, 'needs the proxy in front of the API');

  const stopApi = process.env.API_STOP_CMD ?? 'docker compose stop api';
  const startApi = process.env.API_START_CMD ?? 'docker compose up --detach --no-deps api';

  test.afterEach(async ({ request }) => {
    sh(startApi, true);
    await expect.poll(() => readyStatus(request), { timeout: 60_000 }).toBe(200);
  });

  test('the UI reports a temporary outage and recovers on retry', async ({ page, request }) => {
    const app = new StatesPage(page);
    await app.open();

    sh(stopApi);
    await app.state(app.list1, 'Ohio').click();
    await expect(app.detail.getByRole('alert')).toContainText('temporarily unavailable');

    sh(startApi);
    await expect.poll(() => readyStatus(request), { timeout: 60_000 }).toBe(200);
    await app.detail.getByRole('button', { name: 'Retry' }).click();
    await expect(app.detail.getByTestId('detail-name')).toHaveText('Ohio');
  });
});
