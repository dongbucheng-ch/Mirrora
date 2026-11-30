import { ipcMain } from 'electron'
import * as engine from '../engine/client'
import type { Result } from '../../shared/ipc'

function toResult<T>(fn: () => Promise<T>): Promise<Result<T>> {
  return fn().then(
    (data): Result<T> => ({ ok: true, data }),
    (err): Result<T> => {
      const e = err as { code?: string; message?: string }
      return {
        ok: false,
        code: e.code ?? 'INTERNAL',
        message: e.message ?? String(err)
      }
    }
  )
}

export function registerEngineIpc(): void {
  ipcMain.handle('engine:ping', () => toResult(() => engine.call('ping', {})))

  ipcMain.handle('engine:migrate', (_e, dbPath: string) =>
    toResult(() => engine.call('db.migrate', { dbPath }))
  )

  ipcMain.handle('engine:isAvailable', () => engine.isAvailable())
}
