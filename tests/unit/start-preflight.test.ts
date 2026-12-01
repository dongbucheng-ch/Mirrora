import { describe, expect, it } from 'vitest'
import {
  checkDocumentsReady,
  checkNoActiveSession,
  checkScenarioBound
} from '../../src/main/interview/start-preflight'
import type { DocumentMeta } from '../../src/shared/engine'

function doc(kind: DocumentMeta['kind'], status: DocumentMeta['status'] = 'ready'): DocumentMeta {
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

describe('documents ready check', () => {
  it('passes with a ready jd and resume', () => {
    expect(checkDocumentsReady([doc('jd'), doc('resume')])).toBeNull()
  })

  it('reports a missing jd with its own code', () => {
    expect(checkDocumentsReady([doc('resume')])).toMatchObject({ code: 'NO_JD' })
  })

  it('reports a missing resume with its own code', () => {
    expect(checkDocumentsReady([doc('jd')])).toMatchObject({ code: 'NO_RESUME' })
  })

  it('reports documents still being parsed', () => {
    expect(checkDocumentsReady([doc('jd'), doc('resume'), doc('qa', 'parsing')])).toMatchObject({
      code: 'BAD_STATE'
    })
  })

  it('reports failed documents separately from pending ones', () => {
    expect(checkDocumentsReady([doc('jd'), doc('resume'), doc('qa', 'failed')])).toMatchObject({
      code: 'PARSE_FAILED'
    })
  })

  it('checks the jd before anything else so the message is about the real blocker', () => {
    expect(checkDocumentsReady([doc('qa', 'failed')])).toMatchObject({ code: 'NO_JD' })
  })
})

describe('scenario bound check', () => {
  it('passes when a scenario is bound', () => {
    expect(checkScenarioBound('sc-1')).toBeNull()
  })

  it('blocks when nothing is bound', () => {
    expect(checkScenarioBound(null)).toMatchObject({ code: 'BAD_STATE' })
  })
})

describe('single active session check', () => {
  it('passes when nothing is running', () => {
    expect(checkNoActiveSession(null)).toBeNull()
  })

  it('blocks a second start while one is running', () => {
    expect(checkNoActiveSession('s1')).toMatchObject({ code: 'BAD_STATE' })
  })
})
