export type ErrorCode =
  | 'NO_API_KEY'
  | 'AUTH_FAILED'
  | 'RATE_LIMITED'
  | 'NETWORK'
  | 'PARSE_FAILED'
  | 'NO_PROFILE'
  | 'NO_JD'
  | 'NO_RESUME'
  | 'BAD_STATE'
  | 'ASR_UNAVAILABLE'
  | 'MODEL_OUTPUT_INVALID'
  | 'BAD_PARAMS'
  | 'UNKNOWN_METHOD'
  | 'NOT_FOUND'
  | 'DB_LOCKED'
  | 'INTERNAL'
  | 'UNKNOWN'

export type Result<T> =
  { ok: true; data: T } | { ok: false; code: ErrorCode | string; message: string }

export type SessionEventPayload =
  | { type: 'session:ready'; sessionId: string; plannedTurns: number; phase: string }
  | { type: 'phase:changed'; phase: string; label: string }
  | {
      type: 'question:start'
      turnId: string
      idx: number
      phase: string
      text: string
      speaking: boolean
    }
  | { type: 'question:done'; turnId: string }
  | { type: 'tts:started'; turnId: string }
  | { type: 'tts:finished'; turnId: string }
  | { type: 'listening:on'; turnId: string }
  | { type: 'listening:off'; turnId: string; reason: 'released' | 'timeout' | 'cancel' }
  | { type: 'answer:committed'; turnId: string; text: string; source: 'voice' | 'text' }
  | { type: 'followup:planned'; turnId: string; depth: number }
  | { type: 'session:finished'; sessionId: string; reportId: string }
  | { type: 'session:closed'; sessionId: string }
  | { type: 'session:interrupted'; sessionId: string }
  | { type: 'session:error'; code: string; message: string; recoverable: boolean }
  | { type: 'notice'; level: 'info' | 'warn' | 'error'; message: string }
