import type { EngineMessage } from '../../shared/engine'

export function isEngineMessage(value: unknown): value is EngineMessage {
  if (typeof value !== 'object' || value === null) return false
  const m = value as Record<string, unknown>
  if (!('id' in m)) return false

  if ('event' in m) {
    return m.event === 'progress' && typeof m.progress === 'object' && m.progress !== null
  }

  if (m.ok === true) return 'data' in m && !('error' in m)

  if (m.ok === false) {
    const err = m.error as Record<string, unknown> | undefined
    return (
      typeof err === 'object' &&
      err !== null &&
      typeof err.code === 'string' &&
      typeof err.message === 'string'
    )
  }

  return false
}
