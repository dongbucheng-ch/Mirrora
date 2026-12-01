import { call, LONG_TIMEOUT_MS } from './client'
import { dbPath } from './paths'
import type { DocumentMeta, DocKind, DocStatus } from '../../shared/engine'

export interface IngestResult {
  documentId: string
  chunkCount: number
  qaCount: number
  charCount: number
  questionCount: number
  emptyAnswerCount: number
  duplicateCount: number
  warnings: string[]
}

export interface IngestProgress {
  status: DocStatus
  percent: number
}

function toProgress(raw: unknown): IngestProgress | null {
  if (typeof raw !== 'object' || raw === null) return null
  const p = raw as Record<string, unknown>
  const status = p.status
  const percent = p.percent
  if (typeof status !== 'string' || typeof percent !== 'number') return null
  return { status: status as DocStatus, percent: Math.round(percent * 100) }
}

export async function ingest(args: {
  workspaceId: string
  kind: DocKind
  path: string
  onProgress?: (p: IngestProgress) => void
}): Promise<IngestResult> {
  return call(
    'doc.ingest',
    { dbPath: dbPath(), workspaceId: args.workspaceId, kind: args.kind, path: args.path },
    {
      timeoutMs: LONG_TIMEOUT_MS,
      onProgress: (raw) => {
        const p = toProgress(raw)
        if (p) args.onProgress?.(p)
      }
    }
  )
}

export async function list(workspaceId: string): Promise<DocumentMeta[]> {
  const res = await call('doc.list', { dbPath: dbPath(), workspaceId })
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
