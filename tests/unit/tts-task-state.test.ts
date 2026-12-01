import { describe, expect, it } from 'vitest'
import { canTransition, isTerminal, taskIdOf, transition } from '../../src/main/voice/tts-task'
import type { TtsTask } from '../../src/main/voice/tts-task'

function task(over: Partial<TtsTask> = {}): TtsTask {
  return {
    taskId: 's1:t1:1:0:1',
    sessionId: 's1',
    turnId: 't1',
    questionNo: 1,
    segmentSeq: 0,
    generation: 1,
    priority: 1,
    text: '题干',
    status: 'queued',
    ...over
  }
}

describe('task identity', () => {
  it('combines session, turn, question, segment and generation', () => {
    expect(taskIdOf(task())).toBe('s1:t1:1:0:1')
  })

  it('separates generations of the same segment', () => {
    const a = taskIdOf({ ...task(), generation: 1 })
    const b = taskIdOf({ ...task(), generation: 2 })
    expect(a).not.toBe(b)
  })
})

describe('state machine', () => {
  it('advances queued to synthesizing to ready to playing to done', () => {
    expect(canTransition('queued', 'synthesizing')).toBe(true)
    expect(canTransition('synthesizing', 'ready')).toBe(true)
    expect(canTransition('ready', 'playing')).toBe(true)
    expect(canTransition('playing', 'done')).toBe(true)
  })

  it('allows queued to be dropped when preempted', () => {
    expect(canTransition('queued', 'dropped')).toBe(true)
  })

  it('allows ready to be dropped when the question becomes invalid', () => {
    expect(canTransition('ready', 'dropped')).toBe(true)
  })

  it('never leaves a terminal state', () => {
    for (const terminal of ['done', 'dropped', 'cancelled', 'failed'] as const) {
      expect(isTerminal(terminal)).toBe(true)
      for (const target of ['queued', 'synthesizing', 'ready', 'playing'] as const) {
        expect(canTransition(terminal, target)).toBe(false)
      }
    }
  })

  it('ignores a transition out of a terminal state', () => {
    const done = task({ status: 'done' })
    expect(transition(done, 'playing')).toBe(done)
  })

  it('records the drop reason', () => {
    const dropped = transition(task(), 'dropped', 'preempted')
    expect(dropped.dropReason).toBe('preempted')
  })

  it('ignores an illegal transition', () => {
    const playing = task({ status: 'playing' })
    expect(transition(playing, 'queued')).toBe(playing)
  })
})
