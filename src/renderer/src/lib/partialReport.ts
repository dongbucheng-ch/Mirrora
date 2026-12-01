import type { SessionSummaryView } from './sessionList'
import type { SessionTurnRecord } from '../../../shared/engine'

export interface PartialReportGate {
  allowed: boolean
  reason: string | null
  answeredCount: number
  totalCount: number
}

export function evaluatePartialReport(input: {
  summary: SessionSummaryView
  turns: SessionTurnRecord[]
  scoringEnabled: boolean
  alreadyHasReport: boolean
}): PartialReportGate {
  const answered = input.turns.filter((t) => Boolean(t.answer && t.answer.trim()))
  const main = input.turns.filter((t) => t.followupDepth === 0)
  const base = {
    answeredCount: answered.length,
    totalCount: main.length
  }

  if (input.alreadyHasReport) {
    return { allowed: false, reason: '这场面试已经有报告了', ...base }
  }
  if (!input.scoringEnabled) {
    return { allowed: false, reason: '这场面试没有开启评分，不生成分数', ...base }
  }
  if (answered.length === 0) {
    return { allowed: false, reason: '还没有任何回答，无法分析', ...base }
  }
  if (!isTerminalState(input.summary.state)) {
    return { allowed: false, reason: '面试还在进行中，结束后才能生成', ...base }
  }
  return { allowed: true, reason: null, ...base }
}

function isTerminalState(state: string): boolean {
  return state === 'finished' || state === 'closed' || state === 'interrupted' || state === 'failed'
}

export function partialBadge(answeredCount: number, totalCount: number): string {
  return `阶段性报告 · 分析 ${answeredCount} 题 / 共 ${totalCount} 题`
}
