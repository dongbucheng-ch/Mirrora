import { ipcMain, webContents } from 'electron'
import * as doc from '../engine/doc'
import * as profile from '../engine/profile'
import { call as engineCall } from '../engine/client'
import { dbPath } from '../engine/paths'
import { search } from '../retrieval'
import { validate } from '../scoring/evidence'
import type { DocKind } from '../../shared/engine'
import type { DocIngestItem } from '../../shared/engine'
import { toResult } from './result'

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

function broadcast(channel: string, payload: unknown): void {
  for (const wc of webContents.getAllWebContents()) {
    if (!wc.isDestroyed()) wc.send(channel, payload)
  }
}

export function registerDocIpc(): void {
  ipcMain.handle('profile:list', () => toResult(async () => await profile.list()))

  ipcMain.handle('profile:create', (_e, input: { name: string; targetRole?: string }) =>
    toResult(async () => await profile.save(input))
  )

  ipcMain.handle(
    'profile:update',
    (_e, input: { id: string; name?: string; targetRole?: string }) =>
      toResult(async () => profile.save({ ...input, name: input.name ?? '' }))
  )

  ipcMain.handle('profile:delete', (_e, profileId: string) =>
    toResult(async () => {
      const res = await engineCall('profile.delete', { dbPath: dbPath(), profileId })
      return res as { deleted: true }
    })
  )

  ipcMain.handle(
    'doc:ingestFolder',
    (_e, input: { workspaceId: string; kind: DocKind; path: string }) =>
      toResult(() =>
        engineCall('doc.ingestFolder', {
          dbPath: dbPath(),
          workspaceId: input.workspaceId,
          kind: input.kind,
          path: input.path
        })
      )
  )

  ipcMain.handle('doc:list', (_e, workspaceId: string) => toResult(() => doc.list(workspaceId)))

  ipcMain.handle(
    'doc:ingest',
    (_e, input: { workspaceId: string; kind: DocKind; paths: string[] }) =>
      toResult(async () => {
        const items: DocIngestItem[] = []
        for (const path of input.paths) {
          try {
            const res = await doc.ingest({
              workspaceId: input.workspaceId,
              kind: input.kind,
              path,
              onProgress: (prog) => {
                broadcast('doc:progress', { path, status: prog.status, progress: prog.percent })
              }
            })
            items.push({
              path,
              ok: true,
              documentId: res.documentId,
              chunkCount: res.chunkCount,
              qaCount: res.qaCount,
              charCount: res.charCount,
              questionCount: res.questionCount,
              emptyAnswerCount: res.emptyAnswerCount,
              duplicateCount: res.duplicateCount,
              warnings: res.warnings
            })
          } catch (err) {
            items.push({ path, ok: false, message: errorMessage(err) })
          }
        }

        if (items.some((i) => i.ok)) {
          void engineCall('text.invalidateLexicon', {}).catch(() => {})
        }
        return { items }
      })
  )

  ipcMain.handle('doc:delete', (_e, documentId: string) =>
    toResult(async () => {
      await doc.remove(documentId)
      return { deleted: true as const }
    })
  )

  ipcMain.handle('doc:preview', (_e, documentId: string) =>
    toResult(async () => {
      const chunks = await doc.preview(documentId)
      return { chars: chunks.map((c) => c.text), chunkCount: chunks.length }
    })
  )

  ipcMain.handle(
    'retrieval:search',
    (_e, input: { workspaceId: string; query: string; kinds?: DocKind[]; topK?: number }) =>
      toResult(() => search(input))
  )

  ipcMain.handle('scoring:validateEvidence', (_e, input: Parameters<typeof validate>[0]) =>
    toResult(() => validate(input))
  )
}
