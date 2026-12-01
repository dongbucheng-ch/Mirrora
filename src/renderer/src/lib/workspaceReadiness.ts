import type { DocumentMeta } from '../../../shared/engine'

export interface ReadinessInput {
  scenarioBound: boolean
  documents: DocumentMeta[]
}

export interface Readiness {
  canStart: boolean
  missing: string[]
}

export function evaluateReadiness(input: ReadinessInput): Readiness {
  const missing: string[] = []

  if (!input.scenarioBound) missing.push('未绑定场景')

  const jd = input.documents.filter((d) => d.kind === 'jd')
  const resume = input.documents.filter((d) => d.kind === 'resume')

  if (jd.length === 0) missing.push('缺少 JD')
  if (resume.length === 0) missing.push('缺少简历')

  const parsing = input.documents.filter((d) => d.status !== 'ready' && d.status !== 'failed')
  if (parsing.length > 0) missing.push(`${parsing.length} 份资料仍在解析`)

  const failed = input.documents.filter((d) => d.status === 'failed')
  if (failed.length > 0) missing.push(`${failed.length} 份资料解析失败`)

  return { canStart: missing.length === 0, missing }
}

export function latestSession<T extends { updatedAt: string }>(sessions: T[]): T | null {
  if (sessions.length === 0) return null
  return [...sessions].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0]
}
