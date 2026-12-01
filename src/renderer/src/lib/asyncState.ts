export type AsyncPhase = 'idle' | 'loading' | 'ready' | 'empty' | 'error'

export interface AsyncState {
  phase: AsyncPhase
  message: string | null
  retryable: boolean
}

export const IDLE: AsyncState = { phase: 'idle', message: null, retryable: false }

export function loading(): AsyncState {
  return { phase: 'loading', message: null, retryable: false }
}

export function ready(): AsyncState {
  return { phase: 'ready', message: null, retryable: false }
}

export function empty(message: string): AsyncState {
  return { phase: 'empty', message, retryable: false }
}

export function failed(message: string, retryable = true): AsyncState {
  return { phase: 'error', message, retryable }
}

export function resolveRead<T>(
  result: { ok: true; data: T } | { ok: false; message: string },
  isEmpty: (data: T) => boolean,
  emptyMessage: string
): { state: AsyncState; data: T | null } {
  if (!result.ok) return { state: failed(result.message), data: null }
  if (isEmpty(result.data)) return { state: empty(emptyMessage), data: result.data }
  return { state: ready(), data: result.data }
}

export function resolveWrite(
  result: { ok: boolean; message?: string } | boolean,
  successMessage: string,
  failureFallback = '操作失败'
): AsyncState {
  if (typeof result === 'boolean') {
    return result
      ? { phase: 'ready', message: successMessage, retryable: false }
      : failed(failureFallback)
  }
  if (result.ok) return { phase: 'ready', message: successMessage, retryable: false }
  return failed(result.message ?? failureFallback)
}

export function canRetry(state: AsyncState): boolean {
  return state.phase === 'error' && state.retryable
}
