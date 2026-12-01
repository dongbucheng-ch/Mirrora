import { describe, expect, it } from 'vitest'
import { TtsQueueBridge } from '../../src/main/voice/tts-queue-bridge'
import type { Priority } from '../../src/main/voice/tts-queue-bridge'

function seg(over: Record<string, unknown> = {}): {
  sessionId: string
  turnId: string
  questionNo: number
  segmentSeq: number
  generation: number
  text: string
  priority: Priority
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

describe('queue bridge', () => {
  it('advances a task through its lifecycle', () => {
    const b = new TtsQueueBridge()
    const t = b.enqueue(seg())!
    b.markSynthesizing(t.taskId)
    b.markReady(t.taskId)
    b.markPlaying(t.taskId)

    expect(b.stats().playing).toBe(1)
    expect(b.completePlayback('t1', t.taskId)?.status).toBe('done')
    expect(b.stats().playing).toBe(0)
  })

  it('completes playback only for the matching turn', () => {
    const b = new TtsQueueBridge()
    const t = b.enqueue(seg())!
    b.markSynthesizing(t.taskId)
    b.markReady(t.taskId)
    b.markPlaying(t.taskId)

    expect(b.completePlayback('other', t.taskId)).toBeUndefined()
    expect(b.completePlayback('t1', t.taskId)?.status).toBe('done')
  })

  it('drops every pre-synthesis task when the next turn becomes invalid', () => {
    const b = new TtsQueueBridge()
    b.enqueue(seg({ segmentSeq: 0, priority: 2 }))
    b.enqueue(seg({ segmentSeq: 1, priority: 2 }))

    const dropped = b.dropNextTurn()

    expect(dropped).toHaveLength(2)
    expect(b.stats().dropped).toBe(2)
  })

  it('never drops the current turn when invalidating the next one', () => {
    const b = new TtsQueueBridge()
    const current = b.enqueue(seg({ segmentSeq: 0, priority: 1 }))
    b.enqueue(seg({ turnId: 't2', segmentSeq: 0, priority: 2 }))

    b.dropNextTurn()

    expect(b.stats().dropped).toBe(1)
    expect(b.next()?.taskId).toBe(current!.taskId)
  })

  it('cancels only the requested turn', () => {
    const b = new TtsQueueBridge()
    b.enqueue(seg({ turnId: 't1' }))
    b.enqueue(seg({ turnId: 't2' }))

    const cancelled = b.cancelTurn('t2')

    expect(cancelled).toHaveLength(1)
    expect(b.stats().cancelled).toBe(1)
    expect(b.stats().live).toBe(1)
  })

  it('clears everything on close', () => {
    const b = new TtsQueueBridge()
    b.enqueue(seg({ segmentSeq: 0 }))
    b.enqueue(seg({ segmentSeq: 1 }))

    expect(b.close()).toHaveLength(2)
    expect(b.stats().cancelled).toBe(2)
  })
})
