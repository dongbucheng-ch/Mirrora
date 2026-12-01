export interface ReportDimView {
  dimensionId: string
  name: string
  weight: number
  score: number
  comment: string
  valid: boolean
}

export interface ReportEvidenceView {
  quote: string
  source: string
  sourceRef: string
  turnId: string
}

export interface ReportTurnView {
  turnId: string
  questionNo: number
  question: string
  answer: string
  answerDisplay: string
  followupDepth: number
  scores: {
    dimensionId: string
    score: number
    comment: string
    valid: boolean
    evidence: ReportEvidenceView[]
  }[]
}

export interface ReportCoverageView {
  intentCoverage: number | null
  completionRate: number | null
  qaCoverage: number | null
  planned: number
  completed: number
  covered: number
  skipped: number
  invalidated: number
  unfinished: number
  skippedReasons: { intentId: string; reason: string }[]
}

export interface ReportPayloadView {
  payloadVersion: number
  sessionId: string
  overall: number | null
  overallAvailable: boolean
  dims: ReportDimView[]
  turns: ReportTurnView[]
  coverage: ReportCoverageView
  partial: boolean
  generatedAt: string
}

export type ReportStatusView =
  'pending' | 'generating' | 'ready' | 'failed' | 'not_applicable' | string

export function formatRatio(value: number | null): string {
  return value === null ? '不适用' : `${Math.round(value * 100)}%`
}

export function formatScore(value: number | null): string {
  return value === null ? '暂无' : value.toFixed(1)
}

export function emptyStateFor(status: ReportStatusView): string | null {
  if (status === 'not_applicable') return '本场面试未开启评分，因此没有复盘报告。'
  if (status === 'pending' || status === 'generating') return '报告正在生成，请稍候。'
  if (status === 'failed') return '报告生成失败，可在稍后重试。'
  return null
}

export function findEvidenceTurn(
  payload: ReportPayloadView,
  evidence: ReportEvidenceView
): ReportTurnView | null {
  return payload.turns.find((t) => t.turnId === evidence.turnId) ?? null
}

export function highlightRanges(answer: string, quote: string): [number, number] | null {
  if (!quote) return null
  const start = answer.indexOf(quote)
  if (start < 0) return null
  return [start, start + quote.length]
}
