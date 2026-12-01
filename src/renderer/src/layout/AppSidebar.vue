<script setup lang="ts">
import { computed } from 'vue'
import ActivityBar from '../components/ActivityBar.vue'
import { settings } from '../stores/settings'
import { view, navigate } from '../router'
import { useTheme } from '../composables/useTheme'

const { toggleTheme } = useTheme()

const active = computed<'workspaces' | 'interview' | 'records' | 'settings'>(() => {
  if (view.value === 'workspace' || view.value === 'documents') return 'workspaces'
  if (view.value === 'report') return 'records'
  return view.value
})

const hasSession = computed(() => view.value === 'interview')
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
