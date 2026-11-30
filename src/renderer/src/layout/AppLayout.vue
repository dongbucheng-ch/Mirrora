<script setup lang="ts">
/**
 * 应用布局骨架 —— 三部分：顶部 / 左侧栏 / 主内容。
 *
 * ┌─────────────────────────────────────────┐
 * │ 顶部（标题栏，横跨全宽）                  │
 * ├──────┬──────────────────────────────────┤
 * │ 左侧 │                                  │
 * │ 栏   │          主内容区                 │
 * └──────┴──────────────────────────────────┘
 *
 * 这个组件只管「放在哪」，不知道路由也不知道业务。
 *
 * **三部分始终存在**，所有页面（含引导流程）都渲染在 main 区。
 * 不存在「独立页面整体替换布局」的模式 —— 那样会让内容顶到 y=0，
 * 被 macOS 红绿灯压住，且没有可拖动区。
 *
 * 插槽都有默认内容：
 *   #header  → AppTitleBar
 *   #sidebar → AppSidebar
 *   #main    → AppMain
 *   #overlay → 遮罩、Toast
 */
import { computed } from 'vue'
import AppTitleBar from './AppTitleBar.vue'
import AppSidebar from './AppSidebar.vue'
import AppMain from './AppMain.vue'
import { settings } from '../stores/settings'
import type { Phase } from '../types'

// 不用 const props = 接收：模板里直接写 filled / progress 即可，
// 保留一个未使用的变量会让 no-unused-vars 报错，也让人误以为下面要用 props.xxx
withDefaults(
  defineProps<{
    /** 填充屏幕：去掉外层留白与圆角 */
    filled?: boolean
    /** 标题栏进度，由 App.vue 持有、面试页上报 */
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
      <!-- 顶部：横跨全宽，窗口控制属于整个窗口 -->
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
          <!-- 默认内容：内容区自己管页面切换，进度向上冒泡到 App -->
          <AppMain @progress="emit('progress', $event)" />
        </slot>
      </div>

      <!-- 覆盖层：遮罩、Toast 等 -->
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

/* 填充态：去掉留白与圆角，内容贴到屏幕边缘。
   浮层感只在窗口模式有意义，铺满屏幕时留边是浪费。 */
.app--filled {
  padding: 0;
}

.app--filled .shell {
  border-radius: 0;
  border-color: transparent;
  box-shadow: none;
}

/* 竖向：标题栏在上，工作区在下。
   这是 VS Code 的结构 —— 窗口控制属于整个窗口、横跨全宽，
   所以红绿灯永远不会落到活动栏上。 */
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

/* 工作区：左活动栏 + 右内容 */
.workspace {
  flex: 1 1 auto;
  display: flex;
  flex-direction: row;
  min-height: 0;
  min-width: 0;
}
</style>
