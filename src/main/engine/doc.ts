/**
 * 文档（doc）的引擎封装。
 *
 * 关键设计：ingestDocument 是唯一需要传 onProgress 的方法。
 *   docs/03 §4.3 明确「Python 侧实现全部在 ingest/，Node 只剩薄封装」。
 *   这里不重复任何解析/切片逻辑，只补 dbPath 并转发进度。
 */
import { call, LONG_TIMEOUT_MS } from './client'
import { dbPath } from './paths'
import type { DocKind, DocStatus } from '../../shared/engine'

export interface DocumentMeta {
  id: string
  kind: DocKind
  filename: string
  mime: string | null
  bytes: number
  charCount: number
  chunkCount: number
  status: DocStatus
  error: string | null
  createdAt: string
}

export interface IngestResult {
  documentId: string
  chunkCount: number
  qaCount: number
  charCount: number
}

export interface IngestProgress {
  status: DocStatus
  percent: number
}

/** Python 侧发的进度事件，percent 是 0-1，这里转成 0-100 给界面 */
function toProgress(raw: unknown): IngestProgress | null {
  if (typeof raw !== 'object' || raw === null) return null
  const p = raw as Record<string, unknown>
  const status = p.status
  const percent = p.percent
  if (typeof status !== 'string' || typeof percent !== 'number') return null
  return { status: status as DocStatus, percent: Math.round(percent * 100) }
}

export async function ingest(args: {
  profileId: string
  kind: DocKind
  path: string
  onProgress?: (p: IngestProgress) => void
}): Promise<IngestResult> {
  return call(
    'doc.ingest',
    { dbPath: dbPath(), profileId: args.profileId, kind: args.kind, path: args.path },
    {
      timeoutMs: LONG_TIMEOUT_MS,
      onProgress: (raw) => {
        const p = toProgress(raw)
        if (p) args.onProgress?.(p)
      }
    }
  )
}

export async function list(profileId: string): Promise<DocumentMeta[]> {
  const res = await call('doc.list', { dbPath: dbPath(), profileId })
  return res.documents
}

export async function preview(
  documentId: string,
  limit?: number
): Promise<{ ordinal: number; text: string }[]> {
  const res = await call('doc.preview', { dbPath: dbPath(), documentId, limit })
  return res.chunks
}

export async function remove(documentId: string): Promise<void> {
  await call('doc.delete', { dbPath: dbPath(), documentId })
}
