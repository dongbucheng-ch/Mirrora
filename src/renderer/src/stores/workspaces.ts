import { reactive } from 'vue'
import type { Scenario, Workspace } from '../../../shared/engine'

export const workspaceState = reactive({
  items: [] as Workspace[],
  scenarios: [] as Scenario[],
  activeId: null as string | null,
  loading: false,
  error: null as string | null
})

export async function loadWorkspaces(): Promise<void> {
  workspaceState.loading = true
  const res = await window.api.workspaceList()
  workspaceState.loading = false
  if (!res.ok) {
    workspaceState.error = res.message
    return
  }
  workspaceState.items = res.data
  workspaceState.error = null
}

export async function loadScenarios(): Promise<void> {
  const res = await window.api.scenarioList()
  if (res.ok) workspaceState.scenarios = res.data
}

export async function createWorkspace(input: {
  name: string
  scenarioId?: string | null
}): Promise<Workspace | null> {
  const res = await window.api.workspaceSave(input)
  if (!res.ok) {
    workspaceState.error = res.message
    return null
  }
  await loadWorkspaces()
  return res.data
}

export async function renameWorkspace(id: string, name: string): Promise<boolean> {
  const res = await window.api.workspaceSave({ id, name })
  if (!res.ok) {
    workspaceState.error = res.message
    return false
  }
  await loadWorkspaces()
  return true
}

export async function removeWorkspace(id: string, force = false): Promise<boolean> {
  const res = await window.api.workspaceDelete({ workspaceId: id, force })
  if (!res.ok) {
    workspaceState.error = res.message
    return false
  }
  await loadWorkspaces()
  return true
}

export function selectWorkspace(id: string | null): void {
  workspaceState.activeId = id
}

export function activeWorkspace(): Workspace | null {
  return workspaceState.items.find((w) => w.id === workspaceState.activeId) ?? null
}
