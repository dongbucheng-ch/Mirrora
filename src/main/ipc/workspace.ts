import { ipcMain } from 'electron'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { call } from '../engine/client'
import { dbPath } from '../engine/paths'
import type { Scenario, Workspace } from '../../shared/engine'
import { toResult } from './result'
import {
  hasTemplateContent,
  renderResumeMarkdown,
  type ResumeTemplate
} from '../workspace/resume-template'

async function ingestTemplate(
  workspaceId: string,
  markdown: string,
  sourcePath: string
): Promise<{ documentId: string; chunkCount: number }> {
  const dir = await mkdtemp(join(tmpdir(), 'mirrora-resume-'))
  const file = join(dir, 'resume.md')
  try {
    await writeFile(file, markdown, 'utf8')
    const res = await call('doc.ingest', {
      dbPath: dbPath(),
      workspaceId,
      kind: 'resume',
      path: file,
      sourcePath
    })
    return { documentId: res.documentId, chunkCount: res.chunkCount }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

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

  ipcMain.handle(
    'workspace:createFromTemplate',
    (_e, input: { workspaceId?: string; name: string; template: ResumeTemplate }) =>
      toResult(async () => {
        let workspace: Workspace
        if (input.workspaceId) {
          const saved = await call('workspace.save', {
            dbPath: dbPath(),
            workspace: { id: input.workspaceId, name: input.name }
          })
          workspace = saved.workspace
        } else {
          const created = await call('workspace.save', {
            dbPath: dbPath(),
            workspace: { name: input.name }
          })
          workspace = created.workspace
        }

        if (!hasTemplateContent(input.template)) {
          return { workspace, document: { ok: true as const, skipped: true as const } }
        }

        try {
          const doc = await ingestTemplate(
            workspace.id,
            renderResumeMarkdown(input.template),
            `resume-template-${workspace.id}.md`
          )
          return {
            workspace,
            document: { ok: true as const, skipped: false as const, ...doc }
          }
        } catch (err) {
          return {
            workspace,
            document: { ok: false as const, message: (err as Error).message }
          }
        }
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

  ipcMain.handle('scenario:usage', (_e, scenarioId: string) =>
    toResult(async () => {
      const res = await call('scenario.usage', { dbPath: dbPath(), scenarioId })
      return res.workspaces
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
