import { describe, expect, it } from 'vitest'
import { TtsQueue } from '../../src/main/voice/tts-queue'

function queue(capacity = 10): TtsQueue {
  return new TtsQueue({ capacity })
}

function seg(over: Record<string, unknown> = {}): {
  sessionId: string
  turnId: string
  questionNo: number
  segmentSeq: number
  generation: number
  text: string
  priority: number
} {
  return {
    sessionId: 's1',
    turnId: 't1',
    questionNo: 1,
    segmentSeq: 0,
    generation: 1,
    text: '片段',
    priority: 1,
    ...over
  }
}

describe('1 · P0 preempts a queued P2', () => {
  it('drops the low priority task and keeps the current ones', () => {
    const q = queue(2)
    const p1 = q.enqueue(seg({ segmentSeq: 0, priority: 1 }))
    const p2 = q.enqueue(seg({ segmentSeq: 1, priority: 2 }))
    expect(p1).not.toBeNull()
    expect(p2).not.toBeNull()

    const p0 = q.enqueue(seg({ segmentSeq: 2, priority: 0 }))

    expect(p0).not.toBeNull()
    expect(q.get(p2!.taskId)?.status).toBe('dropped')
    expect(q.get(p2!.taskId)?.dropReason).toBe('preempted')
    expect(q.get(p1!.taskId)?.status).toBe('queued')
    expect(q.get(p0!.taskId)?.status).toBe('queued')
  })

  it('refuses the new task when nothing may be preempted', () => {
    const q = queue(1)
    q.enqueue(seg({ segmentSeq: 0, priority: 0 }))
    expect(q.enqueue(seg({ segmentSeq: 1, priority: 0 }))).toBeNull()
  })
})

describe('2 · selective cancel only stops the target', () => {
  it('cancels one task and leaves the others queued', () => {
    const q = queue(5)
    const a = q.enqueue(seg({ segmentSeq: 0, priority: 1 }))!
    const b = q.enqueue(seg({ segmentSeq: 1, priority: 2 }))!

    q.cancel(b.taskId)

    expect(q.get(b.taskId)?.status).toBe('cancelled')
    expect(q.get(a.taskId)?.status).toBe('queued')
  })

  it('cancels by predicate without touching other turns', () => {
    const q = queue(5)
    q.enqueue(seg({ turnId: 't1', segmentSeq: 0 }))
    q.enqueue(seg({ turnId: 't2', segmentSeq: 0 }))

    const cancelled = q.cancelWhere((t) => t.turnId === 't2')

    expect(cancelled).toHaveLength(1)
    expect(q.all().find((t) => t.turnId === 't1')?.status).toBe('queued')
  })
})

describe('3 · ready task is dropped when its turn becomes invalid', () => {
  it('marks the ready task dropped with the right reason', () => {
    const q = queue(5)
    const t = q.enqueue(seg())!
    q.mark(t.taskId, 'synthesizing')
    q.mark(t.taskId, 'ready')

    q.drop(t.taskId, 'next_turn_invalid')

    expect(q.get(t.taskId)?.status).toBe('dropped')
    expect(q.get(t.taskId)?.dropReason).toBe('next_turn_invalid')
  })
})

describe('7 · session close clears every live task', () => {
  it('cancels queued, synthesizing and ready tasks', () => {
    const q = queue(5)
    const a = q.enqueue(seg({ segmentSeq: 0 }))!
    const b = q.enqueue(seg({ segmentSeq: 1 }))!
    const c = q.enqueue(seg({ segmentSeq: 2 }))!
    q.mark(b.taskId, 'synthesizing')
    q.mark(c.taskId, 'ready')

    const cleared = q.clear()

    expect(cleared.sort()).toEqual([a.taskId, b.taskId, c.taskId].sort())
    for (const id of cleared) expect(q.get(id)?.status).toBe('cancelled')
  })

  it('leaves already finished tasks untouched', () => {
    const q = queue(5)
    const a = q.enqueue(seg({ segmentSeq: 0 }))!
    q.mark(a.taskId, 'synthesizing')
    q.mark(a.taskId, 'ready')
    q.mark(a.taskId, 'playing')
    q.mark(a.taskId, 'done')

    expect(q.clear()).toEqual([])
    expect(q.get(a.taskId)?.status).toBe('done')
  })
})

describe('8 · single worker order honours priority', () => {
  it('picks the highest priority queued task first', () => {
    const q = queue(5)
    q.enqueue(seg({ segmentSeq: 0, priority: 2 }))
    const current = q.enqueue(seg({ segmentSeq: 1, priority: 0 }))!
    q.enqueue(seg({ segmentSeq: 2, priority: 1 }))

    expect(q.next()?.taskId).toBe(current.taskId)
  })

  it('falls back to insertion order within the same priority', () => {
    const q = queue(5)
    const first = q.enqueue(seg({ segmentSeq: 0, priority: 1 }))!
    const second = q.enqueue(seg({ segmentSeq: 1, priority: 1 }))!

    expect(q.next()?.taskId).toBe(first.taskId)
    q.mark(first.taskId, 'synthesizing')
    expect(q.next()?.taskId).toBe(second.taskId)
  })
})

describe('5 · duplicate enqueue is idempotent', () => {
  it('returns the same task instead of queueing twice', () => {
    const q = queue(5)
    const a = q.enqueue(seg())!
    const b = q.enqueue(seg())

    expect(b?.taskId).toBe(a.taskId)
    expect(q.all()).toHaveLength(1)
  })

  it('treats a different generation as a new task', () => {
    const q = queue(5)
    q.enqueue(seg({ generation: 1 }))
    q.enqueue(seg({ generation: 2 }))
    expect(q.all()).toHaveLength(2)
  })
})

describe('6 · terminal tasks never revive', () => {
  it('ignores every event on a finished task', () => {
    const q = queue(5)
    const t = q.enqueue(seg())!
    q.mark(t.taskId, 'synthesizing')
    q.mark(t.taskId, 'ready')
    q.mark(t.taskId, 'playing')
    q.mark(t.taskId, 'done')

    q.mark(t.taskId, 'queued')
    q.cancel(t.taskId)
    q.drop(t.taskId, 'preempted')

    expect(q.get(t.taskId)?.status).toBe('done')
  })
})
