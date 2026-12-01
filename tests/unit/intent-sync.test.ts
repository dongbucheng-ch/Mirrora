import { describe, expect, it, vi } from 'vitest'
import { createIntentSync } from '../../src/main/interview/intent-sync'

vi.mock('../../src/main/engine/client', () => ({
  call: vi.fn(async (method: string) => {
    if (method === 'intent.list') {
      return {
        intents: [
          {
            id: 'i1',
            sessionId: 's1',
            phase: 'intro',
            dimension: 'technical_depth',
            objective: '考察基础',
            priority: 3,
            difficulty: 'medium',
            constraints: {},
            status: 'completed',
            source: 'blueprint',
            order: 1,
            statusReason: null,
            coveredByTurnId: null,
            evidence: null,
            askedAt: null
          }
        ]
      }
    }
    return { saved: true, count: 1, intent: {} }
  })
}))

vi.mock('../../src/main/engine/paths', () => ({ dbPath: () => '/tmp/test.db' }))

describe('intent sync', () => {
  it('loads persisted intents back into planner shape', async () => {
    const sync = createIntentSync(() => {})
    const intents = await sync.load('s1')
    expect(intents).toHaveLength(1)
    expect(intents[0]).toMatchObject({
      id: 'i1',
      status: 'completed',
      dimension: 'technical_depth',
      source: 'blueprint'
    })
  })

  it('reports a visible message when saving fails', async () => {
    const { call } = await import('../../src/main/engine/client')
    const mocked = call as unknown as ReturnType<typeof vi.fn>
    mocked.mockRejectedValueOnce(new Error('db locked'))

    const messages: string[] = []
    const sync = createIntentSync((m) => messages.push(m))
    await sync.save('s1', [
      {
        id: 'i1',
        phase: 'intro',
        dimension: 'd',
        objective: 'o',
        priority: 1,
        difficulty: 'medium',
        constraints: {},
        status: 'pending',
        source: 'blueprint',
        order: 1
      }
    ])
    expect(messages[0]).toContain('覆盖统计会不可用')
  })

  it('does nothing when there is nothing to save', async () => {
    const messages: string[] = []
    const sync = createIntentSync((m) => messages.push(m))
    await sync.save('s1', [])
    expect(messages).toEqual([])
  })

  it('returns an empty list when loading fails', async () => {
    const { call } = await import('../../src/main/engine/client')
    const mocked = call as unknown as ReturnType<typeof vi.fn>
    mocked.mockRejectedValueOnce(new Error('no db'))
    const sync = createIntentSync(() => {})
    expect(await sync.load('s1')).toEqual([])
  })
})
