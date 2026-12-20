<script setup lang="ts">
const query = defineModel<string>({ required: true });
defineProps<{ label: string; resultCount: number }>();
</script>

<template>
  <section class="panel search-panel">
    <label
      class="search-label"
      for="state-search"
    >{{ label }}</label>
    <div class="search-field">
      <input
        id="state-search"
        v-model="query"
        type="search"
        placeholder="Type to filter, e.g. “ne”"
        autocomplete="off"
        spellcheck="false"
        aria-describedby="state-search-count"
      >
      <button
        v-if="query"
        type="button"
        class="clear"
        aria-label="Clear filter"
        @click="query = ''"
      >
        ×
      </button>
    </div>
    <p
      id="state-search-count"
      class="muted"
      aria-live="polite"
    >
      {{ resultCount }} {{ resultCount === 1 ? 'match' : 'matches' }}
    </p>
  </section>
</template>
