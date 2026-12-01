import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { createSnapshot, reduce } from '../../src/main/interview/machine'
import type { SessionSnapshot, SessionState, Turn } from '../../src/main/interview/types'
import { resolveEffectiveConfig } from '../../src/shared/interview-config'

function config(preset: 'quick' | 'standard'): ReturnType<typeof resolveEffectiveConfig> {
  return resolveEffectiveConfig({
    scenario: null,
    preset,
    followup: 'standard',
    scoringEnabled: false
  })
}

function snap(over: Partial<SessionSnapshot> = {}): SessionSnapshot {
  return {
    ...createSnapshot({
      sessionId: 's1',
      workspaceId: 'p1',
      scenarioId: null,
      scenarioSnapshot: null,
      effectiveConfig: config('quick'),
      preset: 'quick',
      followupLevel: 'standard',
      withVoice: true
    }),
    ...over
  }
}

function turn(over: Partial<Turn> = {}): Turn {
  return {
    id: 't1',
    sessionId: 's1',
    idx: 1,
    phase: 'intro',
    question: '介绍一下你自己',
    questionSources: [],
    answerSource: 'voice',
    followupDepth: 0,
    skipped: false,
    ...over
  }
}

function atAsking(over: Partial<SessionSnapshot> = {}): SessionSnapshot {
  const t = turn()
  return snap({
    state: 'asking',
    turns: [t],
    currentTurnId: t.id,
    phaseUsed: { intro: 1, resume_deep: 0, jd_skill: 0, behavior: 0, closing: 0 },
    ...over
  })
}

const TERMINAL: SessionState[] = ['finished', 'closed', 'interrupted', 'failed']

describe('terminal states', () => {
  it('treats all four terminal states as terminal', () => {
    for (const state of TERMINAL) {
      const s = snap({ state })
      const r = reduce(s, { type: 'START' })
      expect(r.next).toBe(s)
      expect(r.effects[0]).toMatchObject({ kind: 'notice', level: 'warn' })
    }
  })

  it('accepts FINISH with each terminal reason', () => {
    for (const reason of ['completed', 'user', 'error'] as const) {
      const r = reduce(atAsking(), { type: 'FINISH', reason })
      expect(r.next.state).toBe('finished')
      expect(r.next.terminationReason).toBe(reason)
    }
  })

  it('CLOSE marks the session closed and clears the current turn', () => {
    const r = reduce(atAsking(), { type: 'CLOSE' })
    expect(r.next.state).toBe('closed')
    expect(r.next.currentTurnId).toBeNull()
    expect(r.effects.map((e) => e.kind)).toContain('stopSpeak')
  })

  it('INTERRUPT marks the session interrupted', () => {
    const r = reduce(atAsking(), { type: 'INTERRUPT' })
    expect(r.next.state).toBe('interrupted')
    expect(r.next.currentTurnId).toBeNull()
  })

  it('ERROR marks the session failed only when not recoverable', () => {
    const fatal = reduce(atAsking(), {
      type: 'ERROR',
      code: 'X',
      message: 'boom',
      recoverable: false
    })
    expect(fatal.next.state).toBe('failed')
  })

  it('recoverable ERROR keeps the session inside the flow', () => {
    const soft = reduce(atAsking(), {
      type: 'ERROR',
      code: 'X',
      message: 'retry',
      recoverable: true
    })
    expect(soft.next.state).toBe('error')
  })
})

describe('removed actions', () => {
  const root = resolve(__dirname, '../..')
  const machineSrc = readFileSync(join(root, 'src/main/interview/machine.ts'), 'utf8')
  const typesSrc = readFileSync(join(root, 'src/main/interview/types.ts'), 'utf8')

  it('machine no longer handles SKIP or ABORT', () => {
    expect(machineSrc).not.toMatch(/case 'SKIP'/)
    expect(machineSrc).not.toMatch(/case 'ABORT'/)
  })

  it('types no longer declare SKIP or ABORT actions', () => {
    expect(typesSrc).not.toMatch(/type: 'SKIP'/)
    expect(typesSrc).not.toMatch(/type: 'ABORT'/)
  })

  it('aborted is gone from the state union', () => {
    expect(typesSrc).not.toMatch(/'aborted'/)
  })

  it('the state union still lists the four terminal states', () => {
    for (const state of TERMINAL) {
      expect(typesSrc).toContain(`'${state}'`)
    }
  })
})
