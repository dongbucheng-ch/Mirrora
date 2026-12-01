import { describe, expect, it } from 'vitest'
import { computeCoverage } from '../../src/main/interview/coverage'
import type { QuestionIntent } from '../../src/main/interview/blueprint'

function intent(status: QuestionIntent['status'], id: string): QuestionIntent {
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

describe('coverage from a persisted intent set', () => {
  it('reports unavailable rather than 0% when nothing was planned', () => {
    const r = computeCoverage([])
    expect(r.planned).toBe(0)
    expect(r.intentCoverage).toBeNull()
    expect(r.completionRate).toBeNull()
  })

  it('excludes skipped and invalidated from the denominator', () => {
    const r = computeCoverage([
      intent('completed', 'a'),
      intent('completed', 'b'),
      intent('skipped', 'c'),
      intent('invalidated', 'd'),
      intent('pending', 'e')
    ])
    expect(r.planned).toBe(5)
    expect(r.effectivePlanned).toBe(3)
    expect(r.intentCoverage).toBeCloseTo(2 / 3)
    expect(r.completionRate).toBeCloseTo(2 / 3)
  })

  it('counts an answered intent once regardless of followup turns', () => {
    const r = computeCoverage([intent('completed', 'a'), intent('pending', 'b')])
    expect(r.completed).toBe(1)
    expect(r.intentCoverage).toBeCloseTo(0.5)
  })

  it('treats asked intents as unfinished rather than completed', () => {
    const r = computeCoverage([intent('asked', 'a'), intent('completed', 'b')])
    expect(r.unfinished).toBe(1)
    expect(r.intentCoverage).toBeCloseTo(0.5)
  })

  it('keeps skip reasons for the report to explain', () => {
    const skipped = { ...intent('skipped', 'c'), statusReason: 'replaced_by_opportunity' }
    const r = computeCoverage([intent('completed', 'a'), skipped])
    expect(r.skippedReasons).toEqual([{ intentId: 'c', reason: 'replaced_by_opportunity' }])
  })
})
