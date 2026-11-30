<script setup lang="ts">
import type { ThemeMode } from '../types'

const props = withDefaults(
  defineProps<{
    sessionName: string
    phaseLabel: string
    idx: number
    total: number
    elapsed: string
    theme: ThemeMode
    fullscreen: boolean
    hideContext?: boolean
    minimal?: boolean
  }>(),
  { hideContext: false, minimal: false }
)

const emit = defineEmits<{
  (e: 'toggle-fullscreen'): void
}>()

const isMac = typeof window !== 'undefined' && window.electron?.process?.platform === 'darwin'
</script>

<template>
  <header class="bar" :class="{ 'bar--mac': isMac }">
    <div v-if="!minimal && !hideContext" class="ctx">
      <span class="ctx__name">{{ sessionName }}</span>
      <span class="ctx__sep">·</span>
      <span class="ctx__meta tnum">{{ phaseLabel }} {{ idx }}/{{ total }} · {{ elapsed }}</span>
    </div>

    <span class="spacer" />

    <div v-if="!minimal" class="actions">
      <button
        class="ico tap"
        :title="fullscreen ? '退出填充（⌘⇧F）' : '填充屏幕（⌘⇧F）'"
        @click="emit('toggle-fullscreen')"
      >
        <svg v-if="!fullscreen" viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
          <path
            d="M7.2 3.6H3.6v3.6M12.8 3.6h3.6v3.6M7.2 16.4H3.6v-3.6M12.8 16.4h3.6v-3.6"
            fill="none"
            stroke="currentColor"
            stroke-width="1.5"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </svg>
        <svg v-else viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
          <path
            d="M3.6 7.2h3.6V3.6M16.4 7.2h-3.6V3.6M3.6 12.8h3.6v3.6M16.4 12.8h-3.6v3.6"
            fill="none"
            stroke="currentColor"
            stroke-width="1.5"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </svg>
      </button>
    </div>
  </header>
</template>

<style scoped>
.bar {
  display: flex;
  align-items: center;
  gap: 10px;
  height: var(--titlebar-h);
  padding: 0 10px 0 14px;
  flex: 0 0 auto;
  min-width: 0;
  -webkit-app-region: drag;
  border-bottom: 1px solid var(--stroke-1);
  background: var(--bg-panel);
}

.bar--mac {
  padding-left: 82px;
}

.actions,
.ico {
  -webkit-app-region: no-drag;
}

.ctx {
  display: flex;
  align-items: baseline;
  gap: 7px;
  min-width: 0;
  flex: 0 1 auto;
}

.ctx__name {
  font-size: 12px;
  font-weight: 500;
  color: var(--text-1);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 240px;
}

.ctx__sep {
  color: var(--text-4);
  font-size: 11px;
}

.ctx__meta {
  font-size: 11.5px;
  color: var(--text-3);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.spacer {
  flex: 1 1 auto;
  height: 100%;
}

.actions {
  display: flex;
  align-items: center;
  gap: 1px;
  flex: 0 0 auto;
}

.ico {
  display: grid;
  place-items: center;
  width: 26px;
  height: 26px;
  border-radius: 6px;
  color: var(--text-3);
}

.ico:hover {
  background: var(--chip);
  color: var(--text-1);
}

@media (max-width: 620px) {
  .ctx__meta,
  .ctx__sep {
    display: none;
  }
  .ctx__name {
    max-width: 150px;
  }
}
</style>
