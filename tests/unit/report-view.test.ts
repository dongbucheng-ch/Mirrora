import { describe, expect, it } from 'vitest'
import {
  emptyStateFor,
  findEvidenceTurn,
  formatRatio,
  formatScore,
  highlightRanges
} from '../../src/renderer/src/lib/reportView'
import type { ReportPayloadView } from '../../src/renderer/src/lib/reportView'

function payload(): ReportPayloadView {
  return {
    payloadVersion: 1,
    sessionId: 's1',
    overall: 78.5,
    overallAvailable: true,
    dims: [
      {
        dimensionId: 'technical_depth',
        name: '技术深度',
        weight: 1,
        score: 78.5,
        comment: '',
        valid: true
      }
    ],
    turns: [
      {
        turnId: 't1',
        questionNo: 1,
        question: '介绍一下项目',
        answer: '我把 RT 从 800ms 降到 120ms',
        answerDisplay: '我把 RT 从 800ms 降到 120ms',
        followupDepth: 0,
        scores: [
          {
            dimensionId: 'technical_depth',
            score: 78.5,
            comment: '',
            valid: true,
            evidence: [
              { quote: '从 800ms 降到 120ms', source: 'candidate', sourceRef: 't1', turnId: 't1' }
            ]
          }
        ]
      }
    ],
    coverage: {
      intentCoverage: 0.5,
      completionRate: 0.5,
      qaCoverage: null,
      planned: 4,
      completed: 1,
      covered: 1,
      skipped: 1,
      invalidated: 0,
      unfinished: 1,
      skippedReasons: []
    },
    partial: false,
    generatedAt: '2026-12-01T12:00:00+08:00'
  }
}

describe('ratio and score formatting', () => {
  it('formats a ratio as a percentage', () => {
    expect(formatRatio(0.75)).toBe('75%')
  })

  it('shows not applicable for a null ratio', () => {
    expect(formatRatio(null)).toBe('不适用')
  })

  it('formats a score with one decimal', () => {
    expect(formatScore(78.56)).toBe('78.6')
  })

  it('shows a placeholder for a null score', () => {
    expect(formatScore(null)).toBe('暂无')
  })
})

describe('empty states', () => {
  it('explains why there is no report when scoring was off', () => {
    expect(emptyStateFor('not_applicable')).toContain('未开启评分')
  })

  it('explains that the report is still being generated', () => {
    expect(emptyStateFor('generating')).toContain('正在生成')
  })

  it('explains a failed report', () => {
    expect(emptyStateFor('failed')).toContain('失败')
  })

  it('returns null when a report is ready', () => {
    expect(emptyStateFor('ready')).toBeNull()
  })
})

describe('evidence navigation', () => {
  it('finds the turn an evidence quote belongs to', () => {
    const p = payload()
    const found = findEvidenceTurn(p, p.turns[0].scores[0].evidence[0])
    expect(found?.turnId).toBe('t1')
  })

  it('returns null for evidence pointing at a missing turn', () => {
    const found = findEvidenceTurn(payload(), {
      quote: 'x',
      source: 'candidate',
      sourceRef: 'gone',
      turnId: 'gone'
    })
    expect(found).toBeNull()
  })

  it('locates the quote inside the original answer', () => {
    const [start, end] = highlightRanges('我把 RT 从 800ms 降到 120ms', '从 800ms 降到 120ms')!
    expect('我把 RT 从 800ms 降到 120ms'.slice(start, end)).toBe('从 800ms 降到 120ms')
  })

  it('returns null when the quote is not in the answer verbatim', () => {
    expect(highlightRanges('我把 RT 降低了', '从 800ms 降到 120ms')).toBeNull()
  })

  it('returns null for an empty quote', () => {
    expect(highlightRanges('abc', '')).toBeNull()
  })
})
