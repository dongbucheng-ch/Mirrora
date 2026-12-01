<script setup lang="ts">
import { computed } from 'vue'
import ActivityBar from '../components/ActivityBar.vue'
import { settings } from '../stores/settings'
import { activeSession } from '../stores/sessions'
import { view, navigate } from '../router'
import { useTheme } from '../composables/useTheme'

const { toggleTheme } = useTheme()

const active = computed(() => {
  if (view.value === 'setup') return 'sessions'
  if (view.value === 'report') return 'sessions'
  return view.value
})
const hasSession = computed(() => !!activeSession.value)
</script>

<template>
  <ActivityBar
    :active="active"
    :theme="settings.general.theme"
    :has-session="hasSession"
    @navigate="navigate"
    @toggle-theme="toggleTheme"
  />
</template>
