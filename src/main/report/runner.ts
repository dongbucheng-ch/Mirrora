import { call } from '../engine/client'
import { dbPath } from '../engine/paths'
import { getSnapshot } from '../interview/runner'
import { buildPayloadFromSnapshot, type QaTurnSnapshot } from '../interview/report-source'
import { runReportPipeline, type ReportStatus } from './pipeline'
import type { ReportPayload } from './payload'
import type { QuestionIntent } from '../interview/blueprint'

export interface ReportRunHooks {
  onEvent: (event: { type: string; [key: string]: unknown }) => void
  partial?: boolean
}

async function saveStatus(
  sessionId: string,
  status: ReportStatus,
  error?: string | null
): Promise<void> {
  await call('report.save', { dbPath: dbPath(), sessionId, status, error: error ?? null })
}

async function saveReady(sessionId: string, payload: ReportPayload, md: string): Promise<void> {
  await call('report.save', {
    dbPath: dbPath(),
    sessionId,
    status: 'ready',
    report: payload as unknown as Record<string, unknown>,
    md
  })
}

async function loadIntents(sessionId: string): Promise<QuestionIntent[]> {
  try {
    const res = await call('intent.list', { dbPath: dbPath(), sessionId })
    return res.intents.map((i) => ({
      id: i.id,
      phase: i.phase as QuestionIntent['phase'],
      dimension: i.dimension ?? 'general',
      objective: i.objective,
      priority: i.priority,
      difficulty: i.difficulty ?? 'medium',
      constraints: i.constraints ?? {},
      status: i.status as QuestionIntent['status'],
      source: i.source as QuestionIntent['source'],
      order: i.order,
      statusReason: i.statusReason ?? undefined
    }))
  } catch {
    return []
  }
}

async function loadTurnSnapshots(sessionId: string): Promise<QaTurnSnapshot[]> {
  try {
    const res = await call('session.get', { dbPath: dbPath(), sessionId })
    return res.turns.map((t) => ({
      followupDepth: t.followupDepth,
      qaHit: t.qaHit ?? null
    }))
  } catch {
    return []
  }
}

export async function generateReport(
  sessionId: string,
  hooks: ReportRunHooks
): Promise<{ status: ReportStatus; error?: string }> {
  const snapshot = getSnapshot(sessionId)
  if (!snapshot) {
    await saveStatus(sessionId, 'failed', '会话快照已释放，无法生成报告')
    return { status: 'failed', error: '会话快照已释放，无法生成报告' }
  }

  const intents = await loadIntents(sessionId)
  const persistedTurns = await loadTurnSnapshots(sessionId)

  const result = await runReportPipeline(
    { sessionId, scoringEnabled: snapshot.effectiveConfig.scoring_enabled },
    {
      saveStatus: (status, error) => saveStatus(sessionId, status, error),
      generate: async () =>
        buildPayloadFromSnapshot({
          snapshot,
          intents,
          persistedTurns,
          partial: hooks.partial === true || snapshot.turns.some((t) => !t.answer),
          generatedAt: new Date().toISOString()
        }),
      saveReady: (payload, md) => saveReady(sessionId, payload, md),
      onEvent: hooks.onEvent
    }
  )

  return { status: result.status, error: result.error }
}
