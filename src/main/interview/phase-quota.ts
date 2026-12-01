import type { Phase } from './types'

export type PhaseQuota = Record<Phase, number>

export const PHASE_ORDER: Phase[] = ['intro', 'resume_deep', 'jd_skill', 'behavior', 'closing']

export const PHASE_WEIGHT: Record<Phase, number> = {
  intro: 1,
  resume_deep: 3,
  jd_skill: 3,
  behavior: 2,
  closing: 1
}

function emptyQuota(): PhaseQuota {
  return { intro: 0, resume_deep: 0, jd_skill: 0, behavior: 0, closing: 0 }
}

export function deriveQuota(questionCount: number, focus: Phase[] = []): PhaseQuota {
  const total = Math.max(1, Math.floor(questionCount))
  const quota = emptyQuota()

  if (total <= PHASE_ORDER.length) {
    for (let i = 0; i < total; i += 1) quota[PHASE_ORDER[i]] = 1
    return quota
  }

  const weights = { ...PHASE_WEIGHT }
  for (const phase of focus) weights[phase] += 1

  const sum = PHASE_ORDER.reduce((acc, p) => acc + weights[p], 0)
  let assigned = 0
  for (const phase of PHASE_ORDER) {
    quota[phase] = Math.max(1, Math.round((weights[phase] / sum) * total))
    assigned += quota[phase]
  }

  let cursor = 0
  while (assigned > total && cursor < 500) {
    const phase = PHASE_ORDER[cursor % PHASE_ORDER.length]
    if (quota[phase] > 1) {
      quota[phase] -= 1
      assigned -= 1
    }
    cursor += 1
  }
  while (assigned < total && cursor < 1000) {
    quota[PHASE_ORDER[cursor % PHASE_ORDER.length]] += 1
    assigned += 1
    cursor += 1
  }

  return quota
}

export function quotaTotal(quota: PhaseQuota): number {
  return PHASE_ORDER.reduce((acc, p) => acc + quota[p], 0)
}
