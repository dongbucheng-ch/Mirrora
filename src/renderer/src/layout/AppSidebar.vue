<script setup lang="ts">
/**
 * 布局层：左侧活动栏。
 *
 * 把 router 的当前视图与 store 的会话状态转成 ActivityBar 需要的 props，
 * 并把点击事件转成路由动作。
 */
import { computed } from 'vue'
import ActivityBar from '../components/ActivityBar.vue'
import { settings } from '../stores/settings'
import { activeSession } from '../stores/sessions'
import { view, navigate } from '../router'
import { useTheme } from '../composables/useTheme'

const { toggleTheme } = useTheme()

/** setup 视图没有活动栏，这里兜底成 sessions 以免类型报错 */
const active = computed(() => (view.value === 'setup' ? 'sessions' : view.value))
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
