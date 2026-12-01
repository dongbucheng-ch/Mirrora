import { reactive } from 'vue'
import type { ReportPayloadView, ReportStatusView } from '../lib/reportView'

export const reportState = reactive({
  sessionId: null as string | null,
  status: 'pending' as ReportStatusView,
  error: null as string | null,
  payload: null as ReportPayloadView | null,
  loading: false
})

export async function loadReport(sessionId: string): Promise<void> {
  reportState.sessionId = sessionId
  reportState.loading = true
  const res = await window.api.reportGet(sessionId)
  reportState.loading = false

  if (!res.ok) {
    reportState.error = res.message
    reportState.status = 'failed'
    reportState.payload = null
    return
  }

  reportState.status = res.data.status
  reportState.error = res.data.error
  const record = res.data.report
  reportState.payload = record ? ((record.payload as unknown as ReportPayloadView) ?? null) : null
}

export async function retryReport(sessionId: string): Promise<void> {
  reportState.loading = true
  const res = await window.api.reportRetry(sessionId)
  reportState.loading = false
  if (!res.ok) {
    reportState.error = res.message
    reportState.status = 'failed'
    return
  }
  await loadReport(sessionId)
}

export function clearReport(): void {
  reportState.sessionId = null
  reportState.status = 'pending'
  reportState.error = null
  reportState.payload = null
}
