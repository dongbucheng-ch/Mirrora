/**
 * 评分 —— LLM 打分 + 证据校验。
 *
 * ── 这一环为什么最复杂 ──────────────────────────────────────
 *   docs/05 §7 说证据校验是「整个产品最关键的约束」。
 *   模型很爱编引用（差一个逗号、改写半句话、把两处拼一起），
 *   所以每一条 evidence 都要拿去 Python 的 evidence.validate 过一遍，
 *   不合格的维度直接作废（score 置 0，comment 改写）。
 *
 * ── 为什么要重试一次 ────────────────────────────────────────
 *   docs/05 §7 的降级链：
 *     全部维度作废 → 重试 1 次（提示词追加"必须逐字引用"）
 *     → 再失败则该题 scoringFailed
 *   重试的意义在于：第一次失败往往是因为模型没意识到"逐字"的要求，
 *   明确提示一次通常就能过。
 */
import type { LlmConfig } from '../llm/deepseek'
import { chat, parseJson } from '../llm/deepseek'
import { scoreTurn, type ScoreBaseline } from '../llm/prompts'
import type { DimensionScore, Turn, TurnScore } from './types'

/** 模型返回的评分结构（docs/06 §6） */
interface RawScoreResult {
  dimensions?: {
    dimension?: string
    score?: number
    comment?: string
    evidence?: { quote?: string; source?: string; sourceRef?: string }[]
  }[]
  keyPoints?: { point?: string; hit?: boolean }[]
  oneLine?: string
}

const VALID_DIMENSIONS = new Set(['accuracy', 'structure', 'jd_fit', 'conciseness'])
const VALID_SOURCES = new Set(['candidate', 'qa', 'jd', 'resume'])

/**
 * 把模型输出规整成内部结构。
 *
 * 为什么要规整而不是直接用：
 *   模型会写出 score: "3.5"（字符串）、dimension: "Accuracy"（大小写）、
 *   甚至多给一个不存在的维度。这些都要在进入证据校验之前修掉，
 *   否则 Python 侧会因为 source 非法而把整条证据丢掉，
 *   而我们本来可以救回来。
 */
function normalize(raw: RawScoreResult): DimensionScore[] {
  const out: DimensionScore[] = []

  for (const d of raw.dimensions ?? []) {
    const dim = (d.dimension ?? '').toLowerCase().trim()
    if (!VALID_DIMENSIONS.has(dim)) continue

    const score = typeof d.score === 'number' ? d.score : Number(d.score ?? 0)
    const clamped = Number.isFinite(score) ? Math.max(0, Math.min(5, score)) : 0

    const evidence = (d.evidence ?? [])
      .map((e) => ({
        quote: String(e.quote ?? '').trim(),
        source: String(e.source ?? '')
          .toLowerCase()
          .trim(),
        sourceRef: String(e.sourceRef ?? '').trim()
      }))
      .filter((e) => e.quote && VALID_SOURCES.has(e.source))
      .map((e) => ({ ...e, source: e.source as DimensionScore['evidence'][number]['source'] }))

    out.push({
      dimension: dim as DimensionScore['dimension'],
      score: clamped,
      comment: String(d.comment ?? '').slice(0, 60),
      evidence
    })
  }

  return out
}

/**
 * 对单题打分。
 *
 * @returns 已过证据校验的 TurnScore；LLM 调用失败返回 null（调用方应重试或标记失败）
 */
export async function scoreOneTurn(args: {
  cfg: LlmConfig
  turn: Turn
  baseline: ScoreBaseline
  /** 证据校验函数。由 runner 注入（它持有引擎客户端）*/
  validateEvidence: (input: {
    answer: string
    dimensions: DimensionScore[]
    baseChunks: { id: string; text: string }[]
    qaAnswer?: string | null
  }) => Promise<{
    dimensions: (DimensionScore & { invalid?: boolean })[]
    dropped: { quote: string; reason: string }[]
    turnFailed: boolean
  }>
}): Promise<TurnScore | null> {
  const answer = args.turn.answer ?? ''
  if (!answer.trim()) {
    // 跳过的题不打分
    return {
      turnId: args.turn.id,
      dimensions: [],
      qaHit: !!args.baseline.qaAnswer,
      scoringFailed: true
    }
  }

  // 第一次尝试
  let result = await attemptScore(args, answer, false)
  if (!result) return null

  let validated = await args.validateEvidence({
    answer,
    dimensions: result.dimensions,
    baseChunks: args.baseline.baseChunks,
    qaAnswer: args.baseline.qaAnswer ?? null
  })

  // 全部作废 → 重试 1 次，追加"必须逐字引用"
  if (validated.turnFailed) {
    console.warn('[score] 证据全部作废，重试一次')
    const retry = await attemptScore(args, answer, true)
    if (retry) {
      const retryValidated = await args.validateEvidence({
        answer,
        dimensions: retry.dimensions,
        baseChunks: args.baseline.baseChunks,
        qaAnswer: args.baseline.qaAnswer ?? null
      })
      if (!retryValidated.turnFailed) {
        validated = retryValidated
        result = retry
      }
    }
  }

  return {
    turnId: args.turn.id,
    dimensions: validated.dimensions,
    keyPoints: result.keyPoints,
    qaHit: !!args.baseline.qaAnswer,
    // turnFailed 是「accuracy 与 structure 都无效」
    // → 整题 scoring_failed，不计入总分但出现在报告里（docs/05 §7 第 5 条）
    scoringFailed: validated.turnFailed
  }
}

async function attemptScore(
  args: Parameters<typeof scoreOneTurn>[0],
  answer: string,
  isRetry: boolean
): Promise<{ dimensions: DimensionScore[]; keyPoints?: { point: string; hit: boolean }[] } | null> {
  const prompt = scoreTurn({
    question: args.turn.question,
    answer,
    baseline: args.baseline
  })

  const retrySuffix = isRetry
    ? '\n\n上一次输出未通过证据校验：引用的原文在候选人回答或资料里找不到。这次必须逐字引用原文，不得改写、不得拼接。'
    : ''

  try {
    const __t = Date.now()
    /*
     * thinking 必须是 'high'。
     *
     * 实测反证（3 题样本）：
     *   high → 6636 / 6066 / 5042 / 3508 ms
     *   low  → 13009 / 10075 / 7433 ms        ← 慢了近 2 倍！
     *
     * 原先假设"逐字引用是检索匹配、不需要推理"，错了。
     * 降档后反而更慢，且证据校验更容易失败（触发重试会更慢）。
     * 这个参数不要再动。
     */
    // thinking 用 cfg 里的（由 settings 的 thinkingScore 决定），
    // 这里不硬编码 —— 硬编码会让设置页的选项失效。
    const res = await chat({ ...args.cfg, jsonMode: true }, [
      {
        role: 'system',
        content:
          '你是严格但公正的面试评分员。你只依据给定材料评分，任何判断都必须能被引用支撑。' +
          '只输出 JSON。'
      },
      { role: 'user', content: prompt + retrySuffix }
    ])

    console.log('[T]   评分 LLM ' + (Date.now() - __t) + 'ms' + (isRetry ? '（重试）' : ''))
    const raw = parseJson<RawScoreResult>(res.content)

    return {
      dimensions: normalize(raw),
      keyPoints: (raw.keyPoints ?? [])
        .map((k) => ({ point: String(k.point ?? '').trim(), hit: !!k.hit }))
        .filter((k) => k.point)
    }
  } catch (err) {
    console.warn('[score] LLM 调用或解析失败', (err as Error).message)
    return null
  }
}
