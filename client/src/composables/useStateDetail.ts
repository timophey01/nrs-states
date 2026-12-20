import { onScopeDispose, ref, shallowRef, watch, type Ref } from 'vue';
import { fetchStateDetail } from '../api';
import type { StateDetail, StateSummary } from '../types';

type Loader = (detail: string, signal: AbortSignal) => Promise<StateDetail>;

export interface UseStateDetailOptions {
  timeoutMs?: number;
  load?: Loader;
}

function isTimeout(reason: unknown): boolean {
  return reason instanceof DOMException && reason.name === 'TimeoutError';
}

export function useStateDetail(selected: Ref<StateSummary | null>, options: UseStateDetailOptions = {}) {
  const { timeoutMs = 10_000, load = fetchStateDetail } = options;
  const detail = shallowRef<StateDetail | null>(null);
  const error = ref<string | null>(null);
  const loading = ref(false);
  const cache = new Map<string, StateDetail>();
  let generation = 0;
  let controller: AbortController | null = null;

  function cancel(): void {
    generation++;
    controller?.abort();
    controller = null;
  }

  async function show(state: StateSummary | null): Promise<void> {
    cancel();
    const current = generation;
    error.value = null;

    const cached = state && cache.get(state.detail);
    if (!state || cached) {
      detail.value = cached ?? null;
      loading.value = false;
      return;
    }

    detail.value = null;
    loading.value = true;
    const ctrl = new AbortController();
    controller = ctrl;
    const timer = setTimeout(() => ctrl.abort(new DOMException('Request timed out', 'TimeoutError')), timeoutMs);

    try {
      const data = await load(state.detail, ctrl.signal);
      cache.set(state.detail, data);
      if (current === generation) detail.value = data;
    } catch (err) {
      if (current !== generation) return;
      if (isTimeout(ctrl.signal.reason)) error.value = 'The request timed out. Please retry.';
      else error.value = err instanceof Error ? err.message : 'Failed to load state details.';
    } finally {
      clearTimeout(timer);
      if (current === generation) {
        loading.value = false;
        controller = null;
      }
    }
  }

  watch(selected, (state) => void show(state), { immediate: true });
  onScopeDispose(cancel);

  return { detail, error, loading, retry: () => show(selected.value) };
}
