import { ipcMain } from 'electron'
import { call } from '../engine/client'
import { dbPath } from '../engine/paths'
import type { ReportRecord } from '../../shared/engine'
import { toResult } from './result'

export interface ReportView {
  status: string
  error: string | null
  report: ReportRecord | null
}

export function registerReportIpc(): void {
  ipcMain.handle('report:get', (_e, sessionId: string) =>
    toResult<ReportView>(async () => {
      const res = await call('report.get', { dbPath: dbPath(), sessionId })
      return { status: res.status, error: res.error, report: res.report }
    })
  )
}
