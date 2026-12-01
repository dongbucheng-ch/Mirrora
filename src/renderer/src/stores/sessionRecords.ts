import { reactive } from 'vue'
import type { SessionRecord } from '../../../shared/engine'
import { failed, loading, type AsyncState } from '../lib/asyncState'
import {
  groupTurns,
  listStateFor,
  scoresByTurn,
  sortByUpdated,
  toSummary,
  type ScoreView,
  type SessionSummaryView,
  type TurnView
} from '../lib/sessionList'

export const recordsState = reactive({
  workspaceId: null as string | null,
  items: [] as SessionSummaryView[],
  read: { phase: 'idle', message: null, retryable: false } as AsyncState,
  detail: null as {
    summary: SessionSummaryView
    turns: TurnView[]
    scores: Record<string, ScoreView[]>
  } | null
})

export async function loadSessionRecords(workspaceId?: string | null): Promise<void> {
  if (workspaceId !== undefined) recordsState.workspaceId = workspaceId
  recordsState.read = loading()
  const res = await window.api.sessionList({
    limit: 50,
    workspaceId: recordsState.workspaceId ?? undefined
  })
  if (!res.ok) {
    recordsState.read = failed(res.message)
    return
  }

  const summaries: SessionSummaryView[] = []
  for (const session of res.data as SessionRecord[]) {
    summaries.push(toSummary(session, [], session.reportStatus === 'ready'))
  }
  recordsState.items = sortByUpdated(summaries)
  recordsState.read = listStateFor(recordsState.items)
}

export async function loadSessionDetail(sessionId: string): Promise<void> {
  recordsState.detail = null
  const res = await window.api.sessionGet(sessionId)
  if (!res.ok) {
    recordsState.read = failed(res.message)
    return
  }

  recordsState.detail = {
    summary: toSummary(res.data.session, res.data.turns, res.data.session.reportStatus === 'ready'),
    turns: groupTurns(res.data.turns),
    scores: scoresByTurn(res.data.scores)
  }
}

export function clearDetail(): void {
  recordsState.detail = null
}
