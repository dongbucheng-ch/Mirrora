import { reactive } from 'vue'
import type { DocIngestItem, DocKind, DocumentMeta } from '../../../shared/engine'
import { failed, loading, type AsyncState } from '../lib/asyncState'
import type { ImportRow } from '../lib/documentArea'

export const documentState = reactive({
  workspaceId: null as string | null,
  documents: [] as DocumentMeta[],
  loading: false,
  error: null as string | null,
  read: { phase: 'idle', message: null, retryable: false } as AsyncState
})

export async function loadDocuments(workspaceId: string): Promise<void> {
  documentState.workspaceId = workspaceId
  documentState.loading = true
  documentState.read = loading()
  try {
    const res = await window.api.docList(workspaceId)
    if (!res.ok) {
      documentState.error = res.message
      documentState.read = failed(res.message)
      return
    }
    documentState.documents = res.data
    documentState.error = null
    documentState.read =
      res.data.length === 0
        ? { phase: 'empty', message: '还没有资料', retryable: false }
        : { phase: 'ready', message: null, retryable: false }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    documentState.error = message
    documentState.read = failed(message)
  } finally {
    documentState.loading = false
  }
}

export async function deleteDocument(documentId: string): Promise<boolean> {
  const res = await window.api.docDelete(documentId)
  if (!res.ok) {
    documentState.error = res.message
    return false
  }
  if (documentState.workspaceId) await loadDocuments(documentState.workspaceId)
  return true
}

export async function ingestDocuments(
  kind: DocKind,
  paths: string[]
): Promise<{ ok: boolean; message?: string; items: DocIngestItem[] }> {
  if (!documentState.workspaceId) return { ok: false, message: '未选择空间', items: [] }

  const res = await window.api.docIngest({
    workspaceId: documentState.workspaceId,
    kind,
    paths
  })
  await loadDocuments(documentState.workspaceId)

  if (!res.ok) return { ok: false, message: res.message, items: [] }
  return { ok: res.data.items.some((i) => i.ok), items: res.data.items }
}

export type { ImportRow }

export async function ingestFolder(
  kind: DocKind,
  path: string
): Promise<{ ok: boolean; message?: string; imported: number; failed: number }> {
  if (!documentState.workspaceId) {
    return { ok: false, message: '未选择空间', imported: 0, failed: 0 }
  }

  const res = await window.api.docIngestFolder({
    workspaceId: documentState.workspaceId,
    kind,
    path
  })
  await loadDocuments(documentState.workspaceId)

  if (!res.ok) return { ok: false, message: res.message, imported: 0, failed: 0 }
  return { ok: true, imported: res.data.imported.length, failed: res.data.failed.length }
}
