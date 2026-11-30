import { randomUUID } from 'node:crypto'
import type { LlmConfig } from '../llm/deepseek'
import * as tts from '../voice/tts'
import { createSnapshot, reduce } from './machine'
import { createSentenceBuffer, generateFollowup, generateQuestion } from './questions'
import { scoreOneTurn } from './scorer'
import type {
  DimensionScore,
  Phase,
  SessionAction,
  SessionEffect,
  SessionSnapshot,
  Turn,
  TurnScore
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
    dimensions: (DimensionScore & { invalid?: boolean })[]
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

export type SessionEventOut =
  | { type: 'session:ready'; sessionId: string; plannedTurns: number; phase: Phase }
  | { type: 'phase:changed'; phase: Phase; label: string }
  | {
      type: 'question:start'
      turnId: string
      idx: number
      phase: Phase
      text: string
      speaking: boolean
    }
  | { type: 'question:done'; turnId: string }
  | { type: 'tts:started'; turnId: string }
  | { type: 'tts:finished'; turnId: string }
  | { type: 'listening:on'; turnId: string }
  | { type: 'listening:off'; turnId: string; reason: 'released' | 'timeout' | 'cancel' }
  | { type: 'answer:committed'; turnId: string; text: string; source: 'voice' | 'text' }
  | { type: 'turn:scored'; turnId: string }
  | { type: 'followup:planned'; turnId: string; depth: number }
  | { type: 'session:finished'; sessionId: string; reportId: string }
  | { type: 'session:error'; code: string; message: string; recoverable: boolean }
  | { type: 'notice'; level: 'info' | 'warn' | 'error'; message: string }

interface RunnerState {
  snapshot: SessionSnapshot
  deps: RunnerDeps
  qaByTurn: Map<string, { id: string; answer: string; keyPoints?: string[] }>
  chunksByTurn: Map<string, { id: string; text: string }[]>
  lastChunks: Map<string, { id: string; kind: string; text: string }[]>
}

const runners = new Map<string, RunnerState>()

export function startSession(args: {
  deps: RunnerDeps
  profileId: string
  preset: 'quick' | 'standard'
  followupLevel: 'gentle' | 'standard' | 'pressure'
  withVoice: boolean
}): string {
  const sessionId = randomUUID()

  const snapshot = createSnapshot({
    sessionId,
    profileId: args.profileId,
    preset: args.preset,
    followupLevel: args.followupLevel,
    withVoice: args.withVoice
  })

  const state: RunnerState = {
    snapshot,
    deps: args.deps,
    qaByTurn: new Map(),
    chunksByTurn: new Map(),
    lastChunks: new Map()
  }
  runners.set(sessionId, state)

  dispatch(sessionId, { type: 'START' })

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

  for (const eff of effects) {
    void applyEffect(sessionId, eff)
  }

  return next
}

export function getSnapshot(sessionId: string): SessionSnapshot | null {
  return runners.get(sessionId)?.snapshot ?? null
}

export function endSession(sessionId: string): void {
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

    case 'askQuestion':
      state.deps.emit({
        type: 'question:start',
        turnId: effect.turn.id,
        idx: effect.turn.idx,
        phase: effect.turn.phase,
        text: effect.turn.question,
        speaking: state.snapshot.withVoice
      })
      state.deps.emit({ type: 'question:done', turnId: effect.turn.id })
      return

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
        plannedTurns: state.snapshot.plannedTurns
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

    case 'score': {
      console.warn('[T] 收到废弃的 score effect，走阻塞式评分（不应出现）')
      const t = Date.now()
      await runScoring(sessionId, effect.turn)
      console.log('[T] 评分阶段总计 ' + (Date.now() - t) + 'ms')
      return
    }

    case 'nextTurn':
      await prepareNextTurn(sessionId, effect.phase)
      return

    case 'finish':
      state.deps.emit({
        type: 'session:finished',
        sessionId,
        reportId: `report-${sessionId}`
      })
      return

    case 'abort':
      state.deps.emit({
        type: 'session:finished',
        sessionId,
        reportId: `report-${sessionId}`
      })
      return
  }
}

async function prepareFirstTurn(sessionId: string): Promise<void> {
  const state = runners.get(sessionId)
  if (!state) return

  const turn = await buildTurn(state, 'intro', 1, 0)
  if (!turn) {
    dispatch(sessionId, {
      type: 'ERROR',
      code: 'PREPARE_FAILED',
      message: '准备第一题失败，请检查 API Key 与资料',
      recoverable: true
    })
    state.deps.emit({
      type: 'session:error',
      code: 'PREPARE_FAILED',
      message: '准备第一题失败，请检查 API Key 与资料',
      recoverable: true
    })
    return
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
  const turn = await buildTurn(state, phase, idx, 0)

  if (!turn) {
    dispatch(sessionId, {
      type: 'ERROR',
      code: 'PLAN_FAILED',
      message: '出题失败，可以重试或结束面试',
      recoverable: true
    })
    state.deps.emit({
      type: 'session:error',
      code: 'PLAN_FAILED',
      message: '出题失败，可以重试或结束面试',
      recoverable: true
    })
    return
  }

  console.log('[T] 出题（检索+LLM）总计 ' + (Date.now() - __t) + 'ms')
  dispatch(sessionId, { type: 'NEXT_TURN', turn })
}

async function buildTurn(
  state: RunnerState,
  phase: Phase,
  idx: number,
  followupDepth: number
): Promise<Turn | null> {
  const kinds: ('jd' | 'resume' | 'qa')[] =
    phase === 'jd_skill'
      ? ['jd', 'resume', 'qa']
      : phase === 'resume_deep'
        ? ['resume', 'jd', 'qa']
        : ['jd', 'resume', 'qa']

  const lastAnswer = [...state.snapshot.turns].reverse().find((t) => t.answer)?.answer ?? ''
  const query = lastAnswer
    ? `${PHASE_LABEL_OF(phase)} ${lastAnswer.slice(0, 80)}`
    : PHASE_LABEL_OF(phase)

  let chunks: { id: string; kind: string; text: string }[] = []
  try {
    chunks = await state.deps.retrieve({
      profileId: state.snapshot.profileId,
      query,
      kinds,
      topK: 6
    })
  } catch (err) {
    console.warn('[runner] 检索失败', (err as Error).message)
  }

  const turnId = `${state.snapshot.sessionId}-t${idx}${followupDepth > 0 ? `-f${followupDepth}` : ''}`

  const voiceOn = state.snapshot.withVoice
  let presynthStarted = false
  let streamedText = ''
  let presynthRest = ''
  const sentences = createSentenceBuffer((piece) => {
    if (!presynthStarted) {
      presynthStarted = true
      tts.presynth(turnId, piece)
    } else {
      presynthRest += piece
    }
  })

  const planned = await generateQuestion({
    cfg: state.deps.llmConfig(),
    onQuestionText: voiceOn
      ? (delta) => {
          streamedText += delta
          sentences.feed(delta)
        }
      : undefined,
    phase,
    chunks,
    historyQuestions: state.snapshot.turns
      .filter((t) => t.followupDepth === 0)
      .map((t) => t.question),
    turn: {
      id: turnId,
      sessionId: state.snapshot.sessionId,
      idx,
      phase,
      question: '',
      questionSources: [],
      answerSource: 'voice',
      followupDepth,
      skipped: false
    },
    plannedTurns: state.snapshot.plannedTurns,
    level: state.snapshot.followupLevel
  })

  if (planned && presynthStarted) {
    sentences.flush()
    if (presynthRest) tts.appendSynth(turnId, presynthRest)
    tts.endSynth(turnId)
    const norm = (s: string): string => s.replace(/\s+/g, '')
    if (norm(streamedText) !== norm(planned.question)) {
      console.warn('[T] 流式题面与最终文本不一致，丢弃预合成')
      tts.dropPresynth(turnId)
      presynthStarted = false
    }
  }

  if (!planned) {
    tts.dropPresynth(turnId)
    return null
  }

  let qaItemId: string | undefined
  if (state.deps.matchQa) {
    try {
      const hit = await state.deps.matchQa({
        profileId: state.snapshot.profileId,
        question: planned.question
      })
      if (hit) {
        qaItemId = hit.id
        state.qaByTurn.set(turnId, hit)
      }
    } catch {}
  }

  state.chunksByTurn.set(
    turnId,
    chunks.slice(0, 6).map((c) => ({ id: c.id, text: c.text }))
  )
  state.lastChunks.set(turnId, chunks)

  return {
    id: turnId,
    sessionId: state.snapshot.sessionId,
    idx,
    phase,
    question: planned.question,
    questionSources: planned.sources,
    qaItemId,
    answerSource: 'voice',
    followupDepth,
    skipped: false
  }
}

async function runScoringAsync(sessionId: string, turn: Turn): Promise<void> {
  const state = runners.get(sessionId)
  if (!state) return

  const qa = state.qaByTurn.get(turn.id)
  const baseChunks = state.chunksByTurn.get(turn.id) ?? []

  const t = Date.now()
  try {
    const score = await scoreOneTurn({
      cfg: state.deps.scoreConfig(),
      turn,
      baseline: {
        qaAnswer: qa?.answer ?? null,
        baseChunks,
        keyPoints: qa?.keyPoints
      },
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

async function runScoring(sessionId: string, turn: Turn): Promise<void> {
  const state = runners.get(sessionId)
  if (!state) return

  const qa = state.qaByTurn.get(turn.id)
  const baseChunks = state.chunksByTurn.get(turn.id) ?? []

  const score = await scoreOneTurn({
    cfg: state.deps.scoreConfig(),
    turn,
    baseline: {
      qaAnswer: qa?.answer ?? null,
      baseChunks,
      keyPoints: qa?.keyPoints
    },
    validateEvidence: state.deps.validateEvidence
  })

  if (!score) {
    state.deps.emit({
      type: 'session:error',
      code: 'SCORE_FAILED',
      message: '评分失败，本题不计分',
      recoverable: true
    })
    advanceAfterScore(sessionId, turn, {
      turnId: turn.id,
      dimensions: [],
      qaHit: !!qa,
      scoringFailed: true
    })
    return
  }

  state.deps.emit({ type: 'turn:scored', turnId: turn.id })

  dispatch(sessionId, { type: 'SCORED', turnId: turn.id, score })

  await maybeFollowup(sessionId, turn, score)
}

function advanceAfterScore(sessionId: string, turn: Turn, score: TurnScore): void {
  dispatch(sessionId, { type: 'SCORED', turnId: turn.id, score })
  void turn
}

async function maybeFollowup(sessionId: string, turn: Turn, score: TurnScore): Promise<void> {
  void score
  const state = runners.get(sessionId)
  if (!state) return
  if (state.snapshot.state !== 'scoring') return

  const question = await generateFollowup({
    cfg: state.deps.llmConfig(),
    turn,
    reason: 'vague',
    hint: '追出一个更具体的细节',
    plannedTurns: state.snapshot.plannedTurns
  })

  if (!question) {
    const phase = state.snapshot.phase
    state.deps.emit({
      type: 'notice',
      level: 'warn',
      message: '追问生成失败，进入下一题'
    })
    await prepareNextTurn(sessionId, phase)
    return
  }

  state.deps.emit({
    type: 'followup:planned',
    turnId: turn.id,
    depth: turn.followupDepth + 1
  })
  dispatch(sessionId, { type: 'FOLLOWUP', turnId: turn.id, question })
}

const PHASE_LABEL_OF = (p: Phase): string =>
  ({
    intro: '自我介绍',
    resume_deep: '项目经历 具体做了什么 难点',
    jd_skill: '岗位要求 技术能力',
    behavior: '团队协作 冲突 失败经历',
    closing: '你有什么想问的'
  })[p]
