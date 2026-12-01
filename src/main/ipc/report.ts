import { ipcMain, webContents } from 'electron'
import { generateReport } from '../report/runner'
import { call } from '../engine/client'
import { dbPath } from '../engine/paths'
import type { ReportRecord } from '../../shared/engine'
import { toResult } from './result'

export interface ReportView {
  status: string
  error: string | null
  report: ReportRecord | null
}

function broadcast(event: { type: string; [key: string]: unknown }): void {
  for (const wc of webContents.getAllWebContents()) {
    if (!wc.isDestroyed()) wc.send('session:event', event)
  }
}

export function registerReportIpc(): void {
  ipcMain.handle('report:get', (_e, sessionId: string) =>
    toResult<ReportView>(async () => {
      const res = await call('report.get', { dbPath: dbPath(), sessionId })
      return { status: res.status, error: res.error, report: res.report }
    })
  )

  ipcMain.handle('report:generatePartial', (_e, sessionId: string) =>
    toResult(async () => {
      const res = await generateReport(sessionId, { onEvent: broadcast, partial: true })
      return { status: res.status, error: res.error ?? null }
    })
  )

  ipcMain.handle('report:retry', (_e, sessionId: string) =>
    toResult(async () => {
      const res = await generateReport(sessionId, { onEvent: broadcast })
      return { status: res.status, error: res.error ?? null }
    })
  )
}
