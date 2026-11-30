import type { LlmConfig } from '../llm/deepseek'
import { chat, parseJson } from '../llm/deepseek'
import { scoreTurn, type ScoreBaseline } from '../llm/prompts'
import type { DimensionScore, Turn, TurnScore } from './types'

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

export async function scoreOneTurn(args: {
  cfg: LlmConfig
  turn: Turn
  baseline: ScoreBaseline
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
    return {
      turnId: args.turn.id,
      dimensions: [],
      qaHit: !!args.baseline.qaAnswer,
      scoringFailed: true
    }
  }

  let result = await attemptScore(args, answer, false)
  if (!result) return null

  let validated = await args.validateEvidence({
    answer,
    dimensions: result.dimensions,
    baseChunks: args.baseline.baseChunks,
    qaAnswer: args.baseline.qaAnswer ?? null
  })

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
