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
