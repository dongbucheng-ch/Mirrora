import { describe, expect, it } from 'vitest'
import { evaluatePartialReport, partialBadge } from '../../src/renderer/src/lib/partialReport'
import type { SessionSummaryView } from '../../src/renderer/src/lib/sessionList'
import type { SessionTurnRecord } from '../../src/shared/engine'

function summary(over: Partial<SessionSummaryView> = {}): SessionSummaryView {
  return {
    id: 's1',
    state: 'closed',
    phase: 'closing',
    preset: 'quick',
    followupLevel: 'standard',
    plannedTurns: 8,
    totalScore: null,
    createdAt: '2026-12-02T00:00:00+08:00',
    updatedAt: '2026-12-02T01:00:00+08:00',
    answeredTurns: 3,
    hasReport: false,
    ...over
  }
}

function turn(id: string, answer: string | null, depth = 0): SessionTurnRecord {
  return {
    id,
    idx: 1,
    questionNo: 1,
    phase: 'intro',
    question: 'q',
    answer,
    answerDisplay: answer,
    followupDepth: depth,
    skipped: false
  }
}

describe('partial report gate', () => {
  it('allows a closed session with answers and scoring on', () => {
    const gate = evaluatePartialReport({
      summary: summary(),
      turns: [turn('t1', '答了'), turn('t2', null)],
      scoringEnabled: true,
      alreadyHasReport: false
    })
    expect(gate.allowed).toBe(true)
    expect(gate.answeredCount).toBe(1)
    expect(gate.totalCount).toBe(2)
  })

  it('refuses when scoring is off and says why', () => {
    const gate = evaluatePartialReport({
      summary: summary(),
      turns: [turn('t1', '答了')],
      scoringEnabled: false,
      alreadyHasReport: false
    })
    expect(gate.allowed).toBe(false)
    expect(gate.reason).toContain('没有开启评分')
  })

  it('refuses when nothing was answered', () => {
    const gate = evaluatePartialReport({
      summary: summary(),
      turns: [turn('t1', null)],
      scoringEnabled: true,
      alreadyHasReport: false
    })
    expect(gate.allowed).toBe(false)
    expect(gate.reason).toContain('还没有任何回答')
  })

  it('refuses while the interview is still running', () => {
    const gate = evaluatePartialReport({
      summary: summary({ state: 'asking' }),
      turns: [turn('t1', '答了')],
      scoringEnabled: true,
      alreadyHasReport: false
    })
    expect(gate.allowed).toBe(false)
    expect(gate.reason).toContain('还在进行中')
  })

  it('refuses when a report already exists so a full one cannot be faked later', () => {
    const gate = evaluatePartialReport({
      summary: summary({ hasReport: true }),
      turns: [turn('t1', '答了')],
      scoringEnabled: true,
      alreadyHasReport: true
    })
    expect(gate.allowed).toBe(false)
    expect(gate.reason).toContain('已经有报告')
  })

  it('counts only main questions in the total', () => {
    const gate = evaluatePartialReport({
      summary: summary(),
      turns: [turn('t1', 'a'), turn('t2', 'b', 1), turn('t3', 'c', 1)],
      scoringEnabled: true,
      alreadyHasReport: false
    })
    expect(gate.totalCount).toBe(1)
    expect(gate.answeredCount).toBe(3)
  })
})

describe('partial badge', () => {
  it('states how many questions were analysed out of how many', () => {
    expect(partialBadge(3, 8)).toBe('阶段性报告 · 分析 3 题 / 共 8 题')
  })
})
