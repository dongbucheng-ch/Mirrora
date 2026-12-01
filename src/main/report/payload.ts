import type { ScoringDimension } from '../interview/scoring-v2'
import { overallScore } from '../interview/scoring-v2'
import { computeCoverage } from '../interview/coverage'
import type { CoverageReport } from '../interview/coverage'
import type { QuestionIntent } from '../interview/blueprint'
import type { DimensionScore, Turn } from '../interview/types'

export interface ReportEvidence {
  quote: string
  source: string
  sourceRef: string
  turnId: string
}

export interface ReportScore {
  dimensionId: string
  score: number
  comment: string
  valid: boolean
  evidence: ReportEvidence[]
}

export interface ReportTurn {
  turnId: string
  questionNo: number
  question: string
  answer: string
  answerDisplay: string
  followupDepth: number
  intentIds: string[]
  scores: ReportScore[]
}

export interface ReportDim {
  dimensionId: string
  name: string
  weight: number
  score: number
  comment: string
  valid: boolean
}

export interface ReportVersions {
  scoringRules: string
  engine: string
  prompt: string
  blueprint: string
  scenario: string
}

export interface ReportPayload {
  payloadVersion: number
  sessionId: string
  scenarioSnapshot: { schemaVersion: string; scenarioId: string; version: string }
  overall: number | null
  overallAvailable: boolean
  dims: ReportDim[]
  turns: ReportTurn[]
  coverage: CoverageReport
  versions: ReportVersions
  partial: boolean
  generatedAt: string
}

export interface ReportProjection {
  intentCoverage: number | null
  completionRate: number | null
  qaCoverage: number | null
  payloadVersion: number
  partial: boolean
  overallAvailable: boolean
}

const VERSION_KEYS: (keyof ReportVersions)[] = [
  'scoringRules',
  'engine',
  'prompt',
  'blueprint',
  'scenario'
]

function isRatio(value: unknown): boolean {
  return value === null || (typeof value === 'number' && value >= 0 && value <= 1)
}

function isCount(value: unknown): boolean {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0
}

export function validateReportPayload(value: unknown): { ok: boolean; reason?: string } {
  if (typeof value !== 'object' || value === null)
    return { ok: false, reason: 'payload 必须是对象' }
  const p = value as Partial<ReportPayload>

  if (typeof p.payloadVersion !== 'number') return { ok: false, reason: '缺少 payloadVersion' }
  if (typeof p.sessionId !== 'string' || !p.sessionId) {
    return { ok: false, reason: '缺少 sessionId' }
  }
  if (!p.scenarioSnapshot || typeof p.scenarioSnapshot !== 'object') {
    return { ok: false, reason: '缺少 scenarioSnapshot' }
  }
  if (typeof p.overallAvailable !== 'boolean') return { ok: false, reason: '缺少 overallAvailable' }
  if (p.overall !== null && typeof p.overall !== 'number') {
    return { ok: false, reason: 'overall 必须是数字或 null' }
  }

  if (!Array.isArray(p.dims)) return { ok: false, reason: 'dims 必须是数组' }
  for (const d of p.dims) {
    if (typeof d.dimensionId !== 'string' || typeof d.name !== 'string') {
      return { ok: false, reason: 'dims 条目缺少标识' }
    }
    if (typeof d.score !== 'number' || d.score < 0 || d.score > 100) {
      return { ok: false, reason: `dims 分数越界: ${d.dimensionId}` }
    }
    if (typeof d.valid !== 'boolean') return { ok: false, reason: 'dims 缺少 valid' }
  }

  if (!Array.isArray(p.turns)) return { ok: false, reason: 'turns 必须是数组' }
  for (const t of p.turns) {
    if (typeof t.turnId !== 'string') return { ok: false, reason: 'turns 条目缺少 turnId' }
    if (!Array.isArray(t.scores)) return { ok: false, reason: 'turns 条目缺少 scores' }
    for (const s of t.scores) {
      if (typeof s.score !== 'number' || s.score < 0 || s.score > 100) {
        return { ok: false, reason: `评分越界: ${t.turnId}/${s.dimensionId}` }
      }
    }
  }

  const c = p.coverage
  if (!c || typeof c !== 'object') return { ok: false, reason: '缺少 coverage' }
  for (const key of ['intentCoverage', 'completionRate', 'qaCoverage'] as const) {
    if (!isRatio(c[key])) return { ok: false, reason: `coverage.${key} 必须在 0..1 或为 null` }
  }
  for (const key of [
    'planned',
    'completed',
    'covered',
    'skipped',
    'invalidated',
    'unfinished'
  ] as const) {
    if (!isCount(c[key])) return { ok: false, reason: `coverage.${key} 必须是非负整数` }
  }
  if (!Array.isArray(c.skippedReasons)) {
    return { ok: false, reason: 'coverage.skippedReasons 必须是数组' }
  }

  if (!p.versions || typeof p.versions !== 'object') return { ok: false, reason: '缺少 versions' }
  for (const key of VERSION_KEYS) {
    if (typeof p.versions[key] !== 'string') {
      return { ok: false, reason: `versions.${key} 必须存在` }
    }
  }

  if (typeof p.partial !== 'boolean') return { ok: false, reason: '缺少 partial' }
  if (typeof p.generatedAt !== 'string' || !p.generatedAt) {
    return { ok: false, reason: '缺少 generatedAt' }
  }

  return { ok: true }
}

export function coverageFromReport(payload: ReportPayload): ReportProjection {
  return {
    intentCoverage: payload.coverage.intentCoverage,
    completionRate: payload.coverage.completionRate,
    qaCoverage: payload.coverage.qaCoverage,
    payloadVersion: payload.payloadVersion,
    partial: payload.partial,
    overallAvailable: payload.overallAvailable
  }
}

function toReportTurns(turns: Turn[], scores: Map<string, DimensionScore[]>): ReportTurn[] {
  return turns.map((t) => ({
    turnId: t.id,
    questionNo: t.questionNo ?? t.idx,
    question: t.question,
    answer: t.answer ?? '',
    answerDisplay: t.answerDisplay ?? t.answer ?? '',
    followupDepth: t.followupDepth,
    intentIds: t.intentId ? [t.intentId] : [],
    scores: (scores.get(t.id) ?? []).map((s) => ({
      dimensionId: s.dimension,
      score: s.score,
      comment: s.comment,
      valid: !s.invalid,
      evidence: s.evidence.map((e) => ({
        quote: e.quote,
        source: e.source,
        sourceRef: e.sourceRef,
        turnId: t.id
      }))
    }))
  }))
}

export function buildReportPayload(args: {
  sessionId: string
  scenarioSnapshot: ReportPayload['scenarioSnapshot']
  turns: ReportTurn[] | Turn[]
  scoresByTurn?: Map<string, DimensionScore[]>
  coverage: CoverageReport
  versions: ReportVersions
  partial: boolean
  generatedAt: string
  dimensions?: ScoringDimension[]
}): ReportPayload {
  const dims = args.dimensions ?? []
  const isRawTurn =
    args.turns.length > 0 && 'followupDepth' in args.turns[0] && 'phase' in args.turns[0]

  const reportTurns: ReportTurn[] = isRawTurn
    ? toReportTurns(args.turns as Turn[], args.scoresByTurn ?? new Map())
    : (args.turns as ReportTurn[])

  const allScores: DimensionScore[] = reportTurns.flatMap((t) =>
    t.scores.map((s) => ({
      dimension: s.dimensionId,
      score: s.score,
      comment: s.comment,
      evidence: s.evidence.map((e) => ({
        ...e,
        source: e.source as DimensionScore['evidence'][number]['source']
      })),
      invalid: !s.valid
    }))
  )

  const overall = dims.length > 0 ? overallScore(allScores, dims) : null
  const overallAvailable =
    overall !== null && reportTurns.some((t) => t.scores.some((s) => s.valid))

  return {
    payloadVersion: 1,
    sessionId: args.sessionId,
    scenarioSnapshot: args.scenarioSnapshot,
    overall: overallAvailable ? overall : null,
    overallAvailable,
    dims: dims.map((d) => ({
      dimensionId: d.id,
      name: d.name,
      weight: d.weight,
      score: averageFor(allScores, d.id),
      comment: '',
      valid: allScores.some((s) => s.dimension === d.id && !s.invalid)
    })),
    turns: reportTurns,
    coverage: args.coverage,
    versions: args.versions,
    partial: args.partial,
    generatedAt: args.generatedAt
  }
}

function averageFor(scores: DimensionScore[], dimension: string): number {
  const list = scores.filter((s) => s.dimension === dimension && !s.invalid)
  if (list.length === 0) return 0
  return list.reduce((sum, s) => sum + s.score, 0) / list.length
}

export { computeCoverage }
export type { CoverageReport, QuestionIntent }
