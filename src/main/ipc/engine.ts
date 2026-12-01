import { ipcMain } from 'electron'
import * as engine from '../engine/client'
import { toResult } from './result'

export function registerEngineIpc(): void {
  ipcMain.handle('engine:ping', () => toResult(() => engine.call('ping', {})))

  ipcMain.handle('engine:migrate', (_e, dbPath: string) =>
    toResult(() => engine.call('db.migrate', { dbPath }))
  )

  ipcMain.handle('engine:isAvailable', () => engine.isAvailable())
}
