<script setup lang="ts">
import { computed, onMounted, ref, shallowRef } from 'vue';
import { fetchStates } from './api';
import SearchBox from './components/SearchBox.vue';
import StateDetailPanel from './components/StateDetail.vue';
import StateList from './components/StateList.vue';
import { useStateDetail } from './composables/useStateDetail';
import type { StateSummary } from './types';
import { filterByName } from './utils/filter';

const STATES_TIMEOUT_MS = 10_000;

const states = shallowRef<StateSummary[]>([]);
const statesError = ref<string | null>(null);
const statesLoading = ref(true);
const highlighted = shallowRef<ReadonlySet<string>>(new Set());
const selected = shallowRef<StateSummary | null>(null);
const query = ref('');

const filteredStates = computed(() => filterByName(states.value, query.value, (s) => s.state));
const { detail, error, loading, retry } = useStateDetail(selected);

async function loadStates(): Promise<void> {
  statesLoading.value = true;
  statesError.value = null;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(new DOMException('Request timed out', 'TimeoutError')), STATES_TIMEOUT_MS);
  try {
    states.value = await fetchStates(ctrl.signal);
  } catch (err) {
    if (err instanceof DOMException && err.name === 'TimeoutError') statesError.value = 'Loading the states timed out. Please retry.';
    else statesError.value = err instanceof Error ? err.message : 'Failed to load states.';
  } finally {
    clearTimeout(timer);
    statesLoading.value = false;
  }
}

function select(name: string): void {
  if (selected.value?.state === name) {
    if (error.value) void retry();
    return;
  }
  selected.value = states.value.find((s) => s.state === name) ?? null;
}

function toggle(name: string): void {
  const next = new Set(highlighted.value);
  if (!next.delete(name)) next.add(name);
  highlighted.value = next;
}

onMounted(loadStates);
</script>

<template>
  <header class="app-header">
    <h1>U.S. States &amp; Counties</h1>
    <p class="muted">
      Click a state for details · Double-click (or Shift+Enter) to highlight
    </p>
  </header>

  <main class="layout">
    <div
      v-if="statesError"
      class="panel error states-error"
      role="alert"
    >
      <p>{{ statesError }}</p>
      <button
        type="button"
        @click="loadStates"
      >
        Retry
      </button>
    </div>
    <p
      v-else-if="statesLoading"
      class="panel placeholder muted states-loading"
    >
      Loading states…
    </p>
    <template v-else>
      <div class="area-list1">
        <StateList
          title="All states"
          :items="states"
          :highlighted="highlighted"
          :selected-name="selected?.state ?? null"
          data-testid="list-1"
          @select="select"
          @toggle="toggle"
        />
      </div>
      <div class="area-search">
        <SearchBox
          v-model="query"
          label="Filter list 2"
          :result-count="filteredStates.length"
        />
      </div>
      <div class="area-list2">
        <StateList
          title="Filtered states"
          :items="filteredStates"
          :highlighted="highlighted"
          :selected-name="selected?.state ?? null"
          empty-text="No states match the filter."
          data-testid="list-2"
          @select="select"
          @toggle="toggle"
        />
      </div>
    </template>
    <div class="area-detail">
      <StateDetailPanel
        :detail="detail"
        :loading="loading"
        :error="error"
        :has-selection="selected !== null"
        @retry="retry"
      />
    </div>
  </main>
</template>
