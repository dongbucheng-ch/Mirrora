import { describe, expect, it } from 'vitest'
import {
  applySessionEvent,
  createSessionView,
  type SessionView,
  type SessionViewEffect
} from '../../src/renderer/src/lib/sessionView'
import type { SessionEventPayload } from '../../src/shared/ipc'

function view(over: Partial<SessionView> = {}): SessionView {
  return { ...createSessionView(8), ...over }
}

function run(
  state: SessionView,
  event: SessionEventPayload
): { next: SessionView; effects: SessionViewEffect[] } {
  return applySessionEvent(state, event)
}

describe('createSessionView', () => {
  it('starts thinking on the intro phase', () => {
    const v = createSessionView(8)
    expect(v.state).toBe('thinking')
    expect(v.phase).toBe('intro')
    expect(v.turnIdx).toBe(1)
    expect(v.total).toBe(8)
    expect(v.messages).toEqual([])
    expect(v.listening).toBe(false)
  })
})

describe('session:ready', () => {
  it('adopts plannedTurns and returns to thinking', () => {
    const { next } = run(view({ state: 'idle' }), {
      type: 'session:ready',
      sessionId: 's1',
      plannedTurns: 15,
      phase: 'intro'
    })
    expect(next.total).toBe(15)
    expect(next.state).toBe('thinking')
  })
})

describe('phase:changed', () => {
  it('updates the phase only', () => {
    const { next } = run(view(), { type: 'phase:changed', phase: 'jd_skill', label: 'x' })
    expect(next.phase).toBe('jd_skill')
    expect(next.state).toBe('thinking')
  })
})

describe('question:start', () => {
  it('appends an interviewer message and moves to speaking', () => {
    const { next } = run(view(), {
      type: 'question:start',
      turnId: 't1',
      idx: 2,
      phase: 'resume_deep',
      text: '介绍一下你的项目',
      speaking: true
    })
    expect(next.state).toBe('speaking')
    expect(next.phase).toBe('resume_deep')
    expect(next.turnIdx).toBe(2)
    expect(next.currentTurnId).toBe('t1')
    expect(next.messages).toHaveLength(1)
    expect(next.messages[0]).toMatchObject({
      role: 'interviewer',
      text: '介绍一下你的项目',
      phase: 'resume_deep',
      turn: 2
    })
  })

  it('gives each message a unique id', () => {
    const a = run(view(), {
      type: 'question:start',
      turnId: 't1',
      idx: 1,
      phase: 'intro',
      text: 'Q1',
      speaking: true
    })
    const b = run(a.next, {
      type: 'question:start',
      turnId: 't2',
      idx: 2,
      phase: 'intro',
      text: 'Q2',
      speaking: true
    })
    const ids = b.next.messages.map((m) => m.id)
    expect(new Set(ids).size).toBe(2)
  })
})

describe('tts lifecycle', () => {
  it('tts:started asks the player to begin', () => {
    const { effects } = run(view(), { type: 'tts:started', turnId: 't1' })
    expect(effects).toEqual([{ kind: 'ttsBegin', turnId: 't1' }])
  })

  it('tts:finished clears the turn and unlocks listening', () => {
    const { next, effects } = run(view({ state: 'speaking' }), {
      type: 'tts:finished',
      turnId: 't1'
    })
    expect(next.state).toBe('listening')
    expect(effects).toEqual([{ kind: 'ttsClear', turnId: 't1' }])
  })
})

describe('listening flags', () => {
  it('toggles on and off', () => {
    const on = run(view(), { type: 'listening:on', turnId: 't1' })
    expect(on.next.listening).toBe(true)
    const off = run(on.next, { type: 'listening:off', turnId: 't1', reason: 'released' })
    expect(off.next.listening).toBe(false)
  })
})

describe('answer:committed', () => {
  it('appends a candidate message', () => {
    const { next } = run(view(), {
      type: 'answer:committed',
      turnId: 't1',
      text: '我做过三年后端',
      source: 'voice'
    })
    expect(next.messages).toHaveLength(1)
    expect(next.messages[0]).toMatchObject({ role: 'candidate', text: '我做过三年后端' })
  })
})

describe('followup:planned', () => {
  it('shows the follow-up depth in the notice', () => {
    const { next } = run(view(), { type: 'followup:planned', turnId: 't1', depth: 2 })
    expect(next.notice).toBe('第 2 次追问')
  })
})

describe('session:finished', () => {
  it('goes idle, stops the clock and asks the page to enter the result flow', () => {
    const { next, effects } = run(view({ state: 'listening' }), {
      type: 'session:finished',
      sessionId: 's1',
      reportId: 'r1'
    })
    expect(next.state).toBe('idle')
    expect(next.notice).toContain('报告')
    expect(effects).toEqual([{ kind: 'stopClock' }, { kind: 'interviewFinished', sessionId: 's1' }])
  })

  it('does not leave the page sitting on a plain idle notice', () => {
    const { effects } = run(view(), { type: 'session:finished', sessionId: 's1', reportId: 'r1' })
    expect(effects.some((e) => e.kind === 'interviewFinished')).toBe(true)
  })
})

describe('session:closed', () => {
  it('reports a deliberate close separately from finishing', () => {
    const { next, effects } = run(view({ state: 'listening' }), {
      type: 'session:closed',
      sessionId: 's1'
    })
    expect(next.notice).toBe('本轮面试已关闭')
    expect(effects).toContainEqual({ kind: 'interviewClosed', sessionId: 's1' })
  })
})

describe('session:interrupted', () => {
  it('surfaces an unexpected stop', () => {
    const { next, effects } = run(view(), { type: 'session:interrupted', sessionId: 's1' })
    expect(next.notice).toBe('面试意外中断')
    expect(effects).toContainEqual({ kind: 'interviewInterrupted', sessionId: 's1' })
  })
})

describe('persist:failed', () => {
  it('shows the message so the user knows the record may be gone', () => {
    const { next } = run(view(), {
      type: 'persist:failed',
      sessionId: 's1',
      message: '记录可能没有保存成功'
    })
    expect(next.errorMsg).toBe('记录可能没有保存成功')
  })
})

describe('session:error', () => {
  it('records the message and goes idle', () => {
    const { next } = run(view(), {
      type: 'session:error',
      code: 'X',
      message: '出错了',
      recoverable: true
    })
    expect(next.state).toBe('idle')
    expect(next.errorMsg).toBe('出错了')
  })
})

describe('notice', () => {
  it('replaces the current notice', () => {
    const { next } = run(view({ notice: 'old' }), {
      type: 'notice',
      level: 'warn',
      message: 'new'
    })
    expect(next.notice).toBe('new')
  })
})

describe('unknown events', () => {
  it('returns the same view and no effects', () => {
    const v = view()
    const { next, effects } = applySessionEvent(v, { type: 'question:done', turnId: 't1' })
    expect(next).toBe(v)
    expect(effects).toEqual([])
  })
})
