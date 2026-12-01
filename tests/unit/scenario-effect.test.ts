import { describe, expect, it } from 'vitest'
import {
  resolveEffectiveConfig,
  readScenarioTeaching,
  type ScenarioSnapshot
} from '../../src/shared/interview-config'
import { deriveQuota, quotaTotal } from '../../src/main/interview/phase-quota'
import { createSnapshot } from '../../src/main/interview/machine'

function scenario(id: string, questionCount: number, depth: number): ScenarioSnapshot {
  return {
    id,
    name: id,
    version: '1.0.0',
    config: { interview_config: { question_count: questionCount, follow_up_depth: depth } },
    capturedAt: '2026-12-02T00:00:00+08:00'
  }
}

describe('scenario config actually changes the interview', () => {
  it('produces different question counts for two differently configured scenarios', () => {
    const long = resolveEffectiveConfig({
      scenario: scenario('long', 15, 3),
      preset: 'quick',
      followup: 'standard',
      scoringEnabled: true
    })
    const short = resolveEffectiveConfig({
      scenario: scenario('short', 6, 1),
      preset: 'quick',
      followup: 'standard',
      scoringEnabled: true
    })

    expect(long.question_count).toBe(15)
    expect(short.question_count).toBe(6)
    expect(long.follow_up_depth).toBe(3)
    expect(short.follow_up_depth).toBe(1)
  })

  it('carries the difference into the snapshot phase quota', () => {
    const long = resolveEffectiveConfig({
      scenario: scenario('long', 15, 3),
      preset: 'quick',
      followup: 'standard',
      scoringEnabled: true
    })
    const short = resolveEffectiveConfig({
      scenario: scenario('short', 6, 1),
      preset: 'quick',
      followup: 'standard',
      scoringEnabled: true
    })

    const longQuota = deriveQuota(long.question_count, readScenarioTeaching(null).focusPhases)
    const shortQuota = deriveQuota(short.question_count, readScenarioTeaching(null).focusPhases)

    expect(quotaTotal(longQuota)).toBe(15)
    expect(quotaTotal(shortQuota)).toBe(6)
    expect(longQuota.resume_deep).toBeGreaterThan(shortQuota.resume_deep)
  })

  it('freezes both into the session snapshot at creation', () => {
    const snapshotScenario = scenario('frozen', 10, 2)
    const config = resolveEffectiveConfig({
      scenario: snapshotScenario,
      preset: 'quick',
      followup: 'pressure',
      scoringEnabled: true
    })

    const snapshot = createSnapshot({
      sessionId: 's1',
      workspaceId: 'w1',
      scenarioId: 'frozen',
      scenarioSnapshot: snapshotScenario,
      effectiveConfig: config,
      preset: 'quick',
      followupLevel: 'pressure',
      withVoice: false
    })

    expect(snapshot.plannedTurns).toBe(10)
    expect(quotaTotal(snapshot.phaseQuota)).toBe(10)
    expect(snapshot.effectiveConfig.follow_up_depth).toBe(3)
    expect(snapshot.scenarioSnapshot?.id).toBe('frozen')
  })

  it('keeps the snapshot unchanged when the live scenario value moves', () => {
    const atStart = scenario('drifting', 8, 1)
    const config = resolveEffectiveConfig({
      scenario: atStart,
      preset: 'quick',
      followup: 'standard',
      scoringEnabled: true
    })
    const snapshot = createSnapshot({
      sessionId: 's2',
      workspaceId: 'w1',
      scenarioId: 'drifting',
      scenarioSnapshot: atStart,
      effectiveConfig: config,
      preset: 'quick',
      followupLevel: 'standard',
      withVoice: false
    })

    const later = scenario('drifting', 20, 5)
    expect(later.config).not.toEqual(atStart.config)
    expect(snapshot.plannedTurns).toBe(8)
    expect(snapshot.effectiveConfig.question_count).toBe(8)
    expect(snapshot.effectiveConfig.follow_up_depth).toBe(1)
  })
})
