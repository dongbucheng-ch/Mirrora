import { describe, expect, it } from 'vitest'
import { createSnapshot, reduce } from '../../src/main/interview/machine'
import type { SessionSnapshot, Turn } from '../../src/main/interview/types'
import { resolveEffectiveConfig, type ScenarioSnapshot } from '../../src/shared/interview-config'

function config(preset: 'quick' | 'standard'): ReturnType<typeof resolveEffectiveConfig> {
  return resolveEffectiveConfig({
    scenario: null,
    preset,
    followup: 'standard',
    scoringEnabled: false
  })
}

function scenario(id: string): ScenarioSnapshot {
  return {
    id,
    name: '后端',
    version: '1.0.0',
    config: { interview_config: { question_count: 6 } },
    capturedAt: '2026-12-01T00:00:00+08:00'
  }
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

describe('createSnapshot', () => {
  it('starts in created with zeroed counters', () => {
    const s = snap()
    expect(s.state).toBe('created')
    expect(s.phase).toBe('intro')
    expect(s.turns).toEqual([])
    expect(s.scores).toEqual([])
    expect(s.currentTurnId).toBeNull()
    expect(s.consecutiveFollowups).toBe(0)
  })

  it('takes plannedTurns from the resolved effective config', () => {
    const base = {
      sessionId: 's1',
      workspaceId: 'w1',
      scenarioId: null,
      scenarioSnapshot: null,
      followupLevel: 'standard' as const,
      withVoice: true
    }
    const quick = createSnapshot({ ...base, preset: 'quick', effectiveConfig: config('quick') })
    const standard = createSnapshot({
      ...base,
      preset: 'standard',
      effectiveConfig: config('standard')
    })
    expect(quick.plannedTurns).toBe(quick.effectiveConfig.question_count)
    expect(standard.plannedTurns).toBe(standard.effectiveConfig.question_count)
    expect(standard.plannedTurns).toBeGreaterThan(quick.plannedTurns)
  })

  it('keeps the scenario snapshot and effective config on the snapshot', () => {
    const snapshot = scenario('s1')
    const s = createSnapshot({
      sessionId: 's1',
      workspaceId: 'w1',
      scenarioId: 's1',
      scenarioSnapshot: snapshot,
      effectiveConfig: resolveEffectiveConfig({
        scenario: snapshot,
        preset: 'quick',
        followup: 'standard',
        scoringEnabled: true
      }),
      preset: 'quick',
      followupLevel: 'standard',
      withVoice: true
    })
    expect(s.scenarioId).toBe('s1')
    expect(s.scenarioSnapshot?.version).toBe('1.0.0')
    expect(s.effectiveConfig.scoring_enabled).toBe(true)
  })
})

describe('terminal state guard', () => {
  it.each(['finished', 'closed', 'interrupted', 'failed'] as const)(
    '%s ignores non-ERROR actions',
    (state) => {
      const s = snap({ state })
      const r = reduce(s, { type: 'START' })
      expect(r.next).toBe(s)
      expect(r.effects).toEqual([{ kind: 'notice', level: 'warn', message: expect.any(String) }])
    }
  )

  it.each(['finished', 'closed', 'interrupted', 'failed'] as const)(
    '%s still accepts ERROR',
    (state) => {
      const r = reduce(snap({ state }), {
        type: 'ERROR',
        code: 'X',
        message: 'm',
        recoverable: true
      })
      expect(r.next.state).toBe('error')
      expect(r.next.error).toEqual({ code: 'X', message: 'm', recoverable: true })
      expect(r.effects).toEqual([{ kind: 'stopListen' }])
    }
  )
})

describe('START', () => {
  it('moves created to preparing with no effects', () => {
    const r = reduce(snap(), { type: 'START' })
    expect(r.next.state).toBe('preparing')
    expect(r.effects).toEqual([])
  })

  it('ignores START outside created', () => {
    const r = reduce(snap({ state: 'preparing' }), { type: 'START' })
    expect(r.next.state).toBe('preparing')
    expect(r.effects[0].kind).toBe('notice')
  })
})

describe('PREPARED', () => {
  it('appends the first turn and emits askQuestion + speak', () => {
    const t = turn()
    const r = reduce(snap({ state: 'preparing' }), { type: 'PREPARED', firstTurn: t })
    expect(r.next.state).toBe('asking')
    expect(r.next.turns).toEqual([t])
    expect(r.next.currentTurnId).toBe('t1')
    expect(r.next.phaseUsed.intro).toBe(1)
    expect(r.effects.map((e) => e.kind)).toEqual(['askQuestion', 'speak'])
  })

  it('ignores PREPARED outside preparing', () => {
    const r = reduce(snap({ state: 'asking' }), { type: 'PREPARED', firstTurn: turn() })
    expect(r.next.state).toBe('asking')
    expect(r.effects[0].kind).toBe('notice')
  })
})

describe('TTS_DONE', () => {
  it('moves asking to listening and emits listen when withVoice', () => {
    const r = reduce(atAsking(), { type: 'TTS_DONE', turnId: 't1' })
    expect(r.next.state).toBe('listening')
    expect(r.effects).toEqual([{ kind: 'listen', turnId: 't1' }])
  })

  it('emits no listen when withVoice is false', () => {
    const r = reduce(atAsking({ withVoice: false }), { type: 'TTS_DONE', turnId: 't1' })
    expect(r.next.state).toBe('listening')
    expect(r.effects).toEqual([])
  })

  it('ignores a stale turnId', () => {
    const r = reduce(atAsking(), { type: 'TTS_DONE', turnId: 'other' })
    expect(r.next.state).toBe('asking')
    expect(r.effects[0].kind).toBe('notice')
  })
})

describe('PTT_DOWN', () => {
  it('barge-in from asking jumps to listening and stops speech', () => {
    const r = reduce(atAsking(), { type: 'PTT_DOWN', turnId: 't1' })
    expect(r.next.state).toBe('listening')
    expect(r.effects).toEqual([{ kind: 'stopSpeak', turnId: 't1' }])
  })

  it('from listening returns the same snapshot without effects', () => {
    const s = atAsking({ state: 'listening' })
    const r = reduce(s, { type: 'PTT_DOWN', turnId: 't1' })
    expect(r.next).toBe(s)
    expect(r.effects).toEqual([])
  })

  it('is ignored in transcribing', () => {
    const r = reduce(atAsking({ state: 'transcribing' }), { type: 'PTT_DOWN', turnId: 't1' })
    expect(r.effects[0].kind).toBe('notice')
  })
})

describe('PTT_UP', () => {
  it('moves listening to transcribing', () => {
    const r = reduce(atAsking({ state: 'listening' }), { type: 'PTT_UP', turnId: 't1' })
    expect(r.next.state).toBe('transcribing')
    expect(r.effects).toEqual([{ kind: 'transcribe', turnId: 't1' }])
  })

  it('is ignored in asking', () => {
    const r = reduce(atAsking(), { type: 'PTT_UP', turnId: 't1' })
    expect(r.next.state).toBe('asking')
    expect(r.effects[0].kind).toBe('notice')
  })
})

describe('ASR_FINAL', () => {
  it('empty text returns to listening with a notice and re-listens', () => {
    const r = reduce(atAsking({ state: 'transcribing' }), {
      type: 'ASR_FINAL',
      turnId: 't1',
      text: '   '
    })
    expect(r.next.state).toBe('listening')
    expect(r.effects.map((e) => e.kind)).toEqual(['notice', 'listen'])
  })

  it('non-empty text commits the answer', () => {
    const r = reduce(atAsking({ state: 'transcribing' }), {
      type: 'ASR_FINAL',
      turnId: 't1',
      text: '我做过后端开发'
    })
    const t = r.next.turns[0]
    expect(t.answer).toBe('我做过后端开发')
    expect(t.answerSource).toBe('voice')
    expect(r.effects[0].kind).toBe('commitAnswer')
  })

  it('uses displayText as answerDisplay when provided', () => {
    const r = reduce(atAsking({ state: 'transcribing' }), {
      type: 'ASR_FINAL',
      turnId: 't1',
      text: 'raw',
      displayText: 'shown'
    })
    expect(r.next.turns[0].answer).toBe('raw')
    expect(r.next.turns[0].answerDisplay).toBe('shown')
  })

  it('is ignored outside transcribing', () => {
    const r = reduce(atAsking(), { type: 'ASR_FINAL', turnId: 't1', text: 'x' })
    expect(r.effects[0].kind).toBe('notice')
  })
})

describe('TYPE_ANSWER', () => {
  it('commits a text answer from asking', () => {
    const r = reduce(atAsking(), { type: 'TYPE_ANSWER', turnId: 't1', text: '打字回答' })
    expect(r.next.turns[0].answer).toBe('打字回答')
    expect(r.next.turns[0].answerSource).toBe('text')
  })
})

describe('NEXT_TURN', () => {
  it('has no state guard and appends the turn', () => {
    const r = reduce(snap({ state: 'preparing' }), {
      type: 'NEXT_TURN',
      turn: turn({ id: 't9', idx: 2 })
    })
    expect(r.next.state).toBe('asking')
    expect(r.next.turns).toHaveLength(1)
    expect(r.next.consecutiveFollowups).toBe(0)
    expect(r.effects.map((e) => e.kind)).toEqual(['askQuestion', 'speak'])
  })
})

describe('CLOSE', () => {
  it('moves to closed and clears the current turn', () => {
    const r = reduce(atAsking(), { type: 'CLOSE' })
    expect(r.next.state).toBe('closed')
    expect(r.next.currentTurnId).toBeNull()
    expect(r.effects.map((e) => e.kind)).toEqual(['stopListen', 'stopSpeak', 'close'])
  })
})

describe('FOLLOWUP', () => {
  it('appends a follow-up turn with incremented depth', () => {
    const r = reduce(atAsking(), { type: 'FOLLOWUP', turnId: 't1', question: '具体说说？' })
    expect(r.next.turns).toHaveLength(2)
    const f = r.next.turns[1]
    expect(f.followupDepth).toBe(1)
    expect(f.idx).toBe(1)
    expect(r.next.consecutiveFollowups).toBe(1)
    expect(r.effects.map((e) => e.kind)).toEqual(['askQuestion', 'speak'])
  })
})

describe('FINISH / INTERRUPT', () => {
  it('FINISH works from any state', () => {
    const r = reduce(atAsking(), { type: 'FINISH', reason: 'user' })
    expect(r.next.state).toBe('finished')
    expect(r.next.terminationReason).toBe('user')
    expect(r.next.currentTurnId).toBeNull()
    expect(r.effects.map((e) => e.kind)).toEqual(['stopListen', 'finish'])
  })

  it('INTERRUPT works from any state', () => {
    const r = reduce(atAsking(), { type: 'INTERRUPT' })
    expect(r.next.state).toBe('interrupted')
    expect(r.effects.map((e) => e.kind)).toEqual(['stopListen', 'stopSpeak', 'interrupt'])
  })
})

describe('ERROR', () => {
  it('is accepted from any non-terminal state', () => {
    const r = reduce(atAsking(), { type: 'ERROR', code: 'E', message: 'm', recoverable: true })
    expect(r.next.state).toBe('error')
    expect(r.effects).toEqual([{ kind: 'stopListen' }])
  })

  it('error is not terminal: FINISH can still leave it', () => {
    const errored = reduce(atAsking(), {
      type: 'ERROR',
      code: 'E',
      message: 'm',
      recoverable: true
    }).next
    const r = reduce(errored, { type: 'FINISH', reason: 'completed' })
    expect(r.next.state).toBe('finished')
    expect(r.next.error).toBeDefined()
  })
})

describe('ignore semantics', () => {
  it('returns the same snapshot object and exactly one notice', () => {
    const s = snap({ state: 'created' })
    const r = reduce(s, { type: 'TTS_DONE', turnId: 't1' })
    expect(r.next).toBe(s)
    expect(r.effects).toHaveLength(1)
    expect(r.effects[0]).toMatchObject({ kind: 'notice', level: 'warn' })
  })
})
