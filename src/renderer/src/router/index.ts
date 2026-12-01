import { ref, watch } from 'vue'

export type View =
  'workspaces' | 'workspace' | 'documents' | 'interview' | 'records' | 'report' | 'settings'
export type NavView = 'workspaces' | 'interview' | 'records' | 'settings'
export type NavKey = NavView

const VIEW_TITLE: Record<View, string> = {
  workspaces: '面试空间',
  workspace: '空间详情',
  documents: '资料',
  interview: '面试',
  records: '记录',
  report: '报告',
  settings: '配置'
}

const params = new URLSearchParams(location.search)

export const view = ref<View>((params.get('view') as View) || 'workspaces')

export const openWorkspaceId = ref<string | null>(null)

export const reportSessionId = ref<string | null>(null)

export const recordsWorkspaceId = ref<string | null>(null)

export const activeSessionId = ref<string | null>(null)

export const activeSessionTitle = ref<string>('')

export function navigate(key: NavView): void {
  if (key === 'interview' && !activeSessionId.value) {
    openWorkspaces()
    return
  }
  if (key === 'workspaces') openWorkspaceId.value = null
  view.value = key
}

export function openWorkspaces(): void {
  openWorkspaceId.value = null
  view.value = 'workspaces'
}

export function openWorkspace(id: string): void {
  openWorkspaceId.value = id
  view.value = 'workspace'
}

export function openDocuments(workspaceId: string): void {
  openWorkspaceId.value = workspaceId
  view.value = 'documents'
}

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
  view.value = openWorkspaceId.value ? 'workspace' : 'records'
}

export function openInterview(sessionId: string, title: string): void {
  activeSessionId.value = sessionId
  activeSessionTitle.value = title
  view.value = 'interview'
}

export function endInterview(): void {
  activeSessionId.value = null
  activeSessionTitle.value = ''
  view.value = openWorkspaceId.value ? 'workspace' : 'workspaces'
}

export function openSettings(): void {
  view.value = 'settings'
}

export function startNew(): void {
  openWorkspaces()
}

watch(
  view,
  (v) => {
    document.title = 'mirrora · ' + VIEW_TITLE[v]
  },
  { immediate: true }
)
