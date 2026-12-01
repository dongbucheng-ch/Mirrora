import { describe, expect, it } from 'vitest'
import { computeCoverage } from '../../src/main/interview/coverage'
import type { QuestionIntent } from '../../src/main/interview/blueprint'

function intent(status: QuestionIntent['status'], id = 'i'): QuestionIntent {
  return {
    id,
    phase: 'intro',
    dimension: 'd',
    objective: 'o',
    priority: 1,
    difficulty: 'medium',
    constraints: {},
    status,
    source: 'blueprint',
    order: 1
  }
}

describe('intent coverage', () => {
  it('counts completed and covered intents as covered', () => {
    const r = computeCoverage([
      intent('completed', 'a'),
      intent('covered_by_answer', 'b'),
      intent('pending', 'c'),
      intent('pending', 'd')
    ])
    expect(r.intentCoverage).toBeCloseTo(0.5)
    expect(r.completionRate).toBeCloseTo(0.25)
  })

  it('excludes skipped and invalidated from the denominator', () => {
    const r = computeCoverage([
      intent('completed', 'a'),
      intent('skipped', 'b'),
      intent('invalidated', 'c'),
      intent('pending', 'd')
    ])
    expect(r.planned).toBe(4)
    expect(r.effectivePlanned).toBe(2)
    expect(r.intentCoverage).toBeCloseTo(0.5)
    expect(r.skipped).toBe(1)
    expect(r.invalidated).toBe(1)
  })

  it('counts unfinished intents in the denominator', () => {
    const r = computeCoverage([
      intent('completed', 'a'),
      intent('pending', 'b'),
      intent('window', 'c'),
      intent('asked', 'd')
    ])
    expect(r.unfinished).toBe(3)
    expect(r.intentCoverage).toBeCloseTo(0.25)
  })

  it('returns null instead of zero when the denominator is zero', () => {
    const r = computeCoverage([intent('skipped', 'a'), intent('invalidated', 'b')])
    expect(r.effectivePlanned).toBe(0)
    expect(r.intentCoverage).toBeNull()
    expect(r.completionRate).toBeNull()
  })

  it('returns null for an empty plan', () => {
    const r = computeCoverage([])
    expect(r.intentCoverage).toBeNull()
    expect(r.planned).toBe(0)
  })

  it('counts one intent exactly once regardless of status history', () => {
    const r = computeCoverage([intent('completed', 'a')])
    expect(r.completed).toBe(1)
    expect(r.intentCoverage).toBeCloseTo(1)
  })

  it('reports skipped reasons separately', () => {
    const r = computeCoverage([
      intent('skipped', 'a'),
      { ...intent('skipped', 'b'), statusReason: 'replaced_by_opportunity' }
    ])
    expect(r.skipped).toBe(2)
    expect(r.skippedReasons).toHaveLength(1)
    expect(r.skippedReasons[0].intentId).toBe('b')
  })
})

describe('qa coverage', () => {
  it('is measured over completed base questions only', () => {
    const r = computeCoverage([], { baseQuestions: 4, qaHits: 3 })
    expect(r.qaCoverage).toBeCloseTo(0.75)
  })

  it('is null when no base question completed', () => {
    const r = computeCoverage([], { baseQuestions: 0, qaHits: 0 })
    expect(r.qaCoverage).toBeNull()
  })

  it('stays independent from intent coverage', () => {
    const r = computeCoverage([intent('pending', 'a')], { baseQuestions: 2, qaHits: 2 })
    expect(r.intentCoverage).toBe(0)
    expect(r.qaCoverage).toBe(1)
  })
})
