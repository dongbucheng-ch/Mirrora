import { reactive } from 'vue'
import type { Scenario, Workspace } from '../../../shared/engine'
import type { ResumeTemplateInput } from '../../../preload'
import { empty, failed, loading, ready, type AsyncState } from '../lib/asyncState'

export const workspaceState = reactive({
  items: [] as Workspace[],
  scenarios: [] as Scenario[],
  activeId: null as string | null,
  loading: false,
  error: null as string | null,
  read: { phase: 'idle', message: null, retryable: false } as AsyncState,
  write: { phase: 'idle', message: null, retryable: false } as AsyncState,
  resumeWarning: null as string | null
})

export async function loadWorkspaces(): Promise<void> {
  workspaceState.loading = true
  workspaceState.read = loading()
  const res = await window.api.workspaceList()
  workspaceState.loading = false

  if (!res.ok) {
    workspaceState.error = res.message
    workspaceState.read = failed(res.message)
    return
  }

  workspaceState.items = res.data
  workspaceState.error = null
  workspaceState.read = res.data.length === 0 ? empty('还没有面试空间，先建一个。') : ready()
}

export async function loadScenarios(): Promise<void> {
  const res = await window.api.scenarioList()
  if (res.ok) workspaceState.scenarios = res.data
}

export async function createScenario(input: {
  name: string
  version?: string
  config?: Record<string, unknown>
}): Promise<Scenario | null> {
  const res = await window.api.scenarioSave({
    name: input.name,
    version: input.version ?? '1.0.0',
    config: input.config ?? {
      interview_config: { duration_minutes: 15, question_count: 8, follow_up_depth: 2 },
      objectives: [],
      dimensions: []
    }
  })
  if (!res.ok) {
    workspaceState.error = res.message
    workspaceState.write = failed(res.message)
    return null
  }
  workspaceState.write = { phase: 'ready', message: '场景已创建', retryable: false }
  await loadScenarios()
  return res.data
}

export async function createWorkspaceFromTemplate(input: {
  name: string
  template: ResumeTemplateInput
}): Promise<Workspace | null> {
  const res = await window.api.workspaceCreateFromTemplate(input)
  if (!res.ok) {
    workspaceState.error = res.message
    workspaceState.write = failed(res.message)
    return null
  }

  workspaceState.resumeWarning = null
  const outcome = res.data.document
  if (!outcome.ok) {
    workspaceState.resumeWarning = `空间已创建，但简历资料生成失败：${outcome.message}`
  }

  workspaceState.write = { phase: 'ready', message: '空间已创建', retryable: false }
  await loadWorkspaces()
  workspaceState.activeId = res.data.workspace.id
  return res.data.workspace
}

export async function renameWorkspace(id: string, name: string): Promise<boolean> {
  const res = await window.api.workspaceSave({ id, name })
  if (!res.ok) {
    workspaceState.error = res.message
    workspaceState.write = failed(res.message)
    return false
  }
  workspaceState.write = { phase: 'ready', message: '空间已更新', retryable: false }
  await loadWorkspaces()
  return true
}

export async function bindScenario(id: string, scenarioId: string | null): Promise<boolean> {
  const res = await window.api.workspaceSave({ id, name: currentName(id), scenarioId })
  if (!res.ok) {
    workspaceState.error = res.message
    workspaceState.write = failed(res.message)
    return false
  }
  workspaceState.write = {
    phase: 'ready',
    message: scenarioId ? '已切换场景' : '已解绑场景',
    retryable: false
  }
  await loadWorkspaces()
  return true
}

function currentName(id: string): string {
  return workspaceState.items.find((w) => w.id === id)?.name ?? ''
}

export async function removeWorkspace(id: string, force = false): Promise<boolean> {
  const res = await window.api.workspaceDelete({ workspaceId: id, force })
  if (!res.ok) {
    workspaceState.error = res.message
    workspaceState.write = failed(res.message, res.code !== 'CONFLICT')
    return false
  }
  workspaceState.write = { phase: 'ready', message: '空间已删除', retryable: false }
  await loadWorkspaces()
  return true
}

export function selectWorkspace(id: string | null): void {
  workspaceState.activeId = id
}

export function workspaceById(id: string | null): Workspace | null {
  if (!id) return null
  return workspaceState.items.find((w) => w.id === id) ?? null
}

export function scenarioById(id: string | null): Scenario | null {
  if (!id) return null
  return workspaceState.scenarios.find((s) => s.id === id) ?? null
}
