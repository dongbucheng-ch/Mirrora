import type { DimensionScore } from './types'

export interface ScoringDimension {
  id: string
  name: string
  weight: number
  description: string
}

export interface ValidationResult {
  ok: boolean
  reason?: string
}

const WEIGHT_TOLERANCE = 1e-6

export function validateDimensions(dims: ScoringDimension[]): ValidationResult {
  if (dims.length === 0) return { ok: false, reason: '场景未定义评分维度' }

  const ids = new Set<string>()
  for (const d of dims) {
    if (!d.id || !d.id.trim()) return { ok: false, reason: '评分维度缺少 id' }
    if (ids.has(d.id)) return { ok: false, reason: `评分维度 id 重复: ${d.id}` }
    ids.add(d.id)
    if (!Number.isFinite(d.weight) || d.weight < 0) {
      return { ok: false, reason: `评分维度权重非法: ${d.id}` }
    }
  }

  const sum = dims.reduce((s, d) => s + d.weight, 0)
  if (Math.abs(sum - 1) > WEIGHT_TOLERANCE) {
    return { ok: false, reason: `评分维度权重之和必须为 1，当前 ${sum.toFixed(4)}` }
  }

  return { ok: true }
}

function clampScore(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(value ?? 0)
  if (!Number.isFinite(n)) return 0
  return Math.max(0, Math.min(100, n))
}

export function coerceDimensionScores(
  raw: {
    dimension: string
    score: unknown
    comment?: string
    evidence?: DimensionScore['evidence']
  }[],
  dims: ScoringDimension[]
): DimensionScore[] {
  const allowed = new Set(dims.map((d) => d.id))
  const out: DimensionScore[] = []

  for (const r of raw) {
    if (!allowed.has(r.dimension)) continue
    const evidence = (r.evidence ?? []).filter((e) => e && e.quote)
    out.push({
      dimension: r.dimension as DimensionScore['dimension'],
      score: clampScore(r.score),
      comment: (r.comment ?? '').slice(0, 60),
      evidence,
      invalid: evidence.length === 0
    })
  }

  return out
}

export function overallScore(scores: DimensionScore[], dims: ScoringDimension[]): number | null {
  const weightById = new Map(dims.map((d) => [d.id, d.weight]))
  const valid = scores.filter((s) => !s.invalid && weightById.has(s.dimension))
  if (valid.length === 0) return null

  const totalWeight = valid.reduce((s, d) => s + (weightById.get(d.dimension) ?? 0), 0)
  if (totalWeight <= 0) return null

  const weighted = valid.reduce((s, d) => s + d.score * (weightById.get(d.dimension) ?? 0), 0)
  return weighted / totalWeight
}
