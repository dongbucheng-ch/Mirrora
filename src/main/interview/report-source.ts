import { computeCoverage } from './coverage'
import type { QuestionIntent } from './blueprint'
import type { SessionSnapshot, Turn } from './types'
import type { ScoringDimension } from './scoring-v2'
import { buildReportPayload, type ReportPayload } from '../report/payload'

export const ENGINE_VERSION = '0.1.0'
export const PROMPT_VERSION = 'v1'

export function defaultScoringDimensions(): ScoringDimension[] {
  return [
    { id: 'technical_depth', name: '技术深度', weight: 0.3, description: '概念与实现细节' },
    { id: 'system_design', name: '系统设计', weight: 0.25, description: '架构与权衡' },
    { id: 'problem_solving', name: '问题解决', weight: 0.2, description: '拆解与定位' },
    { id: 'communication', name: '沟通表达', weight: 0.15, description: '结构与清晰度' },
    { id: 'potential', name: '成长潜力', weight: 0.1, description: '学习与迁移' }
  ]
}

export interface QaTurnSnapshot {
  followupDepth: number
  qaHit: boolean | null | undefined
}

export function qaStatsFromPersisted(turns: QaTurnSnapshot[]): {
  baseQuestions: number
  qaHits: number
} {
  const judged = turns.filter(
    (t) => t.followupDepth === 0 && t.qaHit !== null && t.qaHit !== undefined
  )
  const hits = judged.filter((t) => t.qaHit === true)
  return { baseQuestions: judged.length, qaHits: hits.length }
}

export function scenarioSnapshotForReport(
  snapshot: SessionSnapshot
): ReportPayload['scenarioSnapshot'] {
  const captured = snapshot.scenarioSnapshot
  return {
    schemaVersion: '1',
    scenarioId: captured?.id ?? snapshot.scenarioId ?? 'none',
    version: captured?.version ?? '0'
  }
}

export function buildPayloadFromSnapshot(args: {
  snapshot: SessionSnapshot
  intents: QuestionIntent[]
  persistedTurns?: QaTurnSnapshot[]
  dimensions?: ScoringDimension[]
  partial: boolean
  generatedAt: string
}): ReportPayload {
  const { snapshot } = args
  const dimensions = args.dimensions ?? defaultScoringDimensions()
  const scoresByTurn = new Map(snapshot.scores.map((s) => [s.turnId, s.dimensions] as const))

  return buildReportPayload({
    sessionId: snapshot.sessionId,
    scenarioSnapshot: scenarioSnapshotForReport(snapshot),
    turns: snapshot.turns as Turn[],
    scoresByTurn,
    coverage: computeCoverage(args.intents, qaStatsFromPersisted(args.persistedTurns ?? [])),
    versions: {
      scoringRules: snapshot.effectiveConfig.preset,
      engine: ENGINE_VERSION,
      prompt: PROMPT_VERSION,
      blueprint: String(snapshot.scenarioSnapshot?.version ?? '0'),
      scenario: scenarioSnapshotForReport(snapshot).version
    },
    partial: args.partial,
    generatedAt: args.generatedAt,
    dimensions
  })
}
