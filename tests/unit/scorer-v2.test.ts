import { describe, expect, it } from 'vitest'
import {
  coerceDimensionScores,
  overallScore,
  validateDimensions
} from '../../src/main/interview/scoring-v2'
import type { ScoringDimension } from '../../src/main/interview/scoring-v2'

const DIMS: ScoringDimension[] = [
  { id: 'technical_depth', name: '技术深度', weight: 0.3, description: '' },
  { id: 'system_design', name: '系统设计', weight: 0.25, description: '' },
  { id: 'problem_solving', name: '问题解决', weight: 0.2, description: '' },
  { id: 'communication', name: '沟通表达', weight: 0.15, description: '' },
  { id: 'potential', name: '成长潜力', weight: 0.1, description: '' }
]

describe('dimension validation', () => {
  it('accepts a well-formed scenario dimension set', () => {
    expect(validateDimensions(DIMS)).toEqual({ ok: true })
  })

  it('rejects an empty dimension set', () => {
    expect(validateDimensions([])).toMatchObject({ ok: false })
  })

  it('rejects weights that do not sum to one', () => {
    const bad = DIMS.map((d) => ({ ...d, weight: d.weight + 0.05 }))
    const r = validateDimensions(bad)
    expect(r.ok).toBe(false)
    expect(r.reason).toMatch(/权重/)
  })

  it('rejects a negative weight', () => {
    const bad = DIMS.map((d, i) => (i === 0 ? { ...d, weight: -0.3 } : d))
    expect(validateDimensions(bad).ok).toBe(false)
  })

  it('rejects duplicate dimension ids', () => {
    const dup = [DIMS[0], { ...DIMS[1], id: DIMS[0].id }]
    expect(validateDimensions(dup).ok).toBe(false)
  })
})

describe('score coercion', () => {
  it('keeps only dimensions declared by the scenario', () => {
    const out = coerceDimensionScores(
      [
        { dimension: 'technical_depth', score: 80, comment: 'ok', evidence: [] },
        { dimension: 'accuracy', score: 4, comment: 'legacy', evidence: [] }
      ],
      DIMS
    )
    expect(out.map((d) => d.dimension)).toEqual(['technical_depth'])
  })

  it('clamps scores into 0..100', () => {
    const out = coerceDimensionScores(
      [
        { dimension: 'technical_depth', score: 130, comment: '', evidence: [] },
        { dimension: 'system_design', score: -20, comment: '', evidence: [] }
      ],
      DIMS
    )
    expect(out.map((d) => d.score)).toEqual([100, 0])
  })

  it('marks a dimension invalid when it carries no evidence', () => {
    const out = coerceDimensionScores(
      [{ dimension: 'technical_depth', score: 70, comment: '', evidence: [] }],
      DIMS
    )
    expect(out[0].invalid).toBe(true)
  })

  it('keeps a dimension valid when it carries a quote', () => {
    const out = coerceDimensionScores(
      [
        {
          dimension: 'technical_depth',
          score: 70,
          comment: '',
          evidence: [{ quote: '我用了 Redis', source: 'candidate', sourceRef: 'c' }]
        }
      ],
      DIMS
    )
    expect(out[0].invalid).toBe(false)
  })
})

describe('overall score', () => {
  it('weights valid dimensions by the scenario snapshot', () => {
    const scores = DIMS.map((d) => ({
      dimension: d.id,
      score: d.id === 'technical_depth' ? 80 : 60,
      comment: '',
      evidence: [],
      invalid: false
    }))
    expect(overallScore(scores, DIMS)).toBeCloseTo(80 * 0.3 + 60 * 0.7)
  })

  it('renormalises over valid dimensions only', () => {
    const scores = [
      { dimension: 'technical_depth', score: 80, comment: '', evidence: [], invalid: false },
      { dimension: 'system_design', score: 40, comment: '', evidence: [], invalid: true }
    ]
    expect(overallScore(scores, DIMS)).toBeCloseTo(80)
  })

  it('returns null when every dimension is invalid', () => {
    const scores = [
      { dimension: 'technical_depth', score: 80, comment: '', evidence: [], invalid: true }
    ]
    expect(overallScore(scores, DIMS)).toBeNull()
  })

  it('returns null with no scores at all', () => {
    expect(overallScore([], DIMS)).toBeNull()
  })
})
