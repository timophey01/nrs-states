<script setup lang="ts">
import type { StateSummary } from '../types';

defineProps<{
  title: string;
  items: StateSummary[];
  highlighted: ReadonlySet<string>;
  selectedName: string | null;
  emptyText?: string;
}>();

const emit = defineEmits<{ select: [name: string]; toggle: [name: string] }>();

function onClick(event: MouseEvent, name: string): void {
  if (event.detail > 1) return;
  emit('select', name);
}

function onKeydown(event: KeyboardEvent, name: string): void {
  if (event.key === 'Enter' && event.shiftKey) {
    event.preventDefault();
    emit('toggle', name);
  }
}
</script>

<template>
  <section
    class="panel list-panel"
    :aria-label="title"
  >
    <h2 class="panel-title">
      {{ title }} <span class="count">{{ items.length }}</span>
    </h2>
    <ul
      v-if="items.length"
      class="state-list"
      data-testid="state-list"
    >
      <li
        v-for="item in items"
        :key="item.state"
      >
        <button
          type="button"
          class="state-item"
          :class="{ highlighted: highlighted.has(item.state), selected: item.state === selectedName }"
          :aria-current="item.state === selectedName ? 'true' : undefined"
          @click="onClick($event, item.state)"
          @dblclick="emit('toggle', item.state)"
          @keydown="onKeydown($event, item.state)"
        >
          <span class="state-name">{{ item.state }}</span>
          <span
            v-if="highlighted.has(item.state)"
            class="visually-hidden"
          > (highlighted)</span>
        </button>
      </li>
    </ul>
    <p
      v-else
      class="empty muted"
    >
      {{ emptyText ?? 'No states.' }}
    </p>
  </section>
</template>
