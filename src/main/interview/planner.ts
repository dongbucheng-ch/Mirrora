/**
 * 选题与追问策略 —— 全是纯函数。
 *
 * 为什么单独一个文件：
 *   这两个决策是「产品判断」，不是「技术实现」。
 *   把它们和状态机分开，改追问强度时不用碰迁移逻辑，
 *   也方便对照 docs/04 §5 的七条判定顺序逐条验证。
 */
import type { FollowupLevel, Phase, Preset, Turn, TurnScore } from './types'

/** 各预设的阶段配额（docs/04 §4），总数必须等于 plannedTurns */
export const SEGMENT_QUOTA: Record<Preset, Record<Phase, number>> = {
  quick: { intro: 1, resume_deep: 3, jd_skill: 2, behavior: 1, closing: 1 }, // 8
  standard: { intro: 1, resume_deep: 5, jd_skill: 5, behavior: 3, closing: 1 } // 15
}

/** 追问策略三档（docs/04 §5） */
export const FOLLOWUP_POLICY: Record<
  FollowupLevel,
  {
    maxDepth: number
    minScoreToSkipFollow: number
    triggerOnVague: boolean
  }
> = {
  gentle: { maxDepth: 0, minScoreToSkipFollow: 0, triggerOnVague: false },
  standard: { maxDepth: 1, minScoreToSkipFollow: 3.5, triggerOnVague: true },
  pressure: { maxDepth: 3, minScoreToSkipFollow: 5.0, triggerOnVague: true }
}

/** 含这些词说明回答不够具体，值得追问 */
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

/** 出现这些词说明给了数字，但可能缺对比基准 */
const METRIC_PATTERN = /\d+(?:\.\d+)?\s*(?:%|ms|s|万|亿|倍|qps|tps|次)/i

/** 含这些说明给了对比基准，不必再追"和什么比" */
const BASELINE_PATTERN = /(?:从|由).{1,12}(?:到|至|降|升|提升|下降)|相比|对比|基线|之前是/

/**
 * 按配额推进 phase（docs/04 §4）。
 *
 * 规则：某个 phase 配额用完就往下走，不回退。
 * 追问不计入配额（追问属于当前题的延伸）。
 */
export function nextPhase(preset: Preset, phaseUsed: Record<Phase, number>): Phase {
  const quota = SEGMENT_QUOTA[preset]
  const order: Phase[] = ['intro', 'resume_deep', 'jd_skill', 'behavior', 'closing']

  for (const p of order) {
    if ((phaseUsed[p] ?? 0) < quota[p]) return p
  }
  // 全部用完 → 停在 closing（最后一轮）
  return 'closing'
}

/**
 * 计算该阶段的计划轮数（用于界面显示 "1/8"）。
 */
export function plannedTurnsOf(preset: Preset): number {
  const q = SEGMENT_QUOTA[preset]
  return Object.values(q).reduce((a, b) => a + b, 0)
}

/** 平均分。无有效维度时返回 0。 */
function averageScore(score: TurnScore): number {
  const valid = score.dimensions.filter((d) => !d.invalid)
  if (!valid.length) return 0
  return valid.reduce((s, d) => s + d.score, 0) / valid.length
}

export interface FollowupDecision {
  shouldFollowup: boolean
  /** 追问的原因（用于日志与调试，不进用户视野） */
  reason:
    | 'ok'
    | 'maxDepth'
    | 'scoredWell'
    | 'vague'
    | 'noBaseline'
    | 'tooShort'
    | 'lowScore'
    | 'consecutiveCircuit'
  /** 追问时给 LLM 的提示，非追问时为空 */
  hint: string
}

/**
 * 是否该追问（docs/04 §5，短路判定）。
 *
 * 顺序不能改 —— 上面的规则优先级更高。
 * 例如"答得很好但用了含糊词"，应该判 scoredWell（不追），而不是 vague。
 */
export function decideFollowup(args: {
  turn: Turn
  /**
   * 评分结果。传 null 表示"还没评分"——只跑不依赖分数的规则。
   *
   * ── 为什么要支持 null（这是本次架构调整的核心）────────────
   *   评分要 5-10 秒（实测），而它挡在"出下一题"前面，
   *   导致每轮对话要等 7-11 秒。
   *
   *   但七条追问规则里只有两条需要评分（规则 2 / 6）。
   *   实测 7 次决策中这两条命中 0 次 —— 全是规则 1/5 决定的。
   *
   *   所以改成：先用规则决定，评分异步跑，结果只进报告。
   */
  score: TurnScore | null
  level: FollowupLevel
  consecutiveFollowups: number
}): FollowupDecision {
  const { turn, score, level, consecutiveFollowups } = args
  const policy = FOLLOWUP_POLICY[level]

  // 1. 深度到顶
  if (turn.followupDepth >= policy.maxDepth) {
    return { shouldFollowup: false, reason: 'maxDepth', hint: '' }
  }

  // 压力档熔断：连续 2 题都追问过，第 3 题放过（防止用户崩溃退出）
  if (level === 'pressure' && consecutiveFollowups >= 2) {
    return { shouldFollowup: false, reason: 'consecutiveCircuit', hint: '' }
  }

  // 没评分 → 跳过依赖分数的规则 2 和 6
  const avg = score ? averageScore(score) : null

  // 2. 答得够好就别烦人（需要评分）
  if (avg !== null && avg >= policy.minScoreToSkipFollow) {
    return { shouldFollowup: false, reason: 'scoredWell', hint: '' }
  }

  const answer = turn.answer ?? ''

  // 3. 含糊词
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

  // 4. 有数字但缺对比基准
  if (METRIC_PATTERN.test(answer) && !BASELINE_PATTERN.test(answer)) {
    return {
      shouldFollowup: true,
      reason: 'noBaseline',
      hint: '候选人给了数字但没说对比基准。请追问：这个数字是和什么比？怎么测出来的？'
    }
  }

  // 5. 太短
  if (answer.trim().length > 0 && answer.trim().length < 40) {
    return {
      shouldFollowup: true,
      reason: 'tooShort',
      hint: '回答过短。请追问：能展开说说吗？'
    }
  }

  // 6. 分数太低（需要评分）
  if (avg !== null && avg > 0 && avg < 2.5) {
    return {
      shouldFollowup: true,
      reason: 'lowScore',
      hint: '这题分数偏低。请换一个角度就同一知识点再问一次，不要原样重复。'
    }
  }

  // 7. 其余不追
  return { shouldFollowup: false, reason: 'ok', hint: '' }
}

/**
 * 该会话是否已经答满计划轮数。
 *
 * 只数"原题"（followupDepth === 0），追问不计入配额。
 */
export function isQuotaFull(turns: Turn[], plannedTurns: number): boolean {
  const baseTurns = turns.filter((t) => t.followupDepth === 0)
  return baseTurns.length >= plannedTurns
}
