import { describe, expect, it } from 'vitest'
import {
  resolveEffectiveConfig,
  readScenarioConfig,
  PRESET_MULTIPLIER,
  FOLLOWUP_DEPTH_OFFSET,
  FALLBACK_QUESTION_COUNT
} from '../../src/shared/interview-config'
import type { ScenarioSnapshot } from '../../src/shared/interview-config'

function scenario(config: Record<string, unknown>): ScenarioSnapshot {
  return {
    id: 's1',
    name: '后端',
    version: '1.0.0',
    config,
    capturedAt: '2026-12-01T00:00:00+08:00'
  }
}

describe('scenario config reading', () => {
  it('returns an empty config when there is no scenario', () => {
    expect(readScenarioConfig(null)).toEqual({})
  })

  it('ignores a missing interview_config block', () => {
    expect(readScenarioConfig(scenario({}))).toEqual({})
  })

  it('rejects non-positive counts instead of accepting them', () => {
    const cfg = readScenarioConfig(
      scenario({ interview_config: { question_count: 0, duration_minutes: -5 } })
    )
    expect(cfg.question_count).toBeUndefined()
    expect(cfg.duration_minutes).toBeUndefined()
  })

  it('accepts zero follow up depth as a real value', () => {
    const cfg = readScenarioConfig(scenario({ interview_config: { follow_up_depth: 0 } }))
    expect(cfg.follow_up_depth).toBe(0)
  })

  it('keeps only non-empty string rules', () => {
    const cfg = readScenarioConfig(
      scenario({ interview_config: { follow_up_rules: ['追问指标', '', '  ', 42] } })
    )
    expect(cfg.follow_up_rules).toEqual(['追问指标'])
  })
})

describe('effective config resolution', () => {
  it('uses the scenario value as the quick baseline', () => {
    const cfg = resolveEffectiveConfig({
      scenario: scenario({ interview_config: { question_count: 6, duration_minutes: 12 } }),
      preset: 'quick',
      followup: 'standard',
      scoringEnabled: true
    })
    expect(cfg.question_count).toBe(6)
    expect(cfg.duration_minutes).toBe(12)
    expect(cfg.preset).toBe('quick')
    expect(cfg.scoring_enabled).toBe(true)
  })

  it('expands for the standard preset instead of hardcoding 15', () => {
    const six = resolveEffectiveConfig({
      scenario: scenario({ interview_config: { question_count: 6, duration_minutes: 12 } }),
      preset: 'standard',
      followup: 'standard',
      scoringEnabled: true
    })
    expect(six.question_count).toBe(Math.round(6 * PRESET_MULTIPLIER.standard))
    expect(six.duration_minutes).toBe(Math.round(12 * PRESET_MULTIPLIER.standard))
  })

  it('shifts follow up depth by the level offset', () => {
    const base = {
      scenario: scenario({ interview_config: { follow_up_depth: 2 } }),
      preset: 'quick' as const,
      scoringEnabled: false
    }
    expect(resolveEffectiveConfig({ ...base, followup: 'gentle' }).follow_up_depth).toBe(
      Math.max(0, 2 + FOLLOWUP_DEPTH_OFFSET.gentle)
    )
    expect(resolveEffectiveConfig({ ...base, followup: 'standard' }).follow_up_depth).toBe(2)
    expect(resolveEffectiveConfig({ ...base, followup: 'pressure' }).follow_up_depth).toBe(
      2 + FOLLOWUP_DEPTH_OFFSET.pressure
    )
  })

  it('never goes below zero follow up depth', () => {
    const cfg = resolveEffectiveConfig({
      scenario: scenario({ interview_config: { follow_up_depth: 0 } }),
      preset: 'quick',
      followup: 'gentle',
      scoringEnabled: false
    })
    expect(cfg.follow_up_depth).toBe(0)
  })

  it('falls back to defaults when the scenario has no config', () => {
    const cfg = resolveEffectiveConfig({
      scenario: null,
      preset: 'quick',
      followup: 'standard',
      scoringEnabled: false
    })
    expect(cfg.question_count).toBe(FALLBACK_QUESTION_COUNT)
  })

  it('carries the scoring switch into the effective config', () => {
    const cfg = resolveEffectiveConfig({
      scenario: scenario({ interview_config: {} }),
      preset: 'quick',
      followup: 'standard',
      scoringEnabled: false
    })
    expect(cfg.scoring_enabled).toBe(false)
  })

  it('is deterministic for the same inputs', () => {
    const args = {
      scenario: scenario({ interview_config: { question_count: 7 } }),
      preset: 'standard' as const,
      followup: 'pressure' as const,
      scoringEnabled: true
    }
    expect(resolveEffectiveConfig(args)).toEqual(resolveEffectiveConfig(args))
  })
})
