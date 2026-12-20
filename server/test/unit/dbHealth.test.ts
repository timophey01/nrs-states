import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DbHealthMonitor } from '../../src/db/health.js';
import { silentLogger } from '../helpers.js';

function deferred() {
  let resolve!: () => void;
  let reject!: (err: Error) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function refused() {
  return Promise.reject(Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' }));
}

function createMonitor(ping: () => Promise<unknown>, onStatusChange = vi.fn()) {
  const monitor = new DbHealthMonitor({
    ping,
    logger: silentLogger,
    intervalMs: 5000,
    pingTimeoutMs: 1500,
    minNudgeIntervalMs: 1000,
    onStatusChange,
  });
  return { monitor, onStatusChange };
}

describe('DbHealthMonitor', () => {
  let monitor: DbHealthMonitor | undefined;

  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(async () => {
    await monitor?.stop();
    vi.useRealTimers();
  });

  it('starts down and pings immediately', async () => {
    const ping = vi.fn().mockResolvedValue(undefined);
    ({ monitor } = createMonitor(ping));
    expect(monitor.isUp()).toBe(false);

    monitor.start();
    await vi.advanceTimersByTimeAsync(0);

    expect(ping).toHaveBeenCalledTimes(1);
    expect(monitor.state()).toMatchObject({ status: 'up', reason: null });
  });

  it('pings on the regular interval while up', async () => {
    const ping = vi.fn().mockResolvedValue(undefined);
    ({ monitor } = createMonitor(ping));
    monitor.start();
    await vi.advanceTimersByTimeAsync(0);

    await vi.advanceTimersByTimeAsync(4999);
    expect(ping).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(ping).toHaveBeenCalledTimes(2);
  });

  it('goes down with a reason on an explicit failure and backs off 0.5s → 1s → 2s → 5s', async () => {
    const ping = vi.fn().mockResolvedValueOnce(undefined).mockImplementation(refused);
    let onStatusChange;
    ({ monitor, onStatusChange } = createMonitor(ping));
    monitor.start();
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(5000);

    expect(monitor.state()).toMatchObject({ status: 'down', reason: 'connect ECONNREFUSED' });
    expect(onStatusChange.mock.calls).toEqual([['up'], ['down']]);

    for (const [delay, expectedCalls] of [[500, 3], [1000, 4], [2000, 5], [5000, 6], [5000, 7]] as const) {
      await vi.advanceTimersByTimeAsync(delay - 1);
      expect(ping).toHaveBeenCalledTimes(expectedCalls - 1);
      await vi.advanceTimersByTimeAsync(1);
      expect(ping).toHaveBeenCalledTimes(expectedCalls);
    }
  });

  it('recovers after a single successful ping', async () => {
    const ping = vi.fn().mockImplementationOnce(refused).mockResolvedValue(undefined);
    ({ monitor } = createMonitor(ping));
    monitor.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(monitor.isUp()).toBe(false);

    await vi.advanceTimersByTimeAsync(500);
    expect(monitor.isUp()).toBe(true);
  });

  it('treats a ping that exceeds the deadline as down and ignores its late result', async () => {
    const slow = deferred();
    const ping = vi.fn().mockResolvedValueOnce(undefined).mockReturnValueOnce(slow.promise).mockImplementation(refused);
    ({ monitor } = createMonitor(ping));
    monitor.start();
    await vi.advanceTimersByTimeAsync(5000);

    await vi.advanceTimersByTimeAsync(1500);
    expect(monitor.state()).toMatchObject({ status: 'down', reason: 'ping timed out after 1500ms' });

    slow.resolve();
    await vi.advanceTimersByTimeAsync(0);
    expect(monitor.isUp()).toBe(false);
  });

  it('never runs two pings at once', async () => {
    const slow = deferred();
    const ping = vi.fn().mockReturnValueOnce(slow.promise).mockResolvedValue(undefined);
    ({ monitor } = createMonitor(ping));
    monitor.start();
    await vi.advanceTimersByTimeAsync(0);

    monitor.nudge();
    monitor.nudge();
    await vi.advanceTimersByTimeAsync(1000);
    expect(ping).toHaveBeenCalledTimes(1);

    slow.resolve();
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(1000);
    expect(ping).toHaveBeenCalledTimes(2);
  });

  it('rate-limits nudges to one ping per second', async () => {
    const ping = vi.fn().mockResolvedValue(undefined);
    ({ monitor } = createMonitor(ping));
    monitor.start();
    await vi.advanceTimersByTimeAsync(0);

    for (let i = 0; i < 50; i++) monitor.nudge();
    await vi.advanceTimersByTimeAsync(999);
    expect(ping).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(ping).toHaveBeenCalledTimes(2);

    for (let i = 0; i < 50; i++) monitor.nudge();
    await vi.advanceTimersByTimeAsync(1000);
    expect(ping).toHaveBeenCalledTimes(3);
  });

  it('stop() waits for the in-flight ping and schedules nothing afterwards', async () => {
    const slow = deferred();
    const ping = vi.fn().mockReturnValueOnce(slow.promise).mockResolvedValue(undefined);
    ({ monitor } = createMonitor(ping));
    monitor.start();
    await vi.advanceTimersByTimeAsync(0);

    let stopped = false;
    const stopping = monitor.stop().then(() => (stopped = true));
    await vi.advanceTimersByTimeAsync(0);
    expect(stopped).toBe(false);

    slow.resolve();
    await stopping;
    monitor.nudge();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(ping).toHaveBeenCalledTimes(1);
  });
});
