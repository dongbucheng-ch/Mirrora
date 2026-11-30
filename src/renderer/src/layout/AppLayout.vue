<script setup lang="ts">
import { computed } from 'vue'
import AppTitleBar from './AppTitleBar.vue'
import AppSidebar from './AppSidebar.vue'
import AppMain from './AppMain.vue'
import { settings } from '../stores/settings'
import type { Phase } from '../types'

withDefaults(
  defineProps<{
    filled?: boolean
    progress?: { phase: Phase; idx: number; total: number; elapsed: string }
  }>(),
  {
    filled: false,
    progress: () => ({ phase: 'intro' as Phase, idx: 1, total: 8, elapsed: '00:00' })
  }
)

const emit = defineEmits<{
  (e: 'toggle-fullscreen'): void
  (e: 'progress', p: { phase: Phase; idx: number; total: number; elapsed: string }): void
}>()

const shellStyle = computed(() => ({ opacity: String(settings.general.opacity) }))
</script>

<template>
  <div class="app" :class="{ 'app--filled': filled }">
    <div class="shell" :style="shellStyle">
      <slot name="header">
        <AppTitleBar
          :progress="progress"
          :filled="filled"
          @toggle-fullscreen="emit('toggle-fullscreen')"
        />
      </slot>

      <div class="workspace">
        <slot name="sidebar">
          <AppSidebar />
        </slot>

        <slot name="main">
          <AppMain @progress="emit('progress', $event)" />
        </slot>
      </div>

      <slot name="overlay" />
    </div>
  </div>
</template>

<style scoped>
.app {
  height: 100%;
  background: var(--bg-outer);
  display: flex;
  transition: padding 0.22s var(--ease);
}

.app--filled {
  padding: 0;
}

.app--filled .shell {
  border-radius: 0;
  border-color: transparent;
  box-shadow: none;
}

.shell {
  position: relative;
  flex: 1 1 auto;
  display: flex;
  flex-direction: column;
  min-height: 0;
  min-width: 0;
  border-radius: var(--r-panel);
  background: var(--bg-panel);
  border: 1px solid var(--stroke-1);
  box-shadow: var(--shadow-panel);
  overflow: hidden;
  transition:
    opacity 0.24s var(--ease),
    background-color 0.24s var(--ease);
}

.workspace {
  flex: 1 1 auto;
  display: flex;
  flex-direction: row;
  min-height: 0;
  min-width: 0;
}
</style>
