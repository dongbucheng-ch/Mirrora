import { computed, ref } from 'vue'
import type { DocIngestItem, DocKind, DocumentMeta } from '../../../shared/engine'
import { failed, loading, type AsyncState } from '../lib/asyncState'

export const KIND_LABEL: Record<DocKind, string> = { jd: 'JD', resume: '简历', qa: '问答材料' }

export const STATUS_LABEL: Record<string, string> = {
  pending: '等待中',
  parsing: '解析中',
  chunking: '切片中',
  indexing: '建索引',
  ready: '就绪',
  failed: '失败'
}

export interface ImportRow {
  path: string
  name: string
  state: 'running' | 'ok' | 'failed'
  message?: string
  chunkCount?: number
}

export const importRows = ref<ImportRow[]>([])

function baseName(path: string): string {
  const parts = path.split(/[\\/]/)
  return parts[parts.length - 1] || path
}

export function beginImport(paths: string[]): void {
  importRows.value = paths.map((path) => ({ path, name: baseName(path), state: 'running' }))
}

export function finishImport(items: DocIngestItem[]): void {
  importRows.value = items.map((item) =>
    item.ok
      ? {
          path: item.path,
          name: baseName(item.path),
          state: 'ok' as const,
          chunkCount: item.chunkCount
        }
      : {
          path: item.path,
          name: baseName(item.path),
          state: 'failed' as const,
          message: item.message
        }
  )
}

export function clearImport(): void {
  importRows.value = []
}

export const importSummary = computed(() => {
  const rows = importRows.value
  if (rows.length === 0) return null
  return {
    total: rows.length,
    ok: rows.filter((r) => r.state === 'ok').length,
    failed: rows.filter((r) => r.state === 'failed').length,
    running: rows.filter((r) => r.state === 'running').length
  }
})

export function groupByKind(documents: DocumentMeta[]): Record<DocKind, DocumentMeta[]> {
  const out: Record<DocKind, DocumentMeta[]> = { jd: [], resume: [], qa: [] }
  for (const d of documents) out[d.kind].push(d)
  return out
}

export function documentStateFor(input: {
  loading: boolean
  error: string | null
  documents: DocumentMeta[]
}): AsyncState {
  if (input.error) return failed(input.error)
  if (input.loading) return loading()
  if (input.documents.length === 0) {
    return { phase: 'empty', message: '还没有资料', retryable: false }
  }
  return { phase: 'ready', message: null, retryable: false }
}
