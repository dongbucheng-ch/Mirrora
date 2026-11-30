export type SessionState =
  | 'created'
  | 'preparing'
  | 'asking'
  | 'listening'
  | 'transcribing'
  | 'scoring'
  | 'finished'
  | 'aborted'
  | 'error'

export type Phase = 'intro' | 'resume_deep' | 'jd_skill' | 'behavior' | 'closing'

export type { Preset } from '../../shared/engine'

export type FollowupLevel = 'gentle' | 'standard' | 'pressure'

export type AnswerSource = 'voice' | 'text'

import type { DimensionScore, Preset } from '../../shared/engine'
export type { Dimension, DimensionScore, Evidence, EvidenceSource } from '../../shared/engine'

export interface Turn {
  id: string
  sessionId: string
  idx: number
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
  state: SessionState
  phase: Phase
  preset: Preset
  followupLevel: FollowupLevel
  withVoice: boolean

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
  | { type: 'SCORED'; turnId: string; score: TurnScore }
  | { type: 'FOLLOWUP'; turnId: string; question: string }
  | { type: 'NEXT_TURN'; turn: Turn }
  | { type: 'SKIP'; turnId: string }
  | { type: 'FINISH'; reason: 'completed' | 'user' }
  | { type: 'ABORT' }
  | { type: 'ERROR'; code: string; message: string; recoverable: boolean }

export type SessionEffect =
  | { kind: 'askQuestion'; turn: Turn }
  | { kind: 'speak'; turnId: string; text: string }
  | { kind: 'stopSpeak'; turnId?: string }
  | { kind: 'listen'; turnId: string }
  | { kind: 'stopListen' }
  | { kind: 'transcribe'; turnId: string }
  | { kind: 'score'; turn: Turn }
  | { kind: 'commitAnswer'; turn: Turn }
  | { kind: 'scoreAsync'; turn: Turn }
  | { kind: 'followupByRule'; turn: Turn; reason: string; hint: string }
  | { kind: 'nextTurn'; phase: Phase }
  | { kind: 'finish'; reason: 'completed' | 'user' }
  | { kind: 'abort' }
  | { kind: 'notice'; level: 'info' | 'warn' | 'error'; message: string }

export interface ReduceResult {
  next: SessionSnapshot
  effects: SessionEffect[]
}
