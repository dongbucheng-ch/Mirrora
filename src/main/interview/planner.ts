import type { FollowupLevel, Phase, Turn, TurnScore } from './types'
import { PHASE_ORDER, type PhaseQuota } from './phase-quota'

export const FOLLOWUP_POLICY: Record<
  FollowupLevel,
  {
    minScoreToSkipFollow: number
    triggerOnVague: boolean
  }
> = {
  gentle: { minScoreToSkipFollow: 0, triggerOnVague: false },
  standard: { minScoreToSkipFollow: 3.5, triggerOnVague: true },
  pressure: { minScoreToSkipFollow: 5.0, triggerOnVague: true }
}

const VAGUE_PATTERNS = [
  '大概',
  '应该',
  '差不多',
  '可能',
  '优化了不少',
  '提升明显',
  '效果好',
  '还行',
  '挺好的',
  '比较多',
  '比较高'
]

const METRIC_PATTERN = /\d+(?:\.\d+)?\s*(?:%|ms|s|万|亿|倍|qps|tps|次)/i

const BASELINE_PATTERN = /(?:从|由).{1,12}(?:到|至|降|升|提升|下降)|相比|对比|基线|之前是/

export function nextPhase(quota: PhaseQuota, phaseUsed: Record<Phase, number>): Phase {
  for (const phase of PHASE_ORDER) {
    if ((phaseUsed[phase] ?? 0) < quota[phase]) return phase
  }
  return 'closing'
}

function averageScore(score: TurnScore): number {
  const valid = score.dimensions.filter((d) => !d.invalid)
  if (!valid.length) return 0
  return valid.reduce((s, d) => s + d.score, 0) / valid.length
}

export interface FollowupDecision {
  shouldFollowup: boolean
  reason:
    | 'ok'
    | 'maxDepth'
    | 'scoredWell'
    | 'vague'
    | 'noBaseline'
    | 'tooShort'
    | 'lowScore'
    | 'consecutiveCircuit'
  hint: string
}

export function decideFollowup(args: {
  turn: Turn
  score: TurnScore | null
  level: FollowupLevel
  maxDepth: number
  consecutiveFollowups: number
}): FollowupDecision {
  const { turn, score, level, consecutiveFollowups, maxDepth } = args
  const policy = FOLLOWUP_POLICY[level]

  if (turn.followupDepth >= maxDepth) {
    return { shouldFollowup: false, reason: 'maxDepth', hint: '' }
  }

  if (level === 'pressure' && consecutiveFollowups >= 2) {
    return { shouldFollowup: false, reason: 'consecutiveCircuit', hint: '' }
  }

  const avg = score ? averageScore(score) : null

  if (avg !== null && avg >= policy.minScoreToSkipFollow) {
    return { shouldFollowup: false, reason: 'scoredWell', hint: '' }
  }

  const answer = turn.answer ?? ''

  if (policy.triggerOnVague) {
    const hit = VAGUE_PATTERNS.find((w) => answer.includes(w))
    if (hit) {
      return {
        shouldFollowup: true,
        reason: 'vague',
        hint: `候选人说「${hit}」但没有给具体指标。请追问：具体是哪个指标，从多少到多少？`
      }
    }
  }

  if (METRIC_PATTERN.test(answer) && !BASELINE_PATTERN.test(answer)) {
    return {
      shouldFollowup: true,
      reason: 'noBaseline',
      hint: '候选人给了数字但没说对比基准。请追问：这个数字是和什么比？怎么测出来的？'
    }
  }

  if (answer.trim().length > 0 && answer.trim().length < 40) {
    return {
      shouldFollowup: true,
      reason: 'tooShort',
      hint: '回答过短。请追问：能展开说说吗？'
    }
  }

  if (avg !== null && avg > 0 && avg < 2.5) {
    return {
      shouldFollowup: true,
      reason: 'lowScore',
      hint: '这题分数偏低。请换一个角度就同一知识点再问一次，不要原样重复。'
    }
  }

  return { shouldFollowup: false, reason: 'ok', hint: '' }
}

export function isQuotaFull(turns: Turn[], plannedTurns: number): boolean {
  const baseTurns = turns.filter((t) => t.followupDepth === 0)
  return baseTurns.length >= plannedTurns
}
