import { describe, expect, it } from 'vitest'
import { createSnapshot, reduce } from '../../src/main/interview/machine'
import { resolveEffectiveConfig } from '../../src/shared/interview-config'
import {
  isAbandonedState,
  isSettledState,
  isTerminalState,
  normalizeOnStartup
} from '../../src/main/interview/termination'
import type { SessionSnapshot } from '../../src/main/interview/types'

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
      workspaceId: 'w1',
      scenarioId: null,
      scenarioSnapshot: null,
      effectiveConfig: config('quick'),
      preset: 'quick',
      followupLevel: 'standard',
      withVoice: false
    }),
    ...over
  }
}

describe('error state is abandoned, not active', () => {
  it('is not terminal but is settled', () => {
    expect(isTerminalState('error')).toBe(false)
    expect(isAbandonedState('error')).toBe(true)
    expect(isSettledState('error')).toBe(true)
  })

  it('stops counting as an active session so a new one can start', () => {
    expect(isSettledState('error')).toBe(true)
    expect(isSettledState('asking')).toBe(false)
  })

  it('is left alone by startup normalisation', () => {
    expect(normalizeOnStartup('error')).toBeNull()
  })
})

describe('closing an errored session', () => {
  it('reaches closed instead of being ignored', () => {
    const r = reduce(snap({ state: 'error' }), { type: 'CLOSE' })
    expect(r.next.state).toBe('closed')
    expect(r.next.terminationReason).toBe('user')
  })

  it('can be marked interrupted', () => {
    const r = reduce(snap({ state: 'error' }), { type: 'INTERRUPT' })
    expect(r.next.state).toBe('interrupted')
  })

  it('can still be finished, matching the existing machine contract', () => {
    const r = reduce(snap({ state: 'error' }), { type: 'FINISH', reason: 'completed' })
    expect(r.next.state).toBe('finished')
  })

  it('ignores an answer attempt from an error', () => {
    const r = reduce(snap({ state: 'error', currentTurnId: 't1' }), {
      type: 'TYPE_ANSWER',
      turnId: 't1',
      text: 'x'
    })
    expect(r.next.state).toBe('error')
    expect(r.effects[0]).toMatchObject({ kind: 'notice' })
  })

  it('still records a further error rather than dropping it', () => {
    const r = reduce(snap({ state: 'error' }), {
      type: 'ERROR',
      code: 'X',
      message: 'again',
      recoverable: false
    })
    expect(r.next.state).toBe('failed')
  })
})
