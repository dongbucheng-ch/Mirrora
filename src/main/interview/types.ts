export type SessionState =
  | 'created'
  | 'preparing'
  | 'asking'
  | 'listening'
  | 'transcribing'
  | 'evaluating'
  | 'finished'
  | 'closed'
  | 'interrupted'
  | 'failed'
  | 'error'

export type Phase = 'intro' | 'resume_deep' | 'jd_skill' | 'behavior' | 'closing'

export type { Preset } from '../../shared/engine'

export type { FollowupLevel }

export type AnswerSource = 'voice' | 'text'

import type { DimensionScore, FollowupLevel, Preset } from '../../shared/engine'
import type { EffectiveConfig, ScenarioSnapshot } from '../../shared/interview-config'
export type { Dimension, DimensionScore, Evidence, EvidenceSource } from '../../shared/engine'

export interface Turn {
  id: string
  sessionId: string
  idx: number
  questionNo?: number
  intentId?: string | null
  phase: Phase
  question: string
  questionSources: string[]
  qaItemId?: string
  answer?: string
  answerDisplay?: string
  answerSource: AnswerSource
  followupDepth: number
  skipped: boolean
}

export interface TurnScore {
  turnId: string
  dimensions: DimensionScore[]
  keyPoints?: { point: string; hit: boolean }[]
  qaHit: boolean
  scoringFailed?: boolean
}

export interface SessionSnapshot {
  sessionId: string
  profileId: string
  workspaceId: string
  scenarioId: string | null
  scenarioSnapshot: ScenarioSnapshot | null
  effectiveConfig: EffectiveConfig
  state: SessionState
  phase: Phase
  preset: Preset
  followupLevel: FollowupLevel
  withVoice: boolean
  generation?: number

  plannedTurns: number
  turns: Turn[]
  currentTurnId: string | null
  scores: TurnScore[]

  phaseUsed: Record<Phase, number>
  consecutiveFollowups: number

  error?: { code: string; message: string; recoverable: boolean }
  terminationReason?: 'completed' | 'user' | 'error'
}

export type SessionAction =
  | { type: 'START' }
  | { type: 'PREPARED'; firstTurn: Turn }
  | { type: 'TTS_DONE'; turnId: string }
  | { type: 'PTT_DOWN'; turnId: string }
  | { type: 'PTT_UP'; turnId: string }
  | {
      type: 'ASR_FINAL'
      turnId: string
      text: string
      confidence?: number
      displayText?: string
    }
  | { type: 'TYPE_ANSWER'; turnId: string; text: string; displayText?: string }
  | { type: 'FOLLOWUP'; turnId: string; question: string }
  | { type: 'NEXT_TURN'; turn: Turn }
  | { type: 'FINISH'; reason: 'completed' | 'user' | 'error' }
  | { type: 'CLOSE' }
  | { type: 'INTERRUPT' }
  | { type: 'ERROR'; code: string; message: string; recoverable: boolean }

export type SessionEffect =
  | { kind: 'askQuestion'; turn: Turn }
  | { kind: 'speak'; turnId: string; text: string }
  | { kind: 'stopSpeak'; turnId?: string }
  | { kind: 'listen'; turnId: string }
  | { kind: 'stopListen' }
  | { kind: 'transcribe'; turnId: string }
  | { kind: 'commitAnswer'; turn: Turn }
  | { kind: 'scoreAsync'; turn: Turn }
  | { kind: 'followupByRule'; turn: Turn; reason: string; hint: string }
  | { kind: 'nextTurn'; phase: Phase }
  | { kind: 'finish'; reason: 'completed' | 'user' | 'error' }
  | { kind: 'close' }
  | { kind: 'interrupt' }
  | { kind: 'notice'; level: 'info' | 'warn' | 'error'; message: string }

export interface ReduceResult {
  next: SessionSnapshot
  effects: SessionEffect[]
}
