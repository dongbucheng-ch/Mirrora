import { describe, expect, it } from 'vitest'
import {
  groupTurns,
  isLegacyState,
  isTerminal,
  listStateFor,
  scoresByTurn,
  sortByUpdated,
  stateLabel,
  toSummary
} from '../../src/renderer/src/lib/sessionList'
import type { SessionSummaryView } from '../../src/renderer/src/lib/sessionList'
import type { SessionRecord, SessionScoreRecord, SessionTurnRecord } from '../../src/shared/engine'

function record(over: Partial<SessionRecord> = {}): SessionRecord {
  return {
    id: 's1',
    profileId: 'p1',
    workspaceId: null,
    state: 'finished',
    phase: 'closing',
    preset: 'quick',
    followupLevel: 'standard',
    plannedTurns: 8,
    totalScore: 78,
    reportStatus: 'ready',
    reportError: null,
    createdAt: '2026-12-01T10:00:00+08:00',
    updatedAt: '2026-12-01T11:00:00+08:00',
    ...over
  }
}

function turn(over: Partial<SessionTurnRecord> = {}): SessionTurnRecord {
  return {
    id: 't1',
    idx: 1,
    questionNo: 1,
    phase: 'intro',
    question: '介绍一下自己',
    answer: '我是后端工程师',
    answerDisplay: '我是后端工程师',
    followupDepth: 0,
    skipped: false,
    ...over
  }
}

function summary(over: Partial<SessionSummaryView> = {}): SessionSummaryView {
  return {
    id: 's1',
    state: 'finished',
    phase: 'closing',
    preset: 'quick',
    followupLevel: 'standard',
    plannedTurns: 8,
    totalScore: 78,
    createdAt: '2026-12-01T10:00:00+08:00',
    updatedAt: '2026-12-01T11:00:00+08:00',
    answeredTurns: 8,
    hasReport: true,
    ...over
  }
}

describe('terminal and legacy states', () => {
  it('treats the four end states as terminal', () => {
    for (const s of ['finished', 'closed', 'interrupted', 'failed']) {
      expect(isTerminal(s)).toBe(true)
    }
  })

  it('does not treat an in-flight state as terminal', () => {
    expect(isTerminal('asking')).toBe(false)
  })

  it('flags the historical aborted state', () => {
    expect(isLegacyState('aborted')).toBe(true)
    expect(isLegacyState('finished')).toBe(false)
  })

  it('labels every state the user can meet', () => {
    expect(stateLabel('finished')).toBe('已完成')
    expect(stateLabel('closed')).toBe('已关闭')
    expect(stateLabel('interrupted')).toBe('意外中断')
    expect(stateLabel('aborted')).toContain('历史')
  })
})

describe('summary construction', () => {
  it('counts answered turns', () => {
    const s = toSummary(record(), [turn(), turn({ id: 't2', answer: null })], true)
    expect(s.answeredTurns).toBe(1)
  })

  it('carries the report flag', () => {
    expect(toSummary(record(), [], false).hasReport).toBe(false)
  })
})

describe('ordering', () => {
  it('sorts newest first', () => {
    const list = sortByUpdated([
      summary({ id: 'old', updatedAt: '2026-12-01T09:00:00+08:00' }),
      summary({ id: 'new', updatedAt: '2026-12-01T12:00:00+08:00' })
    ])
    expect(list.map((s) => s.id)).toEqual(['new', 'old'])
  })

  it('breaks ties by id so the order is stable', () => {
    const list = sortByUpdated([
      summary({ id: 'b', updatedAt: 'same' }),
      summary({ id: 'a', updatedAt: 'same' })
    ])
    expect(list.map((s) => s.id)).toEqual(['a', 'b'])
  })
})

describe('list state', () => {
  it('reports empty with a readable hint', () => {
    const s = listStateFor([])
    expect(s.phase).toBe('empty')
    expect(s.message).toContain('还没有面试记录')
  })

  it('reports ready when rows exist', () => {
    expect(listStateFor([summary()]).phase).toBe('ready')
  })
})

describe('detail shaping', () => {
  it('groups scores by turn', () => {
    const scores: SessionScoreRecord[] = [
      { turnId: 't1', dimension: 'a', score: 80, comment: '', evidence: [], invalid: false },
      { turnId: 't1', dimension: 'b', score: 70, comment: '', evidence: [], invalid: true }
    ]
    expect(scoresByTurn(scores).t1).toHaveLength(2)
  })

  it('keeps follow-up depth visible', () => {
    const turns = groupTurns([turn(), turn({ id: 't2', idx: 2, followupDepth: 1 })])
    expect(turns.map((t) => t.followupDepth)).toEqual([0, 1])
  })

  it('falls back to the raw answer when no display text exists', () => {
    const t = groupTurns([turn({ answerDisplay: null })])[0]
    expect(t.answerDisplay).toBe('我是后端工程师')
  })
})
