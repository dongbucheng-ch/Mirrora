import { describe, expect, it } from 'vitest'
import {
  WINDOW_SIZE,
  gatePost,
  gatePre,
  refillWindow,
  windowTarget
} from '../../src/main/interview/window'
import type { QuestionIntent } from '../../src/main/interview/blueprint'
import type { Phase } from '../../src/main/interview/types'

function intent(over: Partial<QuestionIntent> = {}): QuestionIntent {
  return {
    id: 'i1',
    phase: 'intro' as Phase,
    dimension: 'technical_depth',
    objective: '考察基础',
    priority: 3,
    difficulty: 'medium',
    constraints: {},
    status: 'pending',
    source: 'blueprint',
    order: 1,
    ...over
  }
}

function ctx(over: Partial<Parameters<typeof gatePre>[0]> = {}): {
  intents: QuestionIntent[]
  remainingBaseQuestions: number
  allowFollowUp: boolean
  allowedDifficulties: string[]
} {
  return {
    intents: [intent()],
    remainingBaseQuestions: 5,
    allowFollowUp: true,
    allowedDifficulties: ['easy', 'medium', 'hard'] as string[],
    ...over
  } as {
    intents: QuestionIntent[]
    remainingBaseQuestions: number
    allowFollowUp: boolean
    allowedDifficulties: string[]
  }
}

describe('window size', () => {
  it('defaults to three', () => {
    expect(WINDOW_SIZE).toBe(3)
    expect(windowTarget(10, 10)).toBe(3)
  })

  it('shrinks to the remaining questions', () => {
    expect(windowTarget(10, 2)).toBe(2)
    expect(windowTarget(10, 0)).toBe(0)
  })

  it('shrinks to the eligible pending intents', () => {
    expect(windowTarget(1, 10)).toBe(1)
  })
})

describe('pre gate', () => {
  it('hard stops when there is no remaining question', () => {
    const r = gatePre(ctx({ remainingBaseQuestions: 0 }))
    expect(r.hardStop).toBe(true)
  })

  it('hard stops when every intent is terminal', () => {
    const r = gatePre(
      ctx({ intents: [intent({ status: 'completed' }), intent({ id: 'i2', status: 'skipped' })] })
    )
    expect(r.hardStop).toBe(true)
  })

  it('keeps only pending and window intents as candidates', () => {
    const r = gatePre(
      ctx({
        intents: [
          intent({ id: 'a', status: 'pending' }),
          intent({ id: 'b', status: 'window' }),
          intent({ id: 'c', status: 'asked' }),
          intent({ id: 'd', status: 'completed' })
        ]
      })
    )
    expect(r.candidates.map((i) => i.id)).toEqual(['a', 'b'])
  })

  it('orders candidates by phase then priority', () => {
    const r = gatePre(
      ctx({
        intents: [
          intent({ id: 'late', phase: 'behavior', priority: 5, order: 1 }),
          intent({ id: 'early', phase: 'intro', priority: 1, order: 2 }),
          intent({ id: 'mid', phase: 'intro', priority: 9, order: 3 })
        ]
      })
    )
    expect(r.candidates.map((i) => i.id)).toEqual(['mid', 'early', 'late'])
  })

  it('reports whether follow-up is allowed', () => {
    expect(gatePre(ctx({ allowFollowUp: false })).allowFollowUp).toBe(false)
  })
})

describe('post gate', () => {
  const cands = [intent({ id: 'a' }), intent({ id: 'b' }), intent({ id: 'c' })]

  it('accepts a window drawn from the candidates', () => {
    const r = gatePost({ window: ['a', 'b'], decisions: [] }, { ...ctx(), candidates: cands })
    expect(r.ok).toBe(true)
    expect(r.window).toEqual(['a', 'b'])
  })

  it('rejects an unknown intent id', () => {
    const r = gatePost({ window: ['zzz'], decisions: [] }, { ...ctx(), candidates: cands })
    expect(r.ok).toBe(false)
  })

  it('rejects a window larger than the target', () => {
    const r = gatePost(
      { window: ['a', 'b', 'c'], decisions: [] },
      { ...ctx({ remainingBaseQuestions: 2 }), candidates: cands }
    )
    expect(r.ok).toBe(false)
  })

  it('rejects reopening a terminal intent', () => {
    const r = gatePost(
      {
        window: ['a'],
        decisions: [{ intentId: 'x', action: 'complete', reason: 'done' }]
      },
      {
        ...ctx(),
        candidates: cands,
        intents: [...cands, intent({ id: 'x', status: 'completed' })]
      }
    )
    expect(r.ok).toBe(false)
  })

  it('rejects a skip without a reason', () => {
    const r = gatePost(
      { window: ['a'], decisions: [{ intentId: 'b', action: 'skip', reason: '' }] },
      { ...ctx(), candidates: cands }
    )
    expect(r.ok).toBe(false)
  })

  it('rejects a difficulty outside the scenario bounds', () => {
    const r = gatePost(
      { window: ['a'], decisions: [], difficultyAdjustment: 'impossible' },
      { ...ctx(), candidates: cands }
    )
    expect(r.ok).toBe(false)
  })

  it('rejects an opportunity that exceeds the question budget', () => {
    const r = gatePost(
      { window: ['a'], decisions: [], newIntents: [intent({ id: 'opp', source: 'opportunity' })] },
      { ...ctx({ remainingBaseQuestions: 0 }), candidates: cands }
    )
    expect(r.ok).toBe(false)
  })
})

describe('deterministic refill', () => {
  it('fills up to the target from the candidates', () => {
    const window = refillWindow([intent({ id: 'a' }), intent({ id: 'b', order: 2 })], 2)
    expect(window.map((i) => i.id)).toEqual(['a', 'b'])
  })

  it('never exceeds the target', () => {
    const list = [1, 2, 3, 4].map((n) => intent({ id: 'i' + n, order: n }))
    expect(refillWindow(list, 2)).toHaveLength(2)
  })

  it('returns an empty window when nothing is eligible', () => {
    expect(refillWindow([], 3)).toEqual([])
  })
})
