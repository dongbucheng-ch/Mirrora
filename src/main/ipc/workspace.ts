import { ipcMain } from 'electron'
import { call } from '../engine/client'
import { dbPath } from '../engine/paths'
import type { Scenario, Workspace } from '../../shared/engine'
import { toResult } from './result'

export function registerWorkspaceIpc(): void {
  ipcMain.handle('workspace:list', () =>
    toResult(async () => {
      const res = await call('workspace.list', { dbPath: dbPath() })
      return res.workspaces
    })
  )

  ipcMain.handle(
    'workspace:save',
    (_e, input: { id?: string; name: string; scenarioId?: string | null }) =>
      toResult(async () => {
        const res = await call('workspace.save', { dbPath: dbPath(), workspace: input })
        return res.workspace
      })
  )

  ipcMain.handle('workspace:delete', (_e, input: { workspaceId: string; force?: boolean }) =>
    toResult(async () => {
      await call('workspace.delete', {
        dbPath: dbPath(),
        workspaceId: input.workspaceId,
        force: input.force ?? false
      })
      return { deleted: true as const }
    })
  )

  ipcMain.handle('scenario:list', () =>
    toResult(async () => {
      const res = await call('scenario.list', { dbPath: dbPath() })
      return res.scenarios
    })
  )

  ipcMain.handle(
    'scenario:save',
    (_e, input: { id?: string; name: string; version: string; config: Record<string, unknown> }) =>
      toResult(async () => {
        const res = await call('scenario.save', { dbPath: dbPath(), scenario: input })
        return res.scenario
      })
  )

  ipcMain.handle('scenario:get', (_e, scenarioId: string) =>
    toResult(async () => {
      const res = await call('scenario.get', { dbPath: dbPath(), scenarioId })
      return res.scenario
    })
  )
}

export type WorkspaceIpcResult = { workspace: Workspace } | { scenarios: Scenario[] }
