import type { SessionRecord, SessionScoreRecord, SessionTurnRecord } from '../../../shared/engine'
import type { AsyncState } from './asyncState'
import { empty, failed, loading, ready } from './asyncState'

export interface SessionSummaryView {
  id: string
  state: string
  phase: string
  preset: string
  followupLevel: string
  plannedTurns: number
  totalScore: number | null
  createdAt: string
  updatedAt: string
  answeredTurns: number
  hasReport: boolean
}

const TERMINAL_STATES = new Set(['finished', 'closed', 'interrupted', 'failed'])

export function isTerminal(state: string): boolean {
  return TERMINAL_STATES.has(state)
}

export function isLegacyState(state: string): boolean {
  return !TERMINAL_STATES.has(state) && state === 'aborted'
}

export function stateLabel(state: string): string {
  switch (state) {
    case 'finished':
      return '已完成'
    case 'closed':
      return '已关闭'
    case 'interrupted':
      return '意外中断'
    case 'failed':
      return '失败'
    case 'aborted':
      return '历史：已中止'
    case 'asking':
      return '进行中'
    case 'listening':
      return '进行中'
    case 'preparing':
      return '准备中'
    default:
      return state
  }
}

export function toSummary(
  session: SessionRecord,
  turns: SessionTurnRecord[],
  hasReport: boolean
): SessionSummaryView {
  return {
    id: session.id,
    state: session.state,
    phase: session.phase,
    preset: session.preset,
    followupLevel: session.followupLevel,
    plannedTurns: session.plannedTurns,
    totalScore: session.totalScore,
    createdAt: session.createdAt,
    updatedAt: session.updatedAt,
    answeredTurns: turns.filter((t) => Boolean(t.answer)).length,
    hasReport
  }
}

export function sortByUpdated(sessions: SessionSummaryView[]): SessionSummaryView[] {
  return [...sessions].sort((a, b) => {
    if (a.updatedAt === b.updatedAt) return a.id < b.id ? -1 : 1
    return a.updatedAt < b.updatedAt ? 1 : -1
  })
}

export function listStateFor(sessions: SessionSummaryView[]): AsyncState {
  return sessions.length === 0 ? empty('还没有面试记录。完成一场面试后会出现在这里。') : ready()
}

export function loadFailedState(message: string): AsyncState {
  return failed(message)
}

export function loadingState(): AsyncState {
  return loading()
}

export interface TurnView {
  id: string
  idx: number
  questionNo: number
  phase: string
  question: string
  answer: string
  answerDisplay: string
  followupDepth: number
}

export interface ScoreView {
  dimension: string
  score: number
  comment: string
  invalid: boolean
}

export function scoresByTurn(scores: SessionScoreRecord[]): Record<string, ScoreView[]> {
  const out: Record<string, ScoreView[]> = {}
  for (const s of scores) {
    const list = out[s.turnId] ?? (out[s.turnId] = [])
    list.push({
      dimension: s.dimension,
      score: s.score,
      comment: s.comment,
      invalid: s.invalid
    })
  }
  return out
}

export function groupTurns(turns: SessionTurnRecord[]): TurnView[] {
  return turns.map((t) => ({
    id: t.id,
    idx: t.idx,
    questionNo: t.questionNo,
    phase: t.phase,
    question: t.question,
    answer: t.answer ?? '',
    answerDisplay: t.answerDisplay ?? t.answer ?? '',
    followupDepth: t.followupDepth
  }))
}
