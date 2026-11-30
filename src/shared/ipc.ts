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
