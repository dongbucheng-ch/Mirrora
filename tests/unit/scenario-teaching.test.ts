import { describe, expect, it } from 'vitest'
import { readScenarioTeaching, effectiveConfigLabel } from '../../src/shared/interview-config'
import type { ScenarioSnapshot } from '../../src/shared/interview-config'

function scenario(config: Record<string, unknown>): ScenarioSnapshot {
  return {
    id: 's1',
    name: '后端',
    version: '1.0.0',
    config,
    capturedAt: '2026-12-02T00:00:00+08:00'
  }
}

describe('scenario teaching extraction', () => {
  it('returns empty teaching when there is no scenario', () => {
    const t = readScenarioTeaching(null)
    expect(t.objectives).toEqual([])
    expect(t.dimensions).toEqual([])
    expect(t.focusPhases).toEqual([])
  })

  it('reads objectives and dimensions from the scenario config', () => {
    const t = readScenarioTeaching(
      scenario({ objectives: ['考察分布式经验'], dimensions: ['technical_depth', 'communication'] })
    )
    expect(t.objectives).toEqual(['考察分布式经验'])
    expect(t.dimensions).toEqual(['technical_depth', 'communication'])
  })

  it('falls back to a default difficulty ladder', () => {
    expect(readScenarioTeaching(scenario({})).difficulties).toEqual(['easy', 'medium', 'hard'])
  })

  it('respects an explicit difficulty list', () => {
    expect(
      readScenarioTeaching(scenario({ difficulties: ['hard', 'expert'] })).difficulties
    ).toEqual(['hard', 'expert'])
  })

  it('derives focus phases from objective keywords', () => {
    const t = readScenarioTeaching(scenario({ objectives: ['深挖项目经历', '考察沟通协作'] }))
    expect(t.focusPhases).toContain('resume_deep')
    expect(t.focusPhases).toContain('behavior')
  })

  it('ignores objectives without a recognised keyword', () => {
    const t = readScenarioTeaching(scenario({ objectives: ['随便聊聊'] }))
    expect(t.focusPhases).toEqual([])
  })
})

describe('effective config label', () => {
  it('names the scenario and its numbers', () => {
    const label = effectiveConfigLabel({
      preset: 'quick',
      followup: 'standard',
      question_count: 6,
      duration_minutes: 12,
      follow_up_depth: 2,
      follow_up_rules: [],
      scoring_enabled: true,
      scenario_id: 's1',
      scenario_name: '后端',
      scenario_version: '1.0.0'
    })
    expect(label).toContain('后端 v1.0.0')
    expect(label).toContain('6 题')
    expect(label).toContain('评分开启')
  })

  it('says so when nothing is bound', () => {
    const label = effectiveConfigLabel({
      preset: 'quick',
      followup: 'standard',
      question_count: 8,
      duration_minutes: 15,
      follow_up_depth: 1,
      follow_up_rules: [],
      scoring_enabled: false,
      scenario_id: null,
      scenario_name: null,
      scenario_version: null
    })
    expect(label).toContain('未绑定场景')
    expect(label).toContain('不评分')
  })
})
