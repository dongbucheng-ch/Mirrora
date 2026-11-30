/**
 * doc / retrieval / scoring 相关的 IPC 通道。
 *
 * 命名规则（AGENT.md）：IPC 用「域:动作」，引擎方法用「域.动作」。
 * 所以这里是 doc:ingest，而它内部调 call('doc.ingest')。
 */
import { ipcMain, webContents } from 'electron'
import * as doc from '../engine/doc'
import * as profile from '../engine/profile'
import { call as engineCall } from '../engine/client'
import { dbPath } from '../engine/paths'
import { search } from '../retrieval'
import { validate } from '../scoring/evidence'
import type { Result } from '../../shared/ipc'
import type { DocKind } from '../../shared/engine'

/** 把异常转成渲染层能处理的结构，不 throw 出去（AGENT.md 契约铁律） */
function toResult<T>(fn: () => Promise<T>): Promise<Result<T>> {
  return fn().then(
    (data): Result<T> => ({ ok: true, data }),
    (err): Result<T> => {
      const e = err as { code?: string; message?: string }
      return {
        ok: false,
        code: e.code ?? 'INTERNAL',
        message: e.message ?? String(err)
      }
    }
  )
}

/** 把进度事件推给所有渲染窗口 */
function broadcast(channel: string, payload: unknown): void {
  for (const wc of webContents.getAllWebContents()) {
    if (!wc.isDestroyed()) wc.send(channel, payload)
  }
}

export function registerDocIpc(): void {
  // ---- profile ----
  //
  // IPC 契约（docs/03 §2）要求返回裸数组/裸对象，
  // 而引擎方法统一包了一层 {profiles: [...]} / {profile: {...}}。
  // 这一层负责剥壳 —— 不做的话渲染层拿到的是 res.data.profiles 而不是 res.data，
  // 表现就是"接口成功但界面永远空"。
  ipcMain.handle('profile:list', () => toResult(async () => await profile.list()))

  ipcMain.handle('profile:create', (_e, input: { name: string; targetRole?: string }) =>
    toResult(async () => await profile.save(input))
  )

  ipcMain.handle(
    'profile:update',
    (_e, input: { id: string; name?: string; targetRole?: string }) =>
      toResult(async () => profile.save({ ...input, name: input.name ?? '' }))
  )

  // ---- doc ----
  // doc.list 返回裸数组 —— 契约（docs/03 §2）要求 DocumentMeta[]，
  // 引擎那层（src/main/engine/doc.ts）已经剥过 {documents:[...]} 的壳
  ipcMain.handle('profile:delete', (_e, profileId: string) =>
    toResult(async () => {
      const res = await engineCall('profile.delete', { dbPath: dbPath(), profileId })
      return res as { deleted: true }
    })
  )

  ipcMain.handle('doc:list', (_e, profileId: string) => toResult(() => doc.list(profileId)))

  ipcMain.handle(
    'doc:ingest',
    async (_e, input: { profileId: string; kind: DocKind; paths: string[] }) => {
      // 契约里 req.paths 是数组，引擎方法一次只吃一个 path。
      // 串行处理：并发入库会让同一个 profile 的 chunks 交错写库，
      // 且进度事件无法区分属于哪个文件。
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

      // 契约返回 { jobIds }，这里用 documentId 充当 jobId（同步执行，无独立任务队列）
      const jobIds = results.map((r) => (r.ok ? r.data.documentId : null)).filter(Boolean)
      const firstError = results.find((r) => !r.ok)
      if (firstError && !firstError.ok) {
        return firstError
      }
      // 语料变了 → 词表失效（否则新词永远纠不出来）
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
      // IPC 契约返回 { chars, chunkCount }，渲染层只需要文本
      return { chars: chunks.map((c) => c.text), chunkCount: chunks.length }
    })
  )

  // ---- retrieval ----
  ipcMain.handle(
    'retrieval:search',
    (_e, input: { profileId: string; query: string; kinds?: DocKind[]; topK?: number }) =>
      toResult(() => search(input))
  )

  // ---- scoring ----
  ipcMain.handle('scoring:validateEvidence', (_e, input: Parameters<typeof validate>[0]) =>
    toResult(() => validate(input))
  )
}
