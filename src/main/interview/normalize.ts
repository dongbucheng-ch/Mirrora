import { call } from '../engine/client'
import { dbPath } from '../engine/paths'
import { normalizeOnStartup } from './termination'

export interface NormalizeResult {
  scanned: number
  normalized: number
}

export async function normalizeStrandedSessions(): Promise<NormalizeResult> {
  const res = await call('session.list', { dbPath: dbPath(), limit: 200, offset: 0 })
  const stranded = res.sessions.filter((s) => normalizeOnStartup(s.state) !== null)

  for (const session of stranded) {
    try {
      await call('session.markInterrupted', { dbPath: dbPath(), sessionId: session.id })
    } catch (err) {
      console.warn('[main] 归一遗留会话失败', session.id, (err as Error).message)
    }
  }

  if (stranded.length > 0) {
    console.log(`[main] 已把 ${stranded.length} 场遗留会话标记为意外中断`)
  }
  return { scanned: res.sessions.length, normalized: stranded.length }
}
