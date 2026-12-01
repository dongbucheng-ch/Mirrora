import { call } from '../engine/client'
import { dbPath } from '../engine/paths'
import type { QuestionIntent } from './blueprint'
import type { QuestionIntentRecord } from '../../shared/engine'

export interface IntentSync {
  save: (sessionId: string, intents: QuestionIntent[]) => Promise<void>
  ask: (sessionId: string, intentId: string) => Promise<void>
  complete: (sessionId: string, intentId: string) => Promise<void>
  load: (sessionId: string) => Promise<QuestionIntent[]>
}

function toRecord(sessionId: string, intent: QuestionIntent): QuestionIntentRecord {
  return {
    id: intent.id,
    sessionId,
    phase: intent.phase,
    dimension: intent.dimension ?? null,
    objective: intent.objective,
    priority: intent.priority,
    difficulty: intent.difficulty ?? null,
    constraints: intent.constraints ?? {},
    status: intent.status,
    source: intent.source,
    order: intent.order,
    statusReason: intent.statusReason ?? null,
    coveredByTurnId: null,
    evidence: null,
    askedAt: null
  }
}

export function createIntentSync(onError: (message: string) => void): IntentSync {
  async function save(sessionId: string, intents: QuestionIntent[]): Promise<void> {
    if (intents.length === 0) return
    try {
      await call('intent.save', {
        dbPath: dbPath(),
        intents: intents.map((i) => toRecord(sessionId, i))
      })
    } catch (err) {
      onError(`考察意图没有存下来（${(err as Error).message}），报告里的覆盖统计会不可用`)
    }
  }

  async function updateStatus(
    intentId: string,
    status: string,
    extra: { reason?: string | null } = {}
  ): Promise<void> {
    try {
      await call('intent.update', {
        dbPath: dbPath(),
        intentId,
        status,
        reason: extra.reason ?? null
      })
    } catch (err) {
      onError(`考察意图状态没有同步（${(err as Error).message}）`)
    }
  }

  async function load(sessionId: string): Promise<QuestionIntent[]> {
    try {
      const res = await call('intent.list', { dbPath: dbPath(), sessionId })
      return res.intents.map((r) => ({
        id: r.id,
        phase: r.phase as QuestionIntent['phase'],
        dimension: r.dimension ?? 'general',
        objective: r.objective,
        priority: r.priority,
        difficulty: r.difficulty ?? 'medium',
        constraints: r.constraints ?? {},
        status: r.status as QuestionIntent['status'],
        source: r.source as QuestionIntent['source'],
        order: r.order,
        statusReason: r.statusReason ?? undefined
      }))
    } catch {
      return []
    }
  }

  return {
    save,
    ask: (sessionId, intentId) => {
      void sessionId
      return updateStatus(intentId, 'asked')
    },
    complete: (sessionId, intentId) => {
      void sessionId
      return updateStatus(intentId, 'completed')
    },
    load
  }
}
