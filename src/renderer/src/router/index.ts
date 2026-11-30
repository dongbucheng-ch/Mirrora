import { ref, watch } from 'vue'
import { sessions, activeSession, selectSession } from '../stores/sessions'
import type { InterviewSession } from '../types'

/**
 * 视图路由。
 *
 * 没有用 vue-router：五个视图、无嵌套、无参数、无历史栈需求。
 * 一个 ref 就够了，引 router 只会多 30KB 和一层心智负担。
 *
 * **所有视图都渲染在布局的 main 区**，顶部标题栏和左侧活动栏始终存在。
 * 这样窗口控制按钮、拖动区、导航在任何页面都可用，不会出现
 * 「某个页面顶到 y=0 被红绿灯压住」的情况。
 */
export type View = 'sessions' | 'interview' | 'rag' | 'settings' | 'setup'

/** 活动栏可导航的视图（setup 是流程页，不在活动栏里出现） */
export type NavView = Exclude<View, 'setup'>

const VIEW_TITLE: Record<View, string> = {
  sessions: '会话',
  interview: '面试',
  rag: 'RAG',
  settings: '配置',
  setup: '初始化'
}

/**
 * 默认落点：
 *   没有会话 → 引导（没有会话本身就是需要引导的信号）
 *   有会话   → 会话列表（不要直接进面试：用户可能只想改资料）
 */
const params = new URLSearchParams(location.search)

/**
 * 默认落点。
 *
 * 注意：启动时 sessions（= profiles）还没从引擎加载完，
 * 这里不能依赖 sessions.length 判断"有没有档案"——
 * 那样会先跳到 setup，等数据回来又停在 setup（用户被卡在引导页）。
 *
 * 所以默认直接进 sessions 页；SessionsPage 自己会在空列表时显示
 * 「新建第一个档案」的引导，不需要单独一个 setup 视图兜底。
 * setup 视图仍然保留（用户点「新建面试」时进入）。
 */
const initial = (params.get('view') as View) || 'sessions'

export const view = ref<View>(initial)

/* ---------------- 导航动作 ---------------- */

export function go(next: View): void {
  view.value = next
}

/** 活动栏导航：面试页在没有会话时不允许进入 */
export function navigate(key: NavView): void {
  if (key === 'interview' && !activeSession.value) {
    view.value = 'sessions'
    return
  }
  view.value = key
}

export function openSessions(): void {
  view.value = 'sessions'
}

export function openSettings(): void {
  view.value = 'settings'
}

export function openRag(): void {
  view.value = 'rag'
}

export function startNew(): void {
  view.value = 'setup'
}

/** 从会话列表进入面试 */
export function enterSession(id: string): void {
  const s = sessions.value.find((x) => x.id === id)
  if (!s) return
  selectSession(s.id)
  view.value = 'interview'
}

/** 引导流程完成 */
export function onWizardDone(s: InterviewSession): void {
  selectSession(s.id)
  view.value = 'interview'
}

/** 退出引导：有会话就回列表，没有也回列表（列表页自己显示空态） */
export function cancelWizard(): void {
  view.value = sessions.value.length ? 'sessions' : 'setup'
}

/* ---------------- 文档标题 ---------------- */
watch(
  view,
  (v) => {
    document.title = 'mirrora · ' + VIEW_TITLE[v]
  },
  { immediate: true }
)
