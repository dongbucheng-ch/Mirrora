<script setup lang="ts">
import { computed } from 'vue'
import TitleBar from '../components/TitleBar.vue'
import { settings } from '../stores/settings'
import { activeSession } from '../stores/sessions'
import { view } from '../router'
import { PHASE_META } from '../types'
import type { Phase } from '../types'

const props = defineProps<{
  progress: { phase: Phase; idx: number; total: number; elapsed: string }
  filled: boolean
}>()

const emit = defineEmits<{ (e: 'toggle-fullscreen'): void }>()

const showContext = computed(() => view.value === 'interview' && !!activeSession.value)

const sessionName = computed(() => activeSession.value?.name ?? '')
const phaseLabel = computed(() => PHASE_META[props.progress.phase]?.label ?? '')
</script>

<template>
  <TitleBar
    :session-name="sessionName"
    :phase-label="phaseLabel"
    :idx="progress.idx"
    :total="progress.total"
    :elapsed="progress.elapsed"
    :theme="settings.general.theme"
    :fullscreen="filled"
    :hide-context="!showContext"
    @toggle-fullscreen="emit('toggle-fullscreen')"
  />
</template>
