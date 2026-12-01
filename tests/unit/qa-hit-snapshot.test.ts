import { describe, expect, it } from 'vitest'
import { qaStatsFromPersisted } from '../../src/main/interview/report-source'
import { computeCoverage } from '../../src/main/interview/coverage'

describe('qa stats from persisted snapshots', () => {
  it('counts only main questions that were judged', () => {
    const stats = qaStatsFromPersisted([
      { followupDepth: 0, qaHit: true },
      { followupDepth: 0, qaHit: false },
      { followupDepth: 0, qaHit: null }
    ])
    expect(stats).toEqual({ baseQuestions: 2, qaHits: 1 })
  })

  it('ignores followup turns entirely', () => {
    const stats = qaStatsFromPersisted([
      { followupDepth: 0, qaHit: true },
      { followupDepth: 1, qaHit: true },
      { followupDepth: 2, qaHit: true }
    ])
    expect(stats).toEqual({ baseQuestions: 1, qaHits: 1 })
  })

  it('treats a missing snapshot as unjudged rather than a miss', () => {
    const stats = qaStatsFromPersisted([
      { followupDepth: 0, qaHit: null },
      { followupDepth: 0, qaHit: undefined }
    ])
    expect(stats).toEqual({ baseQuestions: 0, qaHits: 0 })
  })

  it('yields no coverage when nothing was judged', () => {
    const stats = qaStatsFromPersisted([{ followupDepth: 0, qaHit: null }])
    const coverage = computeCoverage([], stats)
    expect(coverage.qaCoverage).toBeNull()
  })

  it('yields a ratio once judged', () => {
    const stats = qaStatsFromPersisted([
      { followupDepth: 0, qaHit: true },
      { followupDepth: 0, qaHit: false },
      { followupDepth: 0, qaHit: false },
      { followupDepth: 0, qaHit: false }
    ])
    expect(computeCoverage([], stats).qaCoverage).toBeCloseTo(0.25)
  })
})
