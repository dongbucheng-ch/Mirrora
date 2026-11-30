<script setup lang="ts">
/**
 * 布局层：主内容区。
 *
 * 唯一负责「当前视图 → 哪个页面组件」的映射。
 * App.vue 不再出现任何 v-if 分支。
 */
import { computed, ref, watch } from 'vue'
import SessionsPage from '../pages/SessionsPage.vue'
import InterviewPage from '../pages/InterviewPage.vue'
import RagPage from '../pages/RagPage.vue'
import SettingsPage from '../pages/SettingsPage.vue'
import SetupWizard from '../pages/SetupWizard.vue'
import ErrorBoundary from './ErrorBoundary.vue'
import {
  view,
  enterSession,
  startNew,
  openRag,
  openSettings,
  openSessions,
  onWizardDone,
  cancelWizard
} from '../router'
import { activeSession } from '../stores/sessions'
import type { Phase } from '../types'

const emit = defineEmits<{
  (e: 'progress', p: { phase: Phase; idx: number; total: number; elapsed: string }): void
}>()

/** 视图 → 组件。缺省回落到 SessionsPage，不出现空白页 */
/**
 * 视图 → 页面组件。
 * 全部页面都渲染在 main 区，包括引导流程 —— 顶部标题栏与左侧活动栏始终可见，
 * 窗口控制、拖动区、导航在任何页面都可用。
 */
const PAGES = {
  sessions: SessionsPage,
  interview: InterviewPage,
  rag: RagPage,
  settings: SettingsPage,
  setup: SetupWizard
} as const

const current = computed(() => PAGES[view.value as keyof typeof PAGES] ?? SessionsPage)

/** 面试页需要 session prop；其他页面不需要，用 v-bind 按需传 */
const pageProps = computed(() => {
  if (view.value === 'interview' && activeSession.value) {
    return { session: activeSession.value }
  }
  return {}
})

const pageKey = computed(() =>
  view.value === 'interview' ? `interview-${activeSession.value?.id ?? 'none'}` : view.value
)

/**
 * 错误边界实例。
 *
 * 切换视图时必须 clear()，否则上一个页面的错误状态会残留 ——
 * 用户点了"回到会话列表"，新页面仍然显示着旧页面的报错，更迷惑。
 */
const boundary = ref<InstanceType<typeof ErrorBoundary> | null>(null)

watch(view, () => {
  boundary.value?.clear()
})

/**
 * 边界里点"回到会话列表"时调用。
 *
 * 为什么不是简单地把 view 设成 sessions：
 *   如果坏掉的就是 sessions 页，会立刻再崩一次。
 *   所以先 clear 边界状态，再交给路由 —— 让用户的动作是"重试另一个页面"
 *   而不是"在错误状态里打转"。
 */
function onBoundaryReset(): void {
  boundary.value?.clear()
  openSessions()
}
</script>

<template>
  <main class="main">
    <!--
      错误边界必须包住 <component> 而不是包住每个页面 ——
      一处覆盖所有视图切换，且标题栏/活动栏在外层，页面崩了也能导航。
    -->
    <ErrorBoundary ref="boundary" @reset="onBoundaryReset">
      <component
        :is="current"
        v-if="!(view === 'interview' && !activeSession)"
        :key="`${pageKey}-${boundary?.retryToken ?? 0}`"
        v-bind="pageProps"
        @start="enterSession"
        @new="startNew"
        @open-rag="openRag"
        @open-settings="openSettings"
        @back="openSessions"
        @close="openSessions"
        @progress="emit('progress', $event)"
        @done="onWizardDone"
        @cancel="cancelWizard"
      />

      <!-- 兜底：选了面试却没有会话 -->
      <div v-else class="fallback">
        <p>还没有选中的会话</p>
        <button class="btn btn--primary" @click="startNew">新建面试</button>
      </div>
    </ErrorBoundary>
  </main>
</template>

<style scoped>
.main {
  flex: 1 1 auto;
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
}

.fallback {
  flex: 1 1 auto;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 14px;
  color: var(--text-2);
  font-size: 13px;
}
</style>
