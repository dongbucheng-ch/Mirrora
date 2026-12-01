import { ref, watch } from 'vue'
import { sessions, activeSession, selectSession } from '../stores/sessions'
import type { InterviewSession } from '../types'

export type View =
  'workspaces' | 'sessions' | 'records' | 'interview' | 'report' | 'rag' | 'settings' | 'setup'

export type NavView = Exclude<View, 'setup'>

const VIEW_TITLE: Record<View, string> = {
  workspaces: '工作区',
  sessions: '会话',
  interview: '面试',
  report: '报告',
  records: '记录',
  rag: 'RAG',
  settings: '配置',
  setup: '初始化'
}

const params = new URLSearchParams(location.search)

const initial = (params.get('view') as View) || 'workspaces'

export const view = ref<View>(initial)

export function go(next: View): void {
  view.value = next
}

export function navigate(key: NavView): void {
  if (key === 'interview' && !activeSession.value) {
    view.value = 'sessions'
    return
  }
  view.value = key
}

export const reportSessionId = ref<string | null>(null)

export const recordsWorkspaceId = ref<string | null>(null)

export function openRecords(workspaceId?: string | null): void {
  recordsWorkspaceId.value = workspaceId ?? null
  view.value = 'records'
}

export function openReport(sessionId: string): void {
  reportSessionId.value = sessionId
  view.value = 'report'
}

export function closeReport(): void {
  reportSessionId.value = null
  view.value = 'sessions'
}

export function openWorkspaces(): void {
  view.value = 'workspaces'
}

export function openSessions(): void {
  view.value = 'sessions'
}

export function openSettings(): void {
  view.value = 'settings'
}

let ragReturn: View | null = null

export function openRag(): void {
  if (view.value !== 'rag') ragReturn = view.value
  view.value = 'rag'
}

export function closeRag(): void {
  view.value = ragReturn ?? 'workspaces'
  ragReturn = null
}

export function startNew(): void {
  view.value = 'setup'
}

export function enterSession(id: string): void {
  const s = sessions.value.find((x) => x.id === id)
  if (!s) return
  selectSession(s.id)
  view.value = 'interview'
}

export function onWizardDone(s: InterviewSession): void {
  selectSession(s.id)
  view.value = 'interview'
}

export function cancelWizard(): void {
  view.value = sessions.value.length ? 'sessions' : 'setup'
}

watch(
  view,
  (v) => {
    document.title = 'mirrora · ' + VIEW_TITLE[v]
  },
  { immediate: true }
)
