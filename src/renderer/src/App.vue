<script setup lang="ts">
/**
 * 应用根组件 —— 只剩装配，不含任何业务逻辑。
 *
 * 职责边界：
 *   布局结构    → layout/AppLayout.vue       （顶部 / 左侧栏 / 主内容）
 *   路由        → router/index.ts            （五个视图 + 导航动作）
 *   主题        → composables/useTheme.ts
 *   填充屏幕    → composables/useFillScreen.ts
 *   快捷键      → composables/useShortcuts.ts
 *   页面内容    → pages/*
 *
 * 所有页面（含引导流程）都渲染在 main 区，三部分布局始终存在。
 * 这个文件只做两件事：持有共享状态、把 composable 接到布局上。
 */
import { ref, computed } from 'vue'
import AppLayout from './layout/AppLayout.vue'
import StealthOverlay from './layout/StealthOverlay.vue'
import { useTheme } from './composables/useTheme'
import { useFillScreen } from './composables/useFillScreen'
import { useShortcuts } from './composables/useShortcuts'
import { settings } from './stores/settings'
import type { Phase } from './types'

/* 主题与填充 */
useTheme()
const { filled, toggle: toggleFill } = useFillScreen()

/* 快捷键（需要 toggleFill，所以放在 useFillScreen 之后） */
useShortcuts({ toggleFill })

/* 标题栏进度：由面试页上报，App 只做中转 */
const progress = ref<{ phase: Phase; idx: number; total: number; elapsed: string }>({
  phase: 'intro',
  idx: 1,
  total: 8,
  elapsed: '00:00'
})

/* 隐身遮罩 */
const stealth = computed(() => settings.general.stealthMode)
</script>

<template>
  <AppLayout :filled="filled" :progress="progress" @toggle-fullscreen="toggleFill" @progress="progress = $event">
    <!-- 遮罩层 -->
    <template v-if="stealth" #overlay>
      <StealthOverlay />
    </template>
  </AppLayout>
</template>
