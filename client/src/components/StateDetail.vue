<script setup lang="ts">
import { useTemplateRef, watch } from 'vue';
import type { StateDetail } from '../types';
import { formatNumber } from '../utils/format';

const props = defineProps<{
  detail: StateDetail | null;
  loading: boolean;
  error: string | null;
  hasSelection: boolean;
}>();

defineEmits<{ retry: [] }>();

const panel = useTemplateRef<HTMLElement>('panel');
watch(
  () => props.detail,
  () => {
    if (panel.value) panel.value.scrollTop = 0;
  },
  { flush: 'post' },
);
</script>

<template>
  <section
    ref="panel"
    class="panel detail-panel"
    aria-label="State details"
    aria-live="polite"
    data-testid="detail-panel"
  >
    <p
      v-if="!hasSelection"
      class="placeholder muted"
    >
      Click a state to see its counties.
    </p>
    <p
      v-else-if="loading"
      class="placeholder muted"
    >
      Loading…
    </p>
    <div
      v-else-if="error"
      class="error"
      role="alert"
    >
      <p>{{ error }}</p>
      <button
        type="button"
        @click="$emit('retry')"
      >
        Retry
      </button>
    </div>
    <template v-else-if="detail">
      <header class="detail-header">
        <h2 data-testid="detail-name">
          {{ detail.state }}
        </h2>
        <dl class="stats">
          <div>
            <dt>State population</dt>
            <dd data-testid="state-population">
              {{ formatNumber(detail.population) }}
            </dd>
          </div>
          <div>
            <dt>Counties</dt>
            <dd data-testid="county-count">
              {{ formatNumber(detail.countyCount) }}
            </dd>
          </div>
          <div>
            <dt>Sum of county populations</dt>
            <dd data-testid="county-total">
              {{ formatNumber(detail.countyPopulationTotal) }}
            </dd>
          </div>
        </dl>
        <p
          class="badge"
          :class="detail.populationMatches ? 'ok' : 'mismatch'"
          data-testid="population-match"
        >
          <template v-if="detail.populationMatches">
            ✓ County totals match the state population
          </template>
          <template v-else>
            ✗ County totals differ from the state population by
            {{ detail.populationDiff > 0 ? '+' : '' }}{{ formatNumber(detail.populationDiff) }}
          </template>
        </p>
      </header>
      <div class="table-scroll">
        <table>
          <thead>
            <tr>
              <th scope="col">
                County
              </th>
              <th
                scope="col"
                class="num"
              >
                Population
              </th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="county in detail.counties"
              :key="county.county"
            >
              <td>{{ county.county }}</td>
              <td class="num">
                {{ formatNumber(county.population) }}
              </td>
            </tr>
          </tbody>
          <tfoot>
            <tr>
              <th scope="row">
                Total
              </th>
              <td class="num">
                {{ formatNumber(detail.countyPopulationTotal) }}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
    </template>
  </section>
</template>
