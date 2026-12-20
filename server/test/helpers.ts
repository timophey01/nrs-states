import { pino } from 'pino';
import { vi } from 'vitest';
import type { DbHealth, DbHealthState } from '../src/db/health.js';

export const silentLogger = pino({ level: 'silent' });

export function fakeDbHealth(initiallyUp = true) {
  let up = initiallyUp;
  const health = {
    nudge: vi.fn(),
    isUp: () => up,
    state: (): DbHealthState =>
      up
        ? { status: 'up', since: '2026-01-01T00:00:00.000Z', reason: null }
        : { status: 'down', since: '2026-01-01T00:00:00.000Z', reason: 'ECONNREFUSED connect failed' },
    setUp(value: boolean) {
      up = value;
    },
  };
  return health satisfies DbHealth;
}
