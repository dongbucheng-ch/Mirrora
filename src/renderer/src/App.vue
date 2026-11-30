<script setup lang="ts">
import { ref, computed } from 'vue'
import AppLayout from './layout/AppLayout.vue'
import StealthOverlay from './layout/StealthOverlay.vue'
import { useTheme } from './composables/useTheme'
import { useFillScreen } from './composables/useFillScreen'
import { useShortcuts } from './composables/useShortcuts'
import { settings } from './stores/settings'
import type { Phase } from './types'

useTheme()
const { filled, toggle: toggleFill } = useFillScreen()

useShortcuts({ toggleFill })

const progress = ref<{ phase: Phase; idx: number; total: number; elapsed: string }>({
  phase: 'intro',
  idx: 1,
  total: 8,
  elapsed: '00:00'
})

const stealth = computed(() => settings.general.stealthMode)
</script>

<template>
  <AppLayout
    :filled="filled"
    :progress="progress"
    @toggle-fullscreen="toggleFill"
    @progress="progress = $event"
  >
    <template v-if="stealth" #overlay>
      <StealthOverlay />
    </template>
  </AppLayout>
</template>
