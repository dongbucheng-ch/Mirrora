import { validateReportPayload, type ReportPayload } from './payload'

export type ReportStatus = 'pending' | 'generating' | 'ready' | 'failed' | 'not_applicable'

export interface ReportPipelineDeps {
  saveStatus: (status: ReportStatus, error?: string | null) => Promise<void>
  generate: () => Promise<unknown>
  saveReady: (payload: ReportPayload, md: string) => Promise<void>
  onEvent: (event: { type: string; [key: string]: unknown }) => void
  renderMarkdown?: (payload: ReportPayload) => string
}

export interface ReportPipelineResult {
  status: ReportStatus
  payload?: ReportPayload
  error?: string
}

function defaultRender(payload: ReportPayload): string {
  const lines = [`# 面试复盘`, '', `综合得分：${payload.overall ?? '不可用'}`, '']
  for (const turn of payload.turns) {
    lines.push(`## 第 ${turn.questionNo} 题`, '', turn.question, '', `> ${turn.answer}`, '')
  }
  return lines.join('\n')
}

export async function runReportPipeline(
  args: { sessionId: string; scoringEnabled: boolean },
  deps: ReportPipelineDeps
): Promise<ReportPipelineResult> {
  if (!args.scoringEnabled) {
    await deps.saveStatus('not_applicable')
    deps.onEvent({ type: 'report:not_applicable', sessionId: args.sessionId })
    return { status: 'not_applicable' }
  }

  await deps.saveStatus('pending')
  await deps.saveStatus('generating')
  deps.onEvent({ type: 'report:generating', sessionId: args.sessionId })

  let lastError: string = 'unknown'
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const raw = await deps.generate()
      const check = validateReportPayload(raw)
      if (!check.ok) {
        lastError = check.reason ?? 'payload 不合法'
        continue
      }

      const payload = raw as ReportPayload
      const md = (deps.renderMarkdown ?? defaultRender)(payload)
      await deps.saveReady(payload, md)
      await deps.saveStatus('ready')
      deps.onEvent({ type: 'report:ready', sessionId: args.sessionId })
      return { status: 'ready', payload }
    } catch (err) {
      lastError = (err as Error).message
    }
  }

  await deps.saveStatus('failed', lastError)
  deps.onEvent({ type: 'report:failed', sessionId: args.sessionId, error: lastError })
  return { status: 'failed', error: lastError }
}
