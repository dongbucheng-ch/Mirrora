import type { QuestionIntent } from './blueprint'

export interface SkippedReason {
  intentId: string
  reason: string
}

export interface CoverageReport {
  planned: number
  effectivePlanned: number
  completed: number
  covered: number
  skipped: number
  invalidated: number
  unfinished: number
  intentCoverage: number | null
  completionRate: number | null
  qaCoverage: number | null
  skippedReasons: SkippedReason[]
}

export interface QaStats {
  baseQuestions: number
  qaHits: number
}

function ratio(numerator: number, denominator: number): number | null {
  if (denominator <= 0) return null
  return numerator / denominator
}

export function computeCoverage(
  intents: QuestionIntent[],
  qa: QaStats = { baseQuestions: 0, qaHits: 0 }
): CoverageReport {
  const planned = intents.length
  const completed = intents.filter((i) => i.status === 'completed').length
  const covered = intents.filter((i) => i.status === 'covered_by_answer').length
  const skippedIntents = intents.filter((i) => i.status === 'skipped')
  const invalidated = intents.filter((i) => i.status === 'invalidated').length
  const skipped = skippedIntents.length
  const unfinished = intents.filter(
    (i) => i.status === 'pending' || i.status === 'window' || i.status === 'asked'
  ).length

  const effectivePlanned = planned - skipped - invalidated

  return {
    planned,
    effectivePlanned,
    completed,
    covered,
    skipped,
    invalidated,
    unfinished,
    intentCoverage: ratio(completed + covered, effectivePlanned),
    completionRate: ratio(completed, effectivePlanned),
    qaCoverage: ratio(qa.qaHits, qa.baseQuestions),
    skippedReasons: skippedIntents
      .filter((i) => Boolean(i.statusReason))
      .map((i) => ({ intentId: i.id, reason: String(i.statusReason) }))
  }
}
