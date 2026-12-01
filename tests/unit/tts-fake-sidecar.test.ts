import { describe, expect, it } from 'vitest'
import { TtsQueue } from '../../src/main/voice/tts-queue'
import type { TtsTask } from '../../src/main/voice/tts-task'

interface SidecarMessage {
  type: string
  taskId?: string
  generation?: number
  seq?: number
  text?: string
}

interface SidecarReply {
  type: string
  taskId: string
  generation: number
  seq?: number
}

class FakeSidecar {
  readonly received: SidecarMessage[] = []
  private cancelled = new Set<string>()

  send(message: SidecarMessage): void {
    this.received.push(message)
    if (message.type === 'cancel' && message.taskId) {
      this.cancelled.add(message.taskId)
    }
    if (message.type === 'interrupt') this.cancelled.clear()
  }

  beginSynthesis(taskId: string, generation: number): SidecarReply {
    return { type: 'synthesizing', taskId, generation }
  }

  finishSynthesis(taskId: string, generation: number): SidecarReply | null {
    if (this.cancelled.has(taskId)) return null
    return { type: 'done', taskId, generation }
  }

  emitAudio(taskId: string, generation: number, seq: number): SidecarReply | null {
    if (this.cancelled.has(taskId)) return null
    return { type: 'audio', taskId, generation, seq }
  }

  isCancelled(taskId: string): boolean {
    return this.cancelled.has(taskId)
  }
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

describe('protocol interaction · cancel reaches only the target task', () => {
  it('sends cancel with taskId and generation', () => {
    const sidecar = new FakeSidecar()
    const q = new TtsQueue({ capacity: 5 })
    const target = q.enqueue(seg({ segmentSeq: 1, priority: 2 }))!

    q.cancel(target.taskId)
    sidecar.send({ type: 'cancel', taskId: target.taskId, generation: target.generation })

    expect(sidecar.received[0]).toEqual({
      type: 'cancel',
      taskId: target.taskId,
      generation: 1
    })
    expect(sidecar.isCancelled(target.taskId)).toBe(true)
  })

  it('leaves the current turn synthesis untouched', () => {
    const sidecar = new FakeSidecar()
    const q = new TtsQueue({ capacity: 5 })
    const current = q.enqueue(seg({ segmentSeq: 0, priority: 1 }))!
    const next = q.enqueue(seg({ turnId: 't2', segmentSeq: 0, priority: 2 }))!

    q.cancel(next.taskId)
    sidecar.send({ type: 'cancel', taskId: next.taskId, generation: next.generation })

    expect(sidecar.isCancelled(current.taskId)).toBe(false)
  })
})

describe('protocol interaction · late results are discarded', () => {
  it('drops a done event after cancellation', () => {
    const sidecar = new FakeSidecar()
    const q = new TtsQueue({ capacity: 5 })
    const task = q.enqueue(seg())!

    q.cancel(task.taskId)
    sidecar.send({ type: 'cancel', taskId: task.taskId, generation: task.generation })

    expect(sidecar.finishSynthesis(task.taskId, task.generation)).toBeNull()
    expect(q.get(task.taskId)?.status).toBe('cancelled')
  })

  it('ignores audio that arrives after cancellation', () => {
    const sidecar = new FakeSidecar()
    const q = new TtsQueue({ capacity: 5 })
    const task = q.enqueue(seg())!

    q.cancel(task.taskId)
    sidecar.send({ type: 'cancel', taskId: task.taskId, generation: task.generation })

    expect(sidecar.emitAudio(task.taskId, task.generation, 1)).toBeNull()
  })

  it('separates two generations of the same task id', () => {
    const sidecar = new FakeSidecar()
    const q = new TtsQueue({ capacity: 5 })
    const oldTask = q.enqueue(seg({ generation: 1 }))!
    const newTask = q.enqueue(seg({ generation: 2 }))!

    q.cancel(oldTask.taskId)
    sidecar.send({ type: 'cancel', taskId: oldTask.taskId, generation: 1 })

    expect(sidecar.emitAudio(newTask.taskId, newTask.generation, 1)).not.toBeNull()
    expect(sidecar.emitAudio(oldTask.taskId, oldTask.generation, 1)).toBeNull()
  })
})

describe('protocol interaction · synthesizing can be cancelled mid-flight', () => {
  it('stops at the next task boundary and never emits done', () => {
    const sidecar = new FakeSidecar()
    const q = new TtsQueue({ capacity: 5 })
    const task = q.enqueue(seg())!

    q.mark(task.taskId, 'synthesizing')
    sidecar.beginSynthesis(task.taskId, task.generation)
    sidecar.send({ type: 'cancel', taskId: task.taskId, generation: task.generation })

    expect(q.get(task.taskId)?.status).toBe('synthesizing')
    q.mark(task.taskId, 'cancelled')
    expect(q.get(task.taskId)?.status).toBe('cancelled')
    expect(sidecar.finishSynthesis(task.taskId, task.generation)).toBeNull()
  })
})

describe('protocol interaction · playback confirmation advances only its own task', () => {
  it('advances the matching playing task to done', () => {
    const q = new TtsQueue({ capacity: 5 })
    const a = q.enqueue(seg({ segmentSeq: 0 }))!
    const b = q.enqueue(seg({ segmentSeq: 1 }))!
    for (const t of [a, b]) {
      q.mark(t.taskId, 'synthesizing')
      q.mark(t.taskId, 'ready')
      q.mark(t.taskId, 'playing')
    }

    const confirm = (turnId: string, taskId: string): TtsTask | undefined => {
      const match = q.all().find((t) => t.taskId === taskId && t.turnId === turnId)
      if (!match || match.status !== 'playing') return undefined
      return q.mark(taskId, 'done')
    }

    confirm('t1', a.taskId)

    expect(q.get(a.taskId)?.status).toBe('done')
    expect(q.get(b.taskId)?.status).toBe('playing')
  })

  it('ignores a confirmation for an unknown turn', () => {
    const q = new TtsQueue({ capacity: 5 })
    const a = q.enqueue(seg())!
    q.mark(a.taskId, 'synthesizing')
    q.mark(a.taskId, 'ready')
    q.mark(a.taskId, 'playing')

    const match = q.all().find((t) => t.taskId === a.taskId && t.turnId === 'other-turn')
    expect(match).toBeUndefined()
    expect(q.get(a.taskId)?.status).toBe('playing')
  })
})
