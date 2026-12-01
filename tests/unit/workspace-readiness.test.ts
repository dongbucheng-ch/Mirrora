import { describe, expect, it } from 'vitest'
import { evaluateReadiness, latestSession } from '../../src/renderer/src/lib/workspaceReadiness'
import type { DocumentMeta } from '../../src/shared/engine'

function doc(kind: 'jd' | 'resume' | 'qa', status: DocumentMeta['status'] = 'ready'): DocumentMeta {
  return {
    id: `${kind}-${status}`,
    kind,
    filename: `${kind}.md`,
    mime: 'text/markdown',
    bytes: 10,
    charCount: 10,
    chunkCount: 1,
    status,
    error: null,
    createdAt: '2026-12-01T00:00:00+08:00'
  }
}

describe('workspace readiness', () => {
  it('allows starting when a scenario is bound and jd plus resume are ready', () => {
    const r = evaluateReadiness({ scenarioBound: true, documents: [doc('jd'), doc('resume')] })
    expect(r).toEqual({ canStart: true, missing: [] })
  })

  it('blocks when no scenario is bound', () => {
    const r = evaluateReadiness({ scenarioBound: false, documents: [doc('jd'), doc('resume')] })
    expect(r.canStart).toBe(false)
    expect(r.missing).toContain('未绑定场景')
  })

  it('blocks when the jd is missing', () => {
    const r = evaluateReadiness({ scenarioBound: true, documents: [doc('resume')] })
    expect(r.canStart).toBe(false)
    expect(r.missing).toContain('缺少 JD')
  })

  it('blocks when the resume is missing', () => {
    const r = evaluateReadiness({ scenarioBound: true, documents: [doc('jd')] })
    expect(r.canStart).toBe(false)
    expect(r.missing).toContain('缺少简历')
  })

  it('blocks while a document is still being parsed', () => {
    const r = evaluateReadiness({
      scenarioBound: true,
      documents: [doc('jd'), doc('resume'), doc('qa', 'parsing')]
    })
    expect(r.canStart).toBe(false)
    expect(r.missing.some((m) => m.includes('仍在解析'))).toBe(true)
  })

  it('blocks when a document failed to parse', () => {
    const r = evaluateReadiness({
      scenarioBound: true,
      documents: [doc('jd'), doc('resume'), doc('resume', 'failed')]
    })
    expect(r.canStart).toBe(false)
    expect(r.missing.some((m) => m.includes('解析失败'))).toBe(true)
  })

  it('does not treat a missing qa library as a blocker', () => {
    const r = evaluateReadiness({ scenarioBound: true, documents: [doc('jd'), doc('resume')] })
    expect(r.canStart).toBe(true)
  })
})

describe('latest session pick', () => {
  it('returns null for an empty list', () => {
    expect(latestSession([])).toBeNull()
  })

  it('picks the most recently updated session', () => {
    const picked = latestSession([
      { id: 'a', updatedAt: '2026-12-01T10:00:00+08:00' },
      { id: 'b', updatedAt: '2026-12-02T10:00:00+08:00' }
    ])
    expect(picked?.id).toBe('b')
  })
})
