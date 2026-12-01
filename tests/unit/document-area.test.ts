import { describe, expect, it } from 'vitest'
import {
  groupByKind,
  documentStateFor,
  finishImport,
  beginImport,
  clearImport,
  importSummary,
  importRows
} from '../../src/renderer/src/lib/documentArea'
import type { DocIngestItem, DocumentMeta } from '../../src/shared/engine'

function doc(
  id: string,
  kind: DocumentMeta['kind'],
  status: DocumentMeta['status'] = 'ready'
): DocumentMeta {
  return {
    id,
    kind,
    filename: `${id}.md`,
    mime: 'text/markdown',
    bytes: 10,
    charCount: 10,
    chunkCount: 2,
    status,
    error: null,
    createdAt: '2026-12-01T00:00:00+08:00'
  }
}

describe('document grouping', () => {
  it('splits documents by kind and keeps all three buckets', () => {
    const grouped = groupByKind([doc('a', 'jd'), doc('b', 'resume'), doc('c', 'resume')])
    expect(grouped.jd).toHaveLength(1)
    expect(grouped.resume).toHaveLength(2)
    expect(grouped.qa).toHaveLength(0)
  })
})

describe('document area state', () => {
  it('reports empty when there are no documents', () => {
    expect(documentStateFor({ loading: false, error: null, documents: [] })).toMatchObject({
      phase: 'empty'
    })
  })

  it('reports ready when documents exist', () => {
    expect(
      documentStateFor({ loading: false, error: null, documents: [doc('a', 'jd')] })
    ).toMatchObject({ phase: 'ready' })
  })

  it('lets an error win over documents already loaded', () => {
    expect(
      documentStateFor({ loading: false, error: '引擎不可用', documents: [doc('a', 'jd')] })
    ).toMatchObject({ phase: 'error', message: '引擎不可用' })
  })

  it('reports loading before anything else when there is no error', () => {
    expect(documentStateFor({ loading: true, error: null, documents: [] })).toMatchObject({
      phase: 'loading'
    })
  })
})

describe('per file import results', () => {
  it('keeps a success and a failure side by side', () => {
    clearImport()
    beginImport(['/a/good.md', '/a/broken.pdf'])
    const items: DocIngestItem[] = [
      {
        path: '/a/good.md',
        ok: true,
        documentId: 'd1',
        chunkCount: 3,
        qaCount: 0,
        charCount: 120,
        questionCount: 0,
        emptyAnswerCount: 0,
        duplicateCount: 0,
        warnings: []
      },
      { path: '/a/broken.pdf', ok: false, message: 'PDF 解析失败' }
    ]
    finishImport(items)

    expect(importRows.value).toHaveLength(2)
    expect(importRows.value[0]).toMatchObject({ name: 'good.md', state: 'ok', chunkCount: 3 })
    expect(importRows.value[1]).toMatchObject({ name: 'broken.pdf', state: 'failed' })
    expect(importSummary.value).toEqual({ total: 2, ok: 1, failed: 1, running: 0 })
  })

  it('counts running rows while an import is in flight', () => {
    clearImport()
    beginImport(['/a/one.md'])
    expect(importSummary.value).toEqual({ total: 1, ok: 0, failed: 0, running: 1 })
  })

  it('has no summary when nothing was imported', () => {
    clearImport()
    expect(importSummary.value).toBeNull()
  })
})
