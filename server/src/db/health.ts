import type { Logger } from '../logger.js';
import { describeDbError } from './errors.js';

export type DbStatus = 'up' | 'down';

export interface DbHealthState {
  status: DbStatus;
  since: string;
  reason: string | null;
}

export interface DbHealth {
  isUp(): boolean;
  state(): DbHealthState;
  nudge(): void;
}

export interface DbHealthMonitorOptions {
  ping: () => Promise<unknown>;
  logger: Logger;
  intervalMs: number;
  pingTimeoutMs: number;
  minNudgeIntervalMs?: number;
  onStatusChange?: (status: DbStatus) => void;
}

const DOWN_BACKOFF_MS = [500, 1000, 2000, 5000];

class PingTimeoutError extends Error {
  constructor(ms: number) {
    super(`ping timed out after ${ms}ms`);
  }
}

function withDeadline<T>(promise: Promise<T>, ms: number): Promise<T> {
  promise.catch(() => undefined);
  let timer: NodeJS.Timeout | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new PingTimeoutError(ms)), ms);
  });
  return Promise.race([promise, deadline]).finally(() => clearTimeout(timer));
}

export class DbHealthMonitor implements DbHealth {
  private status: DbStatus = 'down';
  private since = new Date();
  private reason: string | null = 'not checked yet';
  private failures = 0;
  private timer: NodeJS.Timeout | undefined;
  private nextCheckAt = Infinity;
  private lastCheckStartedAt = -Infinity;
  private inFlight: Promise<void> | undefined;
  private recheckRequested = false;
  private stopped = false;

  constructor(private readonly opts: DbHealthMonitorOptions) {}

  isUp(): boolean {
    return this.status === 'up';
  }

  state(): DbHealthState {
    return { status: this.status, since: this.since.toISOString(), reason: this.reason };
  }

  start(): void {
    this.schedule(0);
  }

  nudge(): void {
    if (this.stopped) return;
    if (this.inFlight) {
      this.recheckRequested = true;
      return;
    }
    const earliest = this.lastCheckStartedAt + (this.opts.minNudgeIntervalMs ?? 1000);
    const at = Math.max(Date.now(), earliest);
    if (at < this.nextCheckAt) this.schedule(at - Date.now());
  }

  async stop(): Promise<void> {
    this.stopped = true;
    clearTimeout(this.timer);
    await this.inFlight;
  }

  private schedule(delayMs: number): void {
    if (this.stopped) return;
    clearTimeout(this.timer);
    this.nextCheckAt = Date.now() + delayMs;
    this.timer = setTimeout(() => void this.runCheck(), delayMs);
    this.timer.unref();
  }

  private async runCheck(): Promise<void> {
    if (this.stopped || this.inFlight) return;
    this.nextCheckAt = Infinity;
    this.lastCheckStartedAt = Date.now();
    this.inFlight = this.check();
    await this.inFlight;
    this.inFlight = undefined;

    if (this.recheckRequested) {
      this.recheckRequested = false;
      this.nudge();
    }
    if (this.nextCheckAt === Infinity) {
      this.schedule(this.isUp() ? this.opts.intervalMs : this.backoffMs());
    }
  }

  private async check(): Promise<void> {
    try {
      await withDeadline(this.opts.ping(), this.opts.pingTimeoutMs);
      this.failures = 0;
      this.setStatus('up', null);
    } catch (err) {
      this.failures++;
      this.setStatus('down', describeDbError(err));
    }
  }

  private backoffMs(): number {
    return DOWN_BACKOFF_MS[Math.min(this.failures, DOWN_BACKOFF_MS.length) - 1] ?? DOWN_BACKOFF_MS[0]!;
  }

  private setStatus(status: DbStatus, reason: string | null): void {
    this.reason = reason;
    if (status === this.status) return;
    const from = this.status;
    this.status = status;
    this.since = new Date();
    if (status === 'down') this.opts.logger.error({ from, to: status, reason }, 'database status changed');
    else this.opts.logger.info({ from, to: status }, 'database status changed');
    this.opts.onStatusChange?.(status);
  }
}
