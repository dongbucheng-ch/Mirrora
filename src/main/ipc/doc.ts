import { ipcMain, webContents } from 'electron'
import * as doc from '../engine/doc'
import * as profile from '../engine/profile'
import { call as engineCall } from '../engine/client'
import { dbPath } from '../engine/paths'
import { search } from '../retrieval'
import { validate } from '../scoring/evidence'
import type { Result } from '../../shared/ipc'
import type { DocKind } from '../../shared/engine'
import { toResult } from './result'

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
    (_e, input: { profileId: string; kind: DocKind; path: string }) =>
      toResult(() =>
        engineCall('doc.ingestFolder', {
          dbPath: dbPath(),
          profileId: input.profileId,
          kind: input.kind,
          path: input.path
        })
      )
  )

  ipcMain.handle('doc:list', (_e, profileId: string) => toResult(() => doc.list(profileId)))

  ipcMain.handle(
    'doc:ingest',
    async (_e, input: { profileId: string; kind: DocKind; paths: string[] }) => {
      const results: Result<{
        documentId: string
        chunkCount: number
        qaCount: number
        charCount: number
      }>[] = []
      for (const p of input.paths) {
        const r = await toResult(async () => {
          return doc.ingest({
            profileId: input.profileId,
            kind: input.kind,
            path: p,
            onProgress: (prog) => {
              broadcast('doc:progress', {
                path: p,
                status: prog.status,
                progress: prog.percent
              })
            }
          })
        })
        results.push(r)
      }

      const jobIds = results.map((r) => (r.ok ? r.data.documentId : null)).filter(Boolean)
      const firstError = results.find((r) => !r.ok)
      if (firstError && !firstError.ok) {
        return firstError
      }
      void engineCall('text.invalidateLexicon', {}).catch(() => {})

      return { ok: true as const, data: { jobIds } }
    }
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
    (_e, input: { profileId: string; query: string; kinds?: DocKind[]; topK?: number }) =>
      toResult(() => search(input))
  )

  ipcMain.handle('scoring:validateEvidence', (_e, input: Parameters<typeof validate>[0]) =>
    toResult(() => validate(input))
  )
}
