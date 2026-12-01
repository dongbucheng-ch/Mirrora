import { describe, expect, it } from 'vitest'
import {
  buildPayloadFromSnapshot,
  scenarioSnapshotForReport,
  defaultScoringDimensions
} from '../../src/main/interview/report-source'
import type { SessionSnapshot } from '../../src/main/interview/types'
import { resolveEffectiveConfig } from '../../src/shared/interview-config'
import { deriveQuota } from '../../src/main/interview/phase-quota'

function snapshot(over: Partial<SessionSnapshot> = {}): SessionSnapshot {
  const scenario = {
    id: 'sc-1',
    name: '后端',
    version: '1.0.0',
    config: { interview_config: { question_count: 6 } },
    capturedAt: '2026-12-01T00:00:00+08:00'
  }
  const effectiveConfig = resolveEffectiveConfig({
    scenario,
    preset: 'quick',
    followup: 'standard',
    scoringEnabled: true
  })
  return {
    sessionId: 's1',
    profileId: 'w1',
    workspaceId: 'w1',
    scenarioId: 'sc-1',
    scenarioSnapshot: scenario,
    effectiveConfig,
    state: 'finished',
    phase: 'closing',
    preset: 'quick',
    followupLevel: 'standard',
    withVoice: false,
    plannedTurns: 6,
    phaseQuota: deriveQuota(6),
    turns: [
      {
        id: 't1',
        sessionId: 's1',
        idx: 1,
        phase: 'intro',
        question: '介绍一下自己',
        questionSources: [],
        answer: '我是后端工程师',
        answerDisplay: '我是后端工程师',
        answerSource: 'voice',
        followupDepth: 0,
        skipped: false
      }
    ],
    currentTurnId: null,
    scores: [
      {
        turnId: 't1',
        qaHit: false,
        dimensions: [
          {
            dimension: 'technical_depth',
            score: 80,
            comment: '扎实',
            evidence: [{ quote: '后端工程师', source: 'candidate', sourceRef: 'candidate' }]
          }
        ]
      }
    ],
    phaseUsed: { intro: 1, resume_deep: 0, jd_skill: 0, behavior: 0, closing: 0 },
    consecutiveFollowups: 0,
    ...over
  }
}

describe('report source from snapshot', () => {
  it('reports the scenario id and version that were captured', () => {
    expect(scenarioSnapshotForReport(snapshot())).toEqual({
      schemaVersion: '1',
      scenarioId: 'sc-1',
      version: '1.0.0'
    })
  })

  it('falls back to placeholder identity when no scenario was bound', () => {
    const s = snapshot({ scenarioSnapshot: null, scenarioId: null })
    expect(scenarioSnapshotForReport(s)).toMatchObject({ scenarioId: 'none', version: '0' })
  })

  it('builds a payload from the frozen snapshot rather than live state', () => {
    const payload = buildPayloadFromSnapshot({
      snapshot: snapshot(),
      intents: [],
      partial: false,
      generatedAt: '2026-12-02T00:00:00+08:00'
    })
    expect(payload.sessionId).toBe('s1')
    expect(payload.scenarioSnapshot.scenarioId).toBe('sc-1')
    expect(payload.turns).toHaveLength(1)
    expect(payload.overallAvailable).toBe(true)
  })

  it('marks a payload partial when some turns are unanswered', () => {
    const s = snapshot()
    const payload = buildPayloadFromSnapshot({
      snapshot: s,
      intents: [],
      partial: s.turns.some((t) => !t.answer),
      generatedAt: '2026-12-02T00:00:00+08:00'
    })
    expect(payload.partial).toBe(false)

    const unanswered = buildPayloadFromSnapshot({
      snapshot: snapshot({ turns: [{ ...s.turns[0], answer: undefined }] }),
      intents: [],
      partial: true,
      generatedAt: '2026-12-02T00:00:00+08:00'
    })
    expect(unanswered.partial).toBe(true)
  })

  it('exposes a single default dimension set', () => {
    const dims = defaultScoringDimensions()
    const total = dims.reduce((sum, d) => sum + d.weight, 0)
    expect(Math.round(total * 100)).toBe(100)
  })
})
