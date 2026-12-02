import type { EffectiveConfig, ScenarioSnapshot } from '../../shared/interview-config'
import {
  type Phase,
  type SessionState,
  type ReduceResult,
  type SessionAction,
  type SessionSnapshot,
  type Turn
} from './types'
import { decideFollowup, isQuotaFull, nextPhase } from './planner'
import { deriveQuota } from './phase-quota'
import { getInterviewFlags } from './flags'

export function createSnapshot(args: {
  sessionId: string
  workspaceId: string
  scenarioId: string | null
  scenarioSnapshot: ScenarioSnapshot | null
  effectiveConfig: EffectiveConfig
  preset: 'quick' | 'standard'
  followupLevel: 'gentle' | 'standard' | 'pressure'
  withVoice: boolean
  focusPhases?: Phase[]
}): SessionSnapshot {
  return {
    sessionId: args.sessionId,
    profileId: args.workspaceId,
    workspaceId: args.workspaceId,
    scenarioId: args.scenarioId,
    scenarioSnapshot: args.scenarioSnapshot,
    effectiveConfig: args.effectiveConfig,
    state: 'created',
    phase: 'intro',
    preset: args.preset,
    followupLevel: args.followupLevel,
    withVoice: args.withVoice,
    plannedTurns: args.effectiveConfig.question_count,
    phaseQuota: deriveQuota(args.effectiveConfig.question_count, args.focusPhases),
    turns: [],
    currentTurnId: null,
    scores: [],
    phaseUsed: { intro: 0, resume_deep: 0, jd_skill: 0, behavior: 0, closing: 0 },
    consecutiveFollowups: 0
  }
}

export function reduce(snapshot: SessionSnapshot, action: SessionAction): ReduceResult {
  const TERMINAL: SessionState[] = ['finished', 'closed', 'interrupted', 'failed']
  if (snapshot.state === 'error') {
    if (action.type === 'FINISH') {
      return {
        next: {
          ...snapshot,
          state: 'finished',
          currentTurnId: null,
          terminationReason: action.reason
        },
        effects: [{ kind: 'stopListen' }, { kind: 'finish', reason: action.reason }]
      }
    }
    if (action.type === 'CLOSE') {
      return {
        next: { ...snapshot, state: 'closed', currentTurnId: null, terminationReason: 'user' },
        effects: [{ kind: 'stopListen' }, { kind: 'stopSpeak' }, { kind: 'close' }]
      }
    }
    if (action.type === 'INTERRUPT') {
      return {
        next: {
          ...snapshot,
          state: 'interrupted',
          currentTurnId: null,
          terminationReason: 'error'
        },
        effects: [{ kind: 'stopListen' }, { kind: 'stopSpeak' }, { kind: 'interrupt' }]
      }
    }
    if (action.type === 'ERROR') {
      return {
        next: {
          ...snapshot,
          state: action.recoverable ? 'error' : 'failed',
          error: { code: action.code, message: action.message, recoverable: action.recoverable }
        },
        effects: [{ kind: 'stopListen' }]
      }
    }
    return ignore(snapshot, action, '会话已出错，只能结束')
  }

  if (TERMINAL.includes(snapshot.state)) {
    if (action.type === 'ERROR') {
      return {
        next: {
          ...snapshot,
          state: 'error',
          error: { code: action.code, message: action.message, recoverable: action.recoverable }
        },
        effects: [{ kind: 'stopListen' }]
      }
    }
    return ignore(snapshot, action, '会话已结束')
  }

  switch (action.type) {
    case 'START': {
      if (snapshot.state !== 'created') {
        return ignore(snapshot, action, `START 只在 created 有效，当前 ${snapshot.state}`)
      }
      return {
        next: { ...snapshot, state: 'preparing' },
        effects: []
      }
    }

    case 'PREPARED': {
      if (snapshot.state !== 'preparing') {
        return ignore(snapshot, action, `PREPARED 只在 preparing 有效，当前 ${snapshot.state}`)
      }
      const turn = action.firstTurn
      return {
        next: {
          ...snapshot,
          state: 'asking',
          phase: turn.phase,
          turns: [turn],
          currentTurnId: turn.id,
          phaseUsed: bumpPhaseUsed(snapshot.phaseUsed, turn.phase)
        },
        effects: [
          { kind: 'askQuestion', turn },
          { kind: 'speak', turnId: turn.id, text: turn.question }
        ]
      }
    }

    case 'TTS_DONE': {
      if (snapshot.state !== 'asking') {
        return ignore(snapshot, action, `TTS_DONE 只在 asking 有效，当前 ${snapshot.state}`)
      }
      if (action.turnId !== snapshot.currentTurnId) {
        return ignore(snapshot, action, 'TTS_DONE 的 turnId 与当前题不符')
      }
      if (!snapshot.withVoice) {
        return { next: { ...snapshot, state: 'listening' }, effects: [] }
      }
      return {
        next: { ...snapshot, state: 'listening' },
        effects: [{ kind: 'listen', turnId: action.turnId }]
      }
    }

    case 'PTT_DOWN': {
      if (snapshot.state === 'asking') {
        return {
          next: { ...snapshot, state: 'listening' },
          effects: [{ kind: 'stopSpeak', turnId: snapshot.currentTurnId ?? undefined }]
        }
      }
      if (snapshot.state !== 'listening') {
        return ignore(
          snapshot,
          action,
          `PTT_DOWN 只在 listening/asking 有效，当前 ${snapshot.state}`
        )
      }
      return { next: snapshot, effects: [] }
    }

    case 'PTT_UP': {
      if (snapshot.state !== 'listening') {
        return ignore(snapshot, action, `PTT_UP 只在 listening 有效，当前 ${snapshot.state}`)
      }
      return {
        next: { ...snapshot, state: 'transcribing' },
        effects: [{ kind: 'transcribe', turnId: action.turnId }]
      }
    }

    case 'ASR_FINAL': {
      if (snapshot.state !== 'transcribing') {
        return ignore(snapshot, action, `ASR_FINAL 只在 transcribing 有效，当前 ${snapshot.state}`)
      }
      const text = action.text.trim()
      if (!text) {
        return {
          next: { ...snapshot, state: 'listening' },
          effects: [
            { kind: 'notice', level: 'warn', message: '没听清，请再说一次' },
            { kind: 'listen', turnId: action.turnId }
          ]
        }
      }
      return commitAnswer(snapshot, action.turnId, text, 'voice', action.displayText)
    }

    case 'TYPE_ANSWER': {
      if (snapshot.state !== 'listening' && snapshot.state !== 'asking') {
        return ignore(
          snapshot,
          action,
          `TYPE_ANSWER 只在 asking/listening 有效，当前 ${snapshot.state}`
        )
      }
      const text = action.text.trim()
      if (!text) {
        return ignore(snapshot, action, '答案为空')
      }
      return commitAnswer(snapshot, action.turnId, text, 'text', action.displayText)
    }

    case 'FOLLOWUP': {
      if (snapshot.state !== 'evaluating' && snapshot.state !== 'asking') {
        return ignore(
          snapshot,
          action,
          `FOLLOWUP 只在 evaluating/asking 有效，当前 ${snapshot.state}`
        )
      }
      const current = findTurn(snapshot, action.turnId)
      if (!current) return ignore(snapshot, action, 'FOLLOWUP 找不到对应题目')

      const followupTurn: Turn = {
        id: `${current.id}-f${current.followupDepth + 1}`,
        sessionId: snapshot.sessionId,
        idx: current.idx,
        phase: current.phase,
        question: action.question,
        questionSources: current.questionSources,
        qaItemId: current.qaItemId,
        answerSource: 'voice',
        followupDepth: current.followupDepth + 1,
        skipped: false
      }

      return {
        next: {
          ...snapshot,
          state: 'asking',
          turns: [...snapshot.turns, followupTurn],
          currentTurnId: followupTurn.id,
          consecutiveFollowups: snapshot.consecutiveFollowups + 1
        },
        effects: [
          { kind: 'askQuestion', turn: followupTurn },
          { kind: 'speak', turnId: followupTurn.id, text: followupTurn.question }
        ]
      }
    }

    case 'NEXT_TURN': {
      const turn = action.turn
      return {
        next: {
          ...snapshot,
          state: 'asking',
          phase: turn.phase,
          turns: [...snapshot.turns, turn],
          currentTurnId: turn.id,
          phaseUsed: bumpPhaseUsed(snapshot.phaseUsed, turn.phase),
          consecutiveFollowups: 0
        },
        effects: [
          { kind: 'askQuestion', turn },
          { kind: 'speak', turnId: turn.id, text: turn.question }
        ]
      }
    }

    case 'FINISH': {
      return {
        next: {
          ...snapshot,
          state: 'finished',
          currentTurnId: null,
          terminationReason: action.reason
        },
        effects: [{ kind: 'stopListen' }, { kind: 'finish', reason: action.reason }]
      }
    }

    case 'CLOSE': {
      return {
        next: { ...snapshot, state: 'closed', currentTurnId: null, terminationReason: 'user' },
        effects: [{ kind: 'stopListen' }, { kind: 'stopSpeak' }, { kind: 'close' }]
      }
    }

    case 'INTERRUPT': {
      return {
        next: {
          ...snapshot,
          state: 'interrupted',
          currentTurnId: null,
          terminationReason: 'error'
        },
        effects: [{ kind: 'stopListen' }, { kind: 'stopSpeak' }, { kind: 'interrupt' }]
      }
    }

    case 'ERROR': {
      return {
        next: {
          ...snapshot,
          state: action.recoverable ? 'error' : 'failed',
          error: { code: action.code, message: action.message, recoverable: action.recoverable }
        },
        effects: [{ kind: 'stopListen' }]
      }
    }

    default:
      return ignore(snapshot, action, '未知动作')
  }
}

function ignore(snapshot: SessionSnapshot, action: SessionAction, why: string): ReduceResult {
  return {
    next: snapshot,
    effects: [{ kind: 'notice', level: 'warn', message: `已忽略 ${action.type}：${why}` }]
  }
}

function findTurn(snapshot: SessionSnapshot, turnId: string): Turn | undefined {
  return snapshot.turns.find((t) => t.id === turnId)
}

function bumpPhaseUsed(used: Record<Phase, number>, phase: Phase): Record<Phase, number> {
  return { ...used, [phase]: (used[phase] ?? 0) + 1 }
}

function commitAnswer(
  snapshot: SessionSnapshot,
  turnId: string,
  text: string,
  source: 'voice' | 'text',
  displayText?: string
): ReduceResult {
  const turns = snapshot.turns.map((t) =>
    t.id === turnId
      ? {
          ...t,
          answer: text,
          answerDisplay: displayText ?? text,
          answerSource: source
        }
      : t
  )
  const turn = turns.find((t) => t.id === turnId)
  if (!turn) {
    return ignore(snapshot, { type: 'ASR_FINAL', turnId, text }, '找不到对应题目')
  }

  const withAnswer: SessionSnapshot = { ...snapshot, turns }
  const decided = decideWithoutScore(withAnswer, turn)

  return {
    next: decided.next,
    effects: [
      { kind: 'commitAnswer' as const, turn },
      ...(getInterviewFlags().scoringEnabled ? [{ kind: 'scoreAsync' as const, turn }] : []),
      ...decided.effects
    ]
  }
}

function decideWithoutScore(snapshot: SessionSnapshot, turn: Turn): ReduceResult {
  if (isQuotaFull(snapshot.turns, snapshot.plannedTurns)) {
    return {
      next: {
        ...snapshot,
        state: 'finished',
        currentTurnId: null,
        terminationReason: 'completed'
      },
      effects: [{ kind: 'finish', reason: 'completed' }]
    }
  }

  if (!getInterviewFlags().followupEnabled) {
    const phase = nextPhase(snapshot.phaseQuota, snapshot.phaseUsed)
    return {
      next: { ...snapshot, state: 'asking', phase },
      effects: [{ kind: 'nextTurn', phase }]
    }
  }

  const decision = decideFollowup({
    turn,
    score: null,
    level: snapshot.followupLevel,
    maxDepth: snapshot.effectiveConfig.follow_up_depth,
    consecutiveFollowups: snapshot.consecutiveFollowups
  })

  console.log(
    '[T] 追问决策（规则模式）: ' +
      (decision.shouldFollowup
        ? '追问(' + decision.reason + ')'
        : '不追问(' + decision.reason + ')')
  )

  if (decision.shouldFollowup) {
    return {
      next: { ...snapshot, state: 'evaluating' },
      effects: [
        {
          kind: 'followupByRule',
          turn,
          reason: decision.reason,
          hint: decision.hint
        }
      ]
    }
  }

  const phase = nextPhase(snapshot.phaseQuota, snapshot.phaseUsed)
  return {
    next: { ...snapshot, state: 'asking', phase },
    effects: [{ kind: 'nextTurn', phase }]
  }
}
