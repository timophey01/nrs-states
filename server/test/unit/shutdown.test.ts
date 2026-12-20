import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app.js';
import { createMetrics } from '../../src/metrics.js';
import { createShutdown } from '../../src/shutdown.js';
import { fakeDbHealth, silentLogger } from '../helpers.js';

function get(port: number, agent: http.Agent): Promise<{ status: number; connection?: string }> {
  return new Promise((resolve, reject) => {
    http
      .get({ host: '127.0.0.1', port, path: '/states', agent }, (res) => {
        res.resume();
        res.on('end', () => resolve({ status: res.statusCode!, connection: res.headers.connection }));
      })
      .on('error', reject);
  });
}

async function startServer(listStates: () => Promise<never[]>, timeoutMs: number) {
  const repo = { listStates: vi.fn(listStates), getStateDetail: vi.fn() };
  const app = createApp({ repo, dbHealth: fakeDbHealth(true), metrics: createMetrics(), logger: silentLogger });
  const server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  const port = (server.address() as AddressInfo).port;

  const monitor = { stop: vi.fn(async () => undefined) };
  const pool = { end: vi.fn(async () => undefined) };
  const exit = vi.fn<(code: number) => void>();
  const shutdown = createShutdown({ server, monitor, pool, logger: silentLogger, timeoutMs, exit });
  return { server, port, repo, monitor, pool, exit, shutdown };
}

const agents: http.Agent[] = [];
afterEach(() => agents.splice(0).forEach((a) => a.destroy()));

describe('graceful shutdown', () => {
  it('lets in-flight requests finish, refuses new ones, then releases resources in order', async () => {
    let release!: (rows: never[]) => void;
    const ctx = await startServer(() => new Promise((resolve) => (release = resolve)), 5000);
    const agent = new http.Agent({ keepAlive: true });
    agents.push(agent);

    const inFlight = get(ctx.port, agent);
    await vi.waitFor(() => expect(ctx.repo.listStates).toHaveBeenCalled());

    const done = ctx.shutdown('test');
    await expect(get(ctx.port, new http.Agent())).rejects.toThrow(/ECONNREFUSED/);
    expect(ctx.pool.end).not.toHaveBeenCalled();

    release([]);
    await expect(inFlight).resolves.toEqual({ status: 200, connection: 'close' });
    await done;

    expect(ctx.monitor.stop).toHaveBeenCalled();
    expect(ctx.pool.end).toHaveBeenCalled();
    expect(ctx.monitor.stop.mock.invocationCallOrder[0]).toBeLessThan(ctx.pool.end.mock.invocationCallOrder[0]!);
    expect(ctx.exit).toHaveBeenCalledWith(0);
  });

  it('force-closes connections and exits with 1 when requests hang past the timeout', async () => {
    const ctx = await startServer(() => new Promise<never[]>(() => undefined), 100);
    const agent = new http.Agent({ keepAlive: true });
    agents.push(agent);

    const hanging = get(ctx.port, agent);
    await vi.waitFor(() => expect(ctx.repo.listStates).toHaveBeenCalled());
    void ctx.shutdown('test');

    await expect(hanging).rejects.toThrow(/socket hang up|ECONNRESET/);
    await vi.waitFor(() => expect(ctx.exit).toHaveBeenCalledWith(1));
    expect(ctx.pool.end).not.toHaveBeenCalled();
  });

  it('answers a request on an idle keep-alive socket during shutdown instead of resetting it', async () => {
    const ctx = await startServer(async () => [], 5000);
    const agent = new http.Agent({ keepAlive: true, maxSockets: 1 });
    agents.push(agent);

    await expect(get(ctx.port, agent)).resolves.toMatchObject({ status: 200 });
    const done = ctx.shutdown('test');
    await expect(get(ctx.port, agent)).resolves.toEqual({ status: 200, connection: 'close' });
    await done;
    expect(ctx.exit).toHaveBeenCalledWith(0);
  });

  it('runs only once', async () => {
    const ctx = await startServer(async () => [], 5000);
    await Promise.all([ctx.shutdown('a'), ctx.shutdown('b')]);
    expect(ctx.exit).toHaveBeenCalledTimes(1);
    expect(ctx.pool.end).toHaveBeenCalledTimes(1);
  });
});
