import { randomUUID } from 'node:crypto'
import type { LlmConfig } from '../llm/deepseek'
import * as tts from '../voice/tts'
import { createSnapshot, reduce } from './machine'
import { createPersistQueue } from './persist'
import { PlanningCoordinator } from './planning'
import { getInterviewFlags } from './flags'
import { generateFollowup } from './questions'
import { scoreOneTurn } from './scorer'
import { buildTurn } from './turn-builder'
import type { EffectiveConfig, ScenarioSnapshot } from '../../shared/interview-config'
import { readScenarioTeaching } from '../../shared/interview-config'
import type { ScenarioBriefing } from '../llm/prompts'
import { defaultScoringDimensions } from './report-source'
import { isSettledState, persistFailureNotice } from './termination'
import { createIntentSync, type IntentSync } from './intent-sync'
import type { ScoringDimension } from './scoring-v2'
import type {
  DimensionScore,
  Phase,
  SessionAction,
  SessionEffect,
  SessionSnapshot,
  Turn
} from './types'

export interface RunnerDeps {
  retrieve: (args: {
    profileId: string
    query: string
    kinds: ('jd' | 'resume' | 'qa')[]
    topK: number
  }) => Promise<{ id: string; kind: string; text: string }[]>

  validateEvidence: (input: {
    answer: string
    dimensions: DimensionScore[]
    baseChunks: { id: string; text: string }[]
    qaAnswer?: string | null
  }) => Promise<{
    dimensions: DimensionScore[]
    dropped: { quote: string; reason: string }[]
    turnFailed: boolean
  }>

  emit: (event: SessionEventOut) => void

  llmConfig: () => LlmConfig

  scoreConfig: () => LlmConfig

  matchQa?: (args: { profileId: string; question: string }) => Promise<{
    id: string
    answer: string
    keyPoints?: string[]
  } | null>
}

function splitQuestion(text: string): string[] {
  const parts = text
    .split(/(?<=[。！？；\n])/)
    .map((p) => p.trim())
    .filter((p) => p.length > 0)
  return parts.length > 0 ? parts : [text]
}

export type SessionEventOut =
  | { type: 'session:ready'; sessionId: string; plannedTurns: number; phase: Phase }
  | {
      type: 'question:streamStart'
      turnId: string
      idx: number
      phase: Phase
      generation: number
      speaking: boolean
    }
  | {
      type: 'question:delta'
      turnId: string
      idx: number
      generation: number
      seq: number
      text: string
    }
  | { type: 'session:closed'; sessionId: string }
  | { type: 'session:interrupted'; sessionId: string }
  | { type: 'phase:changed'; phase: Phase; label: string }
  | {
      type: 'question:start'
      turnId: string
      idx: number
      phase: Phase
      text: string
      speaking: boolean
      generation?: number
    }
  | {
      type: 'question:done'
      turnId: string
      generation?: number
      text?: string
      status?: 'complete' | 'cancelled' | 'failed'
    }
  | { type: 'tts:started'; turnId: string }
  | { type: 'tts:finished'; turnId: string }
  | { type: 'listening:on'; turnId: string }
  | { type: 'listening:off'; turnId: string; reason: 'released' | 'timeout' | 'cancel' }
  | { type: 'answer:committed'; turnId: string; text: string; source: 'voice' | 'text' }
  | { type: 'followup:planned'; turnId: string; depth: number }
  | { type: 'session:finished'; sessionId: string; reportId: string }
  | { type: 'session:error'; code: string; message: string; recoverable: boolean }
  | { type: 'notice'; level: 'info' | 'warn' | 'error'; message: string }
  | { type: 'persist:failed'; sessionId: string; message: string }

interface RunnerState {
  snapshot: SessionSnapshot
  deps: RunnerDeps
  planning?: PlanningCoordinator
  intentSync?: IntentSync
  qaByTurn: Map<string, { id: string; answer: string; keyPoints?: string[] }>
  chunksByTurn: Map<string, { id: string; kind: string; text: string }[]>
}

const runners = new Map<string, RunnerState>()

export interface PersistDeps {
  saveSession: (payload: SessionPersistPayload) => Promise<void>
}

export interface SessionPersistPayload {
  id: string
  profileId: string
  workspaceId: string
  scenarioId: string | null
  scenarioSnapshot: ScenarioSnapshot | null
  effectiveConfig: EffectiveConfig
  preset: 'quick' | 'standard'
  followupLevel: 'gentle' | 'standard' | 'pressure'
  state: string
  phase: Phase
  plannedTurns: number
  totalScore: number | null
  turns: {
    id: string
    idx: number
    questionNo: number
    phase: Phase
    question: string
    questionSources: string[]
    answer?: string
    answerDisplay?: string
    answerSource: 'voice' | 'text'
    followupDepth: number
    skipped: boolean
    qaHit?: boolean | null
  }[]
  scores: {
    turnId: string
    dimensions: {
      dimension: string
      score: number
      comment: string
      evidence: unknown[]
      invalid?: boolean
    }[]
  }[]
}

let persistDeps: PersistDeps | null = null
let persistQueue: ReturnType<typeof createPersistQueue<SessionPersistPayload>> | null = null

export function configurePersistence(deps: PersistDeps): void {
  persistDeps = deps
  persistQueue = createPersistQueue<SessionPersistPayload>(async (payload) => {
    await persistDeps?.saveSession(payload)
  })
  persistQueue.onError((err, payload) => {
    console.warn('[runner] 会话持久化失败', (err as Error).message)
    const state = runners.get(payload.id)
    if (!state) return
    state.deps.emit({
      type: 'persist:failed',
      sessionId: payload.id,
      message: persistFailureNotice(payload.id).message
    })
  })
}

function snapshotQaHit(snap: SessionSnapshot, turnId: string): boolean | null {
  if (!snap.effectiveConfig.scoring_enabled) return null
  const score = snap.scores.find((s) => s.turnId === turnId)
  if (!score) return null
  return score.qaHit
}

function questionNoOf(state: RunnerState, turn: Turn): number {
  if (turn.followupDepth === 0) return turn.idx
  let no = turn.idx
  for (const t of state.snapshot.turns) {
    if (t.id === turn.id) break
    if (t.followupDepth === 0) no = t.idx
  }
  return no
}

function toPersistPayload(state: RunnerState): SessionPersistPayload {
  const snap = state.snapshot
  const totalScore = snap.scores.length ? null : null
  return {
    id: snap.sessionId,
    profileId: snap.profileId,
    workspaceId: snap.workspaceId,
    scenarioId: snap.scenarioId,
    scenarioSnapshot: snap.scenarioSnapshot,
    effectiveConfig: snap.effectiveConfig,
    preset: snap.preset,
    followupLevel: snap.followupLevel,
    state: snap.state,
    phase: snap.phase,
    plannedTurns: snap.plannedTurns,
    totalScore,
    turns: snap.turns.map((t) => ({
      id: t.id,
      idx: t.idx,
      questionNo: questionNoOf(state, t),
      phase: t.phase,
      question: t.question,
      questionSources: t.questionSources,
      answer: t.answer,
      answerDisplay: t.answerDisplay,
      answerSource: t.answerSource,
      followupDepth: t.followupDepth,
      skipped: t.skipped,
      qaHit: snapshotQaHit(snap, t.id)
    })),
    scores: snap.scores.map((sc) => ({
      turnId: sc.turnId,
      dimensions: sc.dimensions.map((d) => ({
        dimension: d.dimension,
        score: d.score,
        comment: d.comment,
        evidence: d.evidence as unknown[],
        invalid: d.invalid
      }))
    }))
  }
}

export function requestPersist(sessionId: string): void {
  if (!persistQueue) return
  const state = runners.get(sessionId)
  if (!state) return
  persistQueue.enqueue(toPersistPayload(state), sessionId)
}

export async function flushPersistence(): Promise<void> {
  await persistQueue?.drain()
}

export function startSession(args: {
  deps: RunnerDeps
  workspaceId: string
  scenarioId: string | null
  scenarioSnapshot: ScenarioSnapshot | null
  effectiveConfig: EffectiveConfig
  preset: 'quick' | 'standard'
  followupLevel: 'gentle' | 'standard' | 'pressure'
  withVoice: boolean
}): string {
  const sessionId = randomUUID()

  const taught = readScenarioTeaching(args.scenarioSnapshot)

  const snapshot = createSnapshot({
    sessionId,
    workspaceId: args.workspaceId,
    scenarioId: args.scenarioId,
    scenarioSnapshot: args.scenarioSnapshot,
    effectiveConfig: args.effectiveConfig,
    preset: args.preset,
    followupLevel: args.followupLevel,
    withVoice: args.withVoice,
    focusPhases: taught.focusPhases
  })

  const flags = getInterviewFlags()
  const planning = flags.planningEnabled
    ? new PlanningCoordinator(
        {
          questionCount: snapshot.plannedTurns,
          difficulties: taught.difficulties,
          dimensions: taught.dimensions,
          allowFollowUp: flags.followupEnabled,
          onNotice: (level, message) => args.deps.emit({ type: 'notice', level, message })
        },
        null
      )
    : undefined

  const state: RunnerState = {
    snapshot,
    deps: args.deps,
    qaByTurn: new Map(),
    chunksByTurn: new Map(),
    planning,
    intentSync: planning
      ? createIntentSync((message) => args.deps.emit({ type: 'notice', level: 'warn', message }))
      : undefined
  }
  runners.set(sessionId, state)

  dispatch(sessionId, { type: 'START' })

  if (planning) {
    void planning
      .start()
      .then(async () => {
        await state.intentSync?.save(sessionId, planning.getState().intents)
        await prepareFirstTurn(sessionId)
      })
      .catch(() => prepareFirstTurn(sessionId))
    return sessionId
  }

  void prepareFirstTurn(sessionId)

  return sessionId
}

export function dispatch(sessionId: string, action: SessionAction): SessionSnapshot | null {
  const state = runners.get(sessionId)
  if (!state) {
    console.warn('[runner] 未知会话', sessionId)
    return null
  }

  const { next, effects } = reduce(state.snapshot, action)
  state.snapshot = next

  if (next.state !== 'created') {
    if (action.type === 'PREPARED' || action.type === 'NEXT_TURN') {
      state.deps.emit({
        type: 'phase:changed',
        phase: next.phase,
        label: next.phase
      })
    }
  }

  requestPersist(sessionId)

  for (const eff of effects) {
    void applyEffect(sessionId, eff)
  }

  return next
}

export function abandonSettledSessions(): number {
  let dropped = 0
  for (const [id, state] of runners) {
    if (!isSettledState(state.snapshot.state)) continue
    runners.delete(id)
    dropped += 1
  }
  return dropped
}

export function markAllInterrupted(): string[] {
  const touched: string[] = []
  for (const [id, state] of runners) {
    if (isSettledState(state.snapshot.state)) continue
    dispatch(id, { type: 'INTERRUPT' })
    touched.push(id)
  }
  return touched
}

export function activeSessionId(): string | null {
  for (const [id, state] of runners) {
    if (!isSettledState(state.snapshot.state)) return id
  }
  return null
}

export function getSnapshot(sessionId: string): SessionSnapshot | null {
  return runners.get(sessionId)?.snapshot ?? null
}

export function endSession(sessionId: string): void {
  requestPersist(sessionId)
  persistQueue?.bumpEpoch()
  runners.delete(sessionId)
  tts.interrupt()
}

function finishTts(sessionId: string, turnId: string): void {
  const state = runners.get(sessionId)
  if (!state) return
  if (state.snapshot.state !== 'asking' || state.snapshot.currentTurnId !== turnId) return

  dispatch(sessionId, { type: 'TTS_DONE', turnId })
  state.deps.emit({ type: 'tts:finished', turnId })
}

export function notifyTtsPlaybackDone(turnId: string): void {
  for (const [sid, state] of runners) {
    if (state.snapshot.currentTurnId === turnId) finishTts(sid, turnId)
  }
}

tts.setPlaybackDoneHandler(notifyTtsPlaybackDone)

async function applyEffect(sessionId: string, effect: SessionEffect): Promise<void> {
  const state = runners.get(sessionId)
  if (!state) return

  switch (effect.kind) {
    case 'notice':
      state.deps.emit({ type: 'notice', level: effect.level, message: effect.message })
      return

    case 'askQuestion': {
      const turn = effect.turn
      const askedId = state.planning?.currentIntent()?.id ?? ''
      state.planning?.markAsked(askedId)
      if (askedId) void state.intentSync?.ask(sessionId, askedId)
      const generation = state.snapshot.generation ?? 1
      const segments = splitQuestion(turn.question)
      state.deps.emit({
        type: 'question:streamStart',
        turnId: turn.id,
        idx: turn.idx,
        phase: turn.phase,
        generation,
        speaking: state.snapshot.withVoice
      })
      segments.forEach((text, i) => {
        state.deps.emit({
          type: 'question:delta',
          turnId: turn.id,
          idx: turn.idx,
          generation,
          seq: i + 1,
          text
        })
      })
      state.deps.emit({
        type: 'question:start',
        turnId: turn.id,
        idx: turn.idx,
        phase: turn.phase,
        text: turn.question,
        speaking: state.snapshot.withVoice,
        generation
      })
      state.deps.emit({
        type: 'question:done',
        turnId: turn.id,
        generation,
        text: turn.question,
        status: 'complete'
      })
      return
    }

    case 'speak': {
      state.deps.emit({ type: 'tts:started', turnId: effect.turnId })
      const spoken = await tts.speak({ turnId: effect.turnId, text: effect.text })
      if (spoken.spoken) return
      setTimeout(() => finishTts(sessionId, effect.turnId), 600)
      return
    }

    case 'stopSpeak': {
      tts.interrupt()
      tts.dropPresynth()
      state.deps.emit({
        type: 'tts:finished',
        turnId: effect.turnId ?? state.snapshot.currentTurnId ?? ''
      })
      return
    }

    case 'listen':
      state.deps.emit({ type: 'listening:on', turnId: effect.turnId })
      return

    case 'stopListen':
      return

    case 'transcribe':
      state.deps.emit({ type: 'listening:off', turnId: effect.turnId, reason: 'released' })
      state.deps.emit({
        type: 'notice',
        level: 'info',
        message: '正在识别…'
      })
      return

    case 'commitAnswer': {
      if (effect.turn.answer) {
        state.deps.emit({
          type: 'answer:committed',
          turnId: effect.turn.id,
          text: effect.turn.answerDisplay ?? effect.turn.answer,
          source: effect.turn.answerSource
        })
        if (effect.turn.followupDepth === 0) {
          const intents = state.planning?.getState().intents ?? []
          const target = intents.find((i) => i.status === 'asked' && i.id === effect.turn.intentId)
          const intentId = target?.id ?? intents.find((i) => i.status === 'asked')?.id
          if (intentId) void state.intentSync?.complete(sessionId, intentId)
        }
      }
      return
    }

    case 'scoreAsync': {
      void runScoringAsync(sessionId, effect.turn)
      return
    }

    case 'followupByRule': {
      const q = await generateFollowup({
        cfg: state.deps.llmConfig(),
        turn: effect.turn,
        reason: effect.reason,
        hint: effect.hint,
        plannedTurns: state.snapshot.plannedTurns,
        briefing: briefingOf(state)
      })

      if (!q) {
        state.deps.emit({ type: 'notice', level: 'warn', message: '追问生成失败，进入下一题' })
        await prepareNextTurn(sessionId, state.snapshot.phase)
        return
      }

      state.deps.emit({
        type: 'followup:planned',
        turnId: effect.turn.id,
        depth: effect.turn.followupDepth + 1
      })
      dispatch(sessionId, { type: 'FOLLOWUP', turnId: effect.turn.id, question: q })
      return
    }

    case 'nextTurn':
      await reviewBeforeNextTurn(sessionId)
      await prepareNextTurn(sessionId, effect.phase)
      return

    case 'finish':
      state.deps.emit({
        type: 'session:finished',
        sessionId,
        reportId: `report-${sessionId}`
      })
      return

    case 'close':
      state.deps.emit({
        type: 'session:closed',
        sessionId
      })
      return

    case 'interrupt':
      state.deps.emit({
        type: 'session:interrupted',
        sessionId
      })
      return
  }
}

function turnInput(
  state: RunnerState,
  phase: Phase,
  idx: number,
  followupDepth: number
): Parameters<typeof buildTurn>[0] {
  return {
    sessionId: state.snapshot.sessionId,
    profileId: state.snapshot.profileId,
    phase,
    idx,
    followupDepth,
    withVoice: state.snapshot.withVoice,
    followupLevel: state.snapshot.followupLevel,
    plannedTurns: state.snapshot.plannedTurns,
    turns: state.snapshot.turns,
    briefing: briefingOf(state),
    deps: state.deps
  }
}

function briefingOf(state: RunnerState): ScenarioBriefing {
  const config = state.snapshot.effectiveConfig
  const taught = readScenarioTeaching(state.snapshot.scenarioSnapshot)
  return {
    scenarioName: config.scenario_name,
    objectives: taught.objectives,
    dimensions: taught.dimensions,
    followUpRules: config.follow_up_rules,
    followUpDepth: config.follow_up_depth
  }
}

async function reviewBeforeNextTurn(sessionId: string): Promise<void> {
  const state = runners.get(sessionId)
  if (!state?.planning) return
  const answered = state.snapshot.turns.filter((t) => t.followupDepth === 0).length
  const remaining = Math.max(0, state.snapshot.plannedTurns - answered)
  try {
    await state.planning.review({ remainingBaseQuestions: remaining })
  } catch (err) {
    console.warn('[runner] 窗口复核失败', (err as Error).message)
  }
}

async function prepareFirstTurn(sessionId: string): Promise<void> {
  const state = runners.get(sessionId)
  if (!state) return

  const built = await buildTurn(turnInput(state, 'intro', 1, 0))
  const turn = built && built.turn.question ? built.turn : null
  if (!turn) {
    const failure = built?.failure
    const message = failure
      ? `准备第一题失败：${failure.message}`
      : '准备第一题失败，请检查 API Key 与资料'
    dispatch(sessionId, {
      type: 'ERROR',
      code: failure?.code ?? 'PREPARE_FAILED',
      message,
      recoverable: true
    })
    state.deps.emit({
      type: 'session:error',
      code: failure?.code ?? 'PREPARE_FAILED',
      message,
      recoverable: true
    })
    return
  }

  if (built) {
    if (built.qa) state.qaByTurn.set(built.turn.id, built.qa)
    state.chunksByTurn.set(
      built.turn.id,
      built.chunks.slice(0, 6).map((c) => ({ id: c.id, kind: c.kind, text: c.text }))
    )
  }

  state.deps.emit({
    type: 'session:ready',
    sessionId,
    plannedTurns: state.snapshot.plannedTurns,
    phase: turn.phase
  })

  dispatch(sessionId, { type: 'PREPARED', firstTurn: turn })
}

async function prepareNextTurn(sessionId: string, phase: Phase): Promise<void> {
  const state = runners.get(sessionId)
  if (!state) return
  const __t = Date.now()
  const idx = state.snapshot.turns.filter((t) => t.followupDepth === 0).length + 1
  const built = await buildTurn(turnInput(state, phase, idx, 0))
  const turn = built && built.turn.question ? built.turn : null

  if (!turn) {
    const failure = built?.failure
    const message = failure ? `出题失败：${failure.message}` : '出题失败，可以重试或结束面试'
    dispatch(sessionId, {
      type: 'ERROR',
      code: failure?.code ?? 'PLAN_FAILED',
      message,
      recoverable: true
    })
    state.deps.emit({
      type: 'session:error',
      code: failure?.code ?? 'PLAN_FAILED',
      message,
      recoverable: true
    })
    return
  }

  if (built) {
    if (built.qa) state.qaByTurn.set(built.turn.id, built.qa)
    state.chunksByTurn.set(
      built.turn.id,
      built.chunks.slice(0, 6).map((c) => ({ id: c.id, kind: c.kind, text: c.text }))
    )
  }

  console.log('[T] 出题（检索+LLM）总计 ' + (Date.now() - __t) + 'ms')
  dispatch(sessionId, { type: 'NEXT_TURN', turn })
}

function scoringDimensions(): ScoringDimension[] {
  return defaultScoringDimensions()
}

async function runScoringAsync(sessionId: string, turn: Turn): Promise<void> {
  const state = runners.get(sessionId)
  if (!state) return

  const baseChunks = state.chunksByTurn.get(turn.id) ?? []

  const t = Date.now()
  try {
    const score = await scoreOneTurn({
      cfg: state.deps.scoreConfig(),
      turn,
      dimensions: scoringDimensions(),
      baseline: { baseChunks },
      validateEvidence: state.deps.validateEvidence
    })

    if (!score) {
      console.warn('[T] 旁路评分失败（不影响对话）')
      return
    }

    const st = runners.get(sessionId)
    if (st) {
      st.snapshot = {
        ...st.snapshot,
        scores: [...st.snapshot.scores.filter((s) => s.turnId !== turn.id), score]
      }
    }
    console.log(
      '[T] 旁路评分完成 ' +
        (Date.now() - t) +
        'ms（不阻塞对话）' +
        (score.scoringFailed ? ' - 本题 scoring_failed' : '')
    )
  } catch (err) {
    console.warn('[T] 旁路评分异常（不影响对话）:', (err as Error).message)
  }
}
