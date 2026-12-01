<script setup lang="ts">
import { computed } from 'vue'
import ActivityBar from '../components/ActivityBar.vue'
import { settings } from '../stores/settings'
import { view, navigate, activeSessionId } from '../router'
import { useTheme } from '../composables/useTheme'

const { toggleTheme } = useTheme()

const active = computed<'workspaces' | 'interview' | 'records' | 'settings'>(() => {
  if (view.value === 'workspace') return 'workspaces'
  if (view.value === 'report') return 'records'
  return view.value
})

const hasSession = computed(() => view.value === 'interview')

function onNavigate(key: 'workspaces' | 'interview' | 'records' | 'settings'): void {
  if (view.value === 'interview' && key !== 'interview') {
    const ok = window.confirm(
      '这场面试还没结束。\n\n离开会把本轮标记为「已关闭」，历史记录会保留。确定离开？'
    )
    if (!ok) return
    void closeRunningSession()
  }
  navigate(key)
}

async function closeRunningSession(): Promise<void> {
  const id = activeSessionId.value
  if (!id) return
  await window.api.sessionClose({ sessionId: id })
  activeSessionId.value = null
}
</script>

<template>
  <ActivityBar
    :active="active"
    :theme="settings.general.theme"
    :has-session="hasSession"
    @navigate="onNavigate"
    @toggle-theme="toggleTheme"
  />
</template>
