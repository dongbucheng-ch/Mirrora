import type { Result } from '../../shared/ipc'

export function toResult<T>(fn: () => Promise<T> | T): Promise<Result<T>> {
  return Promise.resolve()
    .then(fn)
    .then(
      (data): Result<T> => ({ ok: true, data }),
      (err): Result<T> => {
        const e = err as { code?: string; message?: string }
        return { ok: false, code: e?.code ?? 'INTERNAL', message: e?.message ?? String(err) }
      }
    )
}
