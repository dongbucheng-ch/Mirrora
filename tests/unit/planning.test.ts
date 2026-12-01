import { describe, expect, it, vi } from 'vitest'
import { PlanningCoordinator } from '../../src/main/interview/planning'
import type { Blueprint } from '../../src/main/interview/blueprint'

function bp(n: number): Blueprint {
  return {
    version: 1,
    createdAt: '2026-12-01T00:00:00Z',
    intents: Array.from({ length: n }, (_, i) => ({
      id: `i${i + 1}`,
      phase: 'intro' as const,
      dimension: 'd',
      objective: `o${i + 1}`,
      priority: n - i,
      difficulty: 'medium',
      constraints: {},
      status: 'pending' as const,
      source: 'blueprint' as const,
      order: i + 1
    }))
  }
}

function options(over: Record<string, unknown> = {}): {
  questionCount: number
  difficulties: string[]
  dimensions: string[]
  allowFollowUp: boolean
  onNotice: (level: 'info' | 'warn' | 'error', message: string) => void
} {
  return {
    questionCount: 4,
    difficulties: ['easy', 'medium', 'hard'],
    dimensions: ['technical_depth'],
    allowFollowUp: true,
    onNotice: vi.fn(),
    ...over
  } as {
    questionCount: number
    difficulties: string[]
    dimensions: string[]
    allowFollowUp: boolean
    onNotice: (level: 'info' | 'warn' | 'error', message: string) => void
  }
}

describe('blueprint stage', () => {
  it('falls back to a deterministic blueprint when generation fails', async () => {
    const onNotice = vi.fn()
    const planning = new PlanningCoordinator(
      { ...options(), onNotice },
      {
        createBlueprint: async () => {
          throw new Error('llm down')
        },
        reviewWindow: async () => ({ window: [], decisions: [] })
      }
    )

    await planning.start()

    expect(planning.getState().blueprint?.intents.length).toBe(4)
    expect(onNotice).toHaveBeenCalled()
  })

  it('fills an initial window without calling the review model', async () => {
    const reviewWindow = vi.fn()
    const planning = new PlanningCoordinator(options(), {
      createBlueprint: async () => bp(5),
      reviewWindow
    })

    await planning.start()

    expect(planning.getState().window).toHaveLength(3)
    expect(reviewWindow).not.toHaveBeenCalled()
  })

  it('works with no planning ports at all', async () => {
    const planning = new PlanningCoordinator(options(), null)
    await planning.start()
    expect(planning.getState().intents.length).toBe(4)
    expect(planning.getState().window.length).toBeGreaterThan(0)
  })
})

describe('window review', () => {
  it('bumps the version on every review', async () => {
    const planning = new PlanningCoordinator(options(), {
      createBlueprint: async () => bp(6),
      reviewWindow: async () => ({ window: ['i1'], decisions: [] })
    })
    await planning.start()
    const before = planning.version

    await planning.review({ remainingBaseQuestions: 5 })
    expect(planning.version).toBe(before + 1)
    await planning.review({ remainingBaseQuestions: 4 })
    expect(planning.version).toBe(before + 2)
  })

  it('refills deterministically when review throws', async () => {
    const onNotice = vi.fn()
    const planning = new PlanningCoordinator(
      { ...options(), onNotice },
      {
        createBlueprint: async () => bp(6),
        reviewWindow: async () => {
          throw new Error('timeout')
        }
      }
    )
    await planning.start()

    const ok = await planning.review({ remainingBaseQuestions: 5 })

    expect(ok).toBe(true)
    expect(planning.getState().window.length).toBeGreaterThan(0)
    expect(onNotice).toHaveBeenCalledWith('warn', expect.stringContaining('复核失败'))
  })

  it('refills when the proposal is rejected by the post gate', async () => {
    const onNotice = vi.fn()
    const planning = new PlanningCoordinator(
      { ...options(), onNotice },
      {
        createBlueprint: async () => bp(6),
        reviewWindow: async () => ({ window: ['ghost'], decisions: [] })
      }
    )
    await planning.start()
    await planning.review({ remainingBaseQuestions: 5 })

    const window = planning.getState().window
    expect(window).not.toContain('ghost')
    expect(window.length).toBeGreaterThan(0)
    expect(onNotice).toHaveBeenCalledWith('warn', expect.stringContaining('不合法'))
  })

  it('applies skip decisions from an accepted proposal', async () => {
    const planning = new PlanningCoordinator(options(), {
      createBlueprint: async () => bp(6),
      reviewWindow: async () => ({
        window: ['i1'],
        decisions: [{ intentId: 'i3', action: 'skip', reason: 'redundant' }]
      })
    })
    await planning.start()
    await planning.review({ remainingBaseQuestions: 5 })

    const skipped = planning.getState().intents.find((i) => i.id === 'i3')
    expect(skipped?.status).toBe('skipped')
  })

  it('discards a stale review result', async () => {
    const releases: (() => void)[] = []
    const planning = new PlanningCoordinator(options(), {
      createBlueprint: async () => bp(6),
      reviewWindow: async ({ version }) => {
        await new Promise<void>((r) => releases.push(r))
        return { window: [`i${version}`], decisions: [] }
      }
    })
    await planning.start()

    const first = planning.review({ remainingBaseQuestions: 5 })
    const second = planning.review({ remainingBaseQuestions: 5 })
    await new Promise((r) => setTimeout(r, 0))
    for (const release of releases) release()

    const [a, b] = await Promise.all([first, second])

    expect(a).toBe(false)
    expect(b).toBe(true)
  })

  it('stops when there are no remaining questions', async () => {
    const reviewWindow = vi.fn()
    const planning = new PlanningCoordinator(options(), {
      createBlueprint: async () => bp(4),
      reviewWindow
    })
    await planning.start()

    const ok = await planning.review({ remainingBaseQuestions: 0 })

    expect(ok).toBe(false)
    expect(planning.getState().window).toEqual([])
  })
})

describe('asked intents', () => {
  it('moves the asked intent out of the window', async () => {
    const planning = new PlanningCoordinator(options(), null)
    await planning.start()
    const first = planning.currentIntent()
    expect(first).not.toBeNull()

    planning.markAsked(first!.id)

    expect(planning.getState().window).not.toContain(first!.id)
    expect(planning.getState().intents.find((i) => i.id === first!.id)?.status).toBe('asked')
  })
})
