import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { effectScope, nextTick, shallowRef } from 'vue';
import type { StateDetail, StateSummary } from '../types';
import { useStateDetail } from './useStateDetail';

const summary = (state: string): StateSummary => ({ state, population: 1, counties: 1, detail: `/state/${state}` });
const detailOf = (state: string): StateDetail => ({
  state,
  population: 1,
  countyCount: 1,
  countyPopulationTotal: 1,
  populationMatches: true,
  populationDiff: 0,
  counties: [{ county: `${state} County`, population: 1 }],
});

interface Pending {
  url: string;
  signal: AbortSignal;
  resolve: (d: StateDetail) => void;
  reject: (e: unknown) => void;
}

function setup({ honourAbort = true } = {}) {
  const pending: Pending[] = [];
  const load = vi.fn(
    (url: string, signal: AbortSignal) =>
      new Promise<StateDetail>((resolve, reject) => {
        pending.push({ url, signal, resolve, reject });
        if (honourAbort) signal.addEventListener('abort', () => reject(signal.reason));
      }),
  );
  const selected = shallowRef<StateSummary | null>(null);
  const scope = effectScope();
  const result = scope.run(() => useStateDetail(selected, { load, timeoutMs: 1000 }))!;
  return { pending, load, selected, scope, ...result };
}

async function flush() {
  await nextTick();
  await Promise.resolve();
  await nextTick();
}

describe('useStateDetail', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('loads the detail link of the selected state', async () => {
    const t = setup();
    t.selected.value = summary('Iowa');
    await flush();
    expect(t.loading.value).toBe(true);
    expect(t.pending[0]?.url).toBe('/state/Iowa');

    t.pending[0]!.resolve(detailOf('Iowa'));
    await flush();
    expect(t.detail.value?.state).toBe('Iowa');
    expect(t.loading.value).toBe(false);
  });

  it('aborts the previous request and ignores its late answer', async () => {
    const t = setup();
    t.selected.value = summary('Alabama');
    await flush();
    t.selected.value = summary('Iowa');
    await flush();

    expect(t.pending[0]!.signal.aborted).toBe(true);
    t.pending[1]!.resolve(detailOf('Iowa'));
    await flush();
    expect(t.detail.value?.state).toBe('Iowa');
    expect(t.error.value).toBeNull();
  });

  it('a late success of an earlier request never replaces the current one', async () => {
    const t = setup({ honourAbort: false });
    t.selected.value = summary('Alabama');
    await flush();
    t.selected.value = summary('Iowa');
    await flush();

    t.pending[1]!.resolve(detailOf('Iowa'));
    await flush();
    t.pending[0]!.resolve(detailOf('Alabama'));
    await flush();
    expect(t.detail.value?.state).toBe('Iowa');
    expect(t.loading.value).toBe(false);
  });

  it('a late success that arrives while the current request is pending does not show up', async () => {
    const t = setup({ honourAbort: false });
    t.selected.value = summary('Alabama');
    await flush();
    t.selected.value = summary('Iowa');
    await flush();

    t.pending[0]!.resolve(detailOf('Alabama'));
    await flush();
    expect(t.detail.value).toBeNull();
    expect(t.loading.value).toBe(true);
  });

  it('handles A → B → A without showing B or a stale error', async () => {
    const t = setup();
    t.selected.value = summary('Alabama');
    await flush();
    t.pending[0]!.resolve(detailOf('Alabama'));
    await flush();

    t.selected.value = summary('Iowa');
    await flush();
    t.selected.value = summary('Alabama');
    await flush();

    expect(t.detail.value?.state).toBe('Alabama');
    expect(t.loading.value).toBe(false);
    t.pending[1]!.reject(new Error('late failure'));
    await flush();
    expect(t.error.value).toBeNull();
    expect(t.detail.value?.state).toBe('Alabama');
  });

  it('serves cached details without a new request', async () => {
    const t = setup();
    t.selected.value = summary('Iowa');
    await flush();
    t.pending[0]!.resolve(detailOf('Iowa'));
    await flush();
    t.selected.value = summary('Texas');
    await flush();
    t.selected.value = summary('Iowa');
    await flush();
    expect(t.load).toHaveBeenCalledTimes(2);
    expect(t.detail.value?.state).toBe('Iowa');
  });

  it('reports errors and retries without caching failures', async () => {
    const t = setup();
    t.selected.value = summary('Iowa');
    await flush();
    t.pending[0]!.reject(new Error('The service is temporarily unavailable.'));
    await flush();
    expect(t.error.value).toBe('The service is temporarily unavailable.');
    expect(t.loading.value).toBe(false);

    void t.retry();
    await flush();
    expect(t.error.value).toBeNull();
    t.pending[1]!.resolve(detailOf('Iowa'));
    await flush();
    expect(t.detail.value?.state).toBe('Iowa');
  });

  it('distinguishes a timeout from a cancellation', async () => {
    const t = setup();
    t.selected.value = summary('Iowa');
    await flush();
    await vi.advanceTimersByTimeAsync(1000);
    await flush();
    expect(t.error.value).toMatch(/timed out/);
  });

  it('a retry started while loading supersedes the original request', async () => {
    const t = setup();
    t.selected.value = summary('Iowa');
    await flush();
    void t.retry();
    await flush();
    expect(t.pending[0]!.signal.aborted).toBe(true);
    await flush();
    expect(t.error.value).toBeNull();
    expect(t.loading.value).toBe(true);
  });

  it('cancels in-flight work when the scope is disposed', async () => {
    const t = setup();
    t.selected.value = summary('Iowa');
    await flush();
    t.scope.stop();
    expect(t.pending[0]!.signal.aborted).toBe(true);
  });
});
