import { PHASE_ORDER, isSelectable, isTerminal } from './blueprint'
import type { IntentStatus, QuestionIntent } from './blueprint'

export const WINDOW_SIZE = 3

export function windowTarget(eligible: number, remaining: number): number {
  return Math.max(0, Math.min(WINDOW_SIZE, eligible, remaining))
}

export interface GateContext {
  intents: QuestionIntent[]
  remainingBaseQuestions: number
  allowFollowUp: boolean
  allowedDifficulties: string[]
}

export interface PreGateResult {
  hardStop: boolean
  reason?: string
  candidates: QuestionIntent[]
  allowFollowUp: boolean
}

export function gatePre(ctx: GateContext): PreGateResult {
  if (ctx.remainingBaseQuestions <= 0) {
    return {
      hardStop: true,
      reason: 'no_remaining_questions',
      candidates: [],
      allowFollowUp: false
    }
  }

  const alive = ctx.intents.filter((i) => !isTerminal(i.status))
  if (alive.length === 0) {
    return { hardStop: true, reason: 'no_open_intents', candidates: [], allowFollowUp: false }
  }

  const candidates = ctx.intents
    .filter((i) => isSelectable(i.status))
    .sort((a, b) => {
      const phaseDiff = PHASE_ORDER.indexOf(a.phase) - PHASE_ORDER.indexOf(b.phase)
      if (phaseDiff !== 0) return phaseDiff
      if (b.priority !== a.priority) return b.priority - a.priority
      return a.order - b.order
    })

  if (candidates.length === 0) {
    return {
      hardStop: true,
      reason: 'no_eligible_intents',
      candidates: [],
      allowFollowUp: ctx.allowFollowUp
    }
  }

  return { hardStop: false, candidates, allowFollowUp: ctx.allowFollowUp }
}

export interface WindowDecision {
  intentId: string
  action: 'keep' | 'promote' | 'defer' | 'skip' | 'invalidate' | 'complete'
  reason: string
}

export interface WindowProposal {
  window: string[]
  decisions: WindowDecision[]
  newIntents?: QuestionIntent[]
  difficultyAdjustment?: string | null
}

export interface PostGateContext extends GateContext {
  candidates: QuestionIntent[]
}

export interface PostGateResult {
  ok: boolean
  reason?: string
  window: string[]
  decisions: WindowDecision[]
  newIntents: QuestionIntent[]
}

export function gatePost(proposal: WindowProposal, ctx: PostGateContext): PostGateResult {
  const target = windowTarget(ctx.candidates.length, ctx.remainingBaseQuestions)
  const empty = { window: [], decisions: [], newIntents: [] }

  if (!Array.isArray(proposal.window)) return { ok: false, reason: 'window_not_array', ...empty }
  if (proposal.window.length > target) return { ok: false, reason: 'window_too_large', ...empty }

  const byId = new Map(ctx.intents.map((i) => [i.id, i]))
  const candidateIds = new Set(ctx.candidates.map((i) => i.id))

  for (const id of proposal.window) {
    if (!candidateIds.has(id)) return { ok: false, reason: `unknown_intent:${id}`, ...empty }
  }

  const decisions = proposal.decisions ?? []
  for (const d of decisions) {
    const intent = byId.get(d.intentId)
    if (!intent) return { ok: false, reason: `unknown_decision:${d.intentId}`, ...empty }
    if (isTerminal(intent.status) && d.action !== 'keep') {
      return { ok: false, reason: `reopen_terminal:${d.intentId}`, ...empty }
    }
    if (d.action === 'skip' || d.action === 'invalidate') {
      if (!d.reason || !d.reason.trim()) {
        return { ok: false, reason: `missing_reason:${d.intentId}`, ...empty }
      }
    }
  }

  if (
    proposal.difficultyAdjustment !== undefined &&
    proposal.difficultyAdjustment !== null &&
    !ctx.allowedDifficulties.includes(proposal.difficultyAdjustment)
  ) {
    return { ok: false, reason: 'difficulty_out_of_bounds', ...empty }
  }

  const newIntents = proposal.newIntents ?? []
  if (newIntents.length > 0) {
    if (ctx.remainingBaseQuestions <= 0) {
      return { ok: false, reason: 'opportunity_over_budget', ...empty }
    }
    for (const ni of newIntents) {
      if (ni.source !== 'opportunity') {
        return { ok: false, reason: `new_intent_not_opportunity:${ni.id}`, ...empty }
      }
    }
  }

  return { ok: true, window: proposal.window, decisions, newIntents }
}

export function refillWindow(candidates: QuestionIntent[], target: number): QuestionIntent[] {
  const sorted = [...candidates]
    .filter((i) => i.status === 'pending' || i.status === 'window')
    .sort((a, b) => {
      const phaseDiff = PHASE_ORDER.indexOf(a.phase) - PHASE_ORDER.indexOf(b.phase)
      if (phaseDiff !== 0) return phaseDiff
      if (b.priority !== a.priority) return b.priority - a.priority
      return a.order - b.order
    })
  return sorted.slice(0, Math.max(0, target))
}

export function applyDecisions(
  intents: QuestionIntent[],
  decisions: WindowDecision[]
): QuestionIntent[] {
  const byId = new Map(decisions.map((d) => [d.intentId, d]))
  return intents.map((i) => {
    const d = byId.get(i.id)
    if (!d) return i
    const next: IntentStatus | null =
      d.action === 'skip'
        ? 'skipped'
        : d.action === 'invalidate'
          ? 'invalidated'
          : d.action === 'complete'
            ? 'completed'
            : null
    return next ? { ...i, status: next } : i
  })
}
