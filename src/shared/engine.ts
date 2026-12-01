export interface EngineOk<T = unknown> {
  id: string | number | null
  ok: true
  data: T
}

export interface EngineFail {
  id: string | number | null
  ok: false
  error: {
    code: EngineErrorCode
    message: string
  }
}

export interface EngineEvent<T = unknown> {
  id: string | number | null
  event: 'progress'
  progress: T
}

export type EngineMessage<T = unknown> = EngineOk<T> | EngineFail | EngineEvent<T>

export type EngineErrorCode =
  | 'BAD_PARAMS'
  | 'UNKNOWN_METHOD'
  | 'PARSE_FAILED'
  | 'NOT_FOUND'
  | 'DB_LOCKED'
  | 'CONFLICT'
  | 'INTERNAL'

export interface EngineRequest<P = Record<string, unknown>> {
  id: string
  method: string
  params?: P
}

export type Preset = 'quick' | 'standard'

export type FollowupLevel = 'gentle' | 'standard' | 'pressure'

export type Phase = 'intro' | 'resume_deep' | 'jd_skill' | 'behavior' | 'closing'

export type DocKind = 'jd' | 'resume' | 'qa'

export type DocStatus = 'pending' | 'parsing' | 'chunking' | 'indexing' | 'ready' | 'failed'

export type DocIngestItem =
  | {
      path: string
      ok: true
      documentId: string
      chunkCount: number
      qaCount: number
      charCount: number
      questionCount: number
      emptyAnswerCount: number
      duplicateCount: number
      warnings: string[]
    }
  | { path: string; ok: false; message: string }

export interface DocumentMeta {
  id: string
  kind: DocKind
  filename: string
  mime: string | null
  bytes: number
  charCount: number
  chunkCount: number
  status: DocStatus
  error: string | null
  createdAt: string
  workspaceId?: string | null
  sourcePath?: string | null
  unattached?: boolean
}

export interface Profile {
  id: string
  name: string
  targetRole: string | null
  createdAt: string
  updatedAt: string
}

export interface ProfileSummary extends Profile {
  hasJd: boolean
  resumeCount: number
  qaCount: number
}

export interface DocProgressEvent {
  path: string
  status: string
  progress: number
}

export interface EngineMethods {
  'engine.manifest': {
    params: Record<string, never>
    result: { methods: string[] }
  }

  ping: {
    params: Record<string, never>
    result: { pong: true }
  }

  'db.migrate': {
    params: { dbPath: string }
    result: { userVersion: number; tables: string[] }
  }

  'profile.save': {
    params: {
      dbPath: string
      profile: { id?: string; name: string; targetRole?: string | null }
    }
    result: {
      profile: {
        id: string
        name: string
        targetRole: string | null
        createdAt: string
        updatedAt: string
      }
    }
  }

  'profile.delete': {
    params: { dbPath: string; profileId: string }
    result: { deleted: true }
  }

  'profile.list': {
    params: { dbPath: string }
    result: { profiles: ProfileSummary[] }
  }

  'doc.ingest': {
    params: {
      dbPath: string
      workspaceId: string
      kind: DocKind
      path: string
      sourcePath?: string
    }
    result: {
      documentId: string
      chunkCount: number
      qaCount: number
      charCount: number
      questionCount: number
      emptyAnswerCount: number
      duplicateCount: number
      warnings: string[]
    }
  }

  'doc.ingestFolder': {
    params: { dbPath: string; workspaceId: string; kind: DocKind; path: string }
    result: {
      imported: {
        path: string
        documentId: string
        chunkCount: number
        charCount: number
        qaCount: number
        questionCount: number
        emptyAnswerCount: number
        duplicateCount: number
        warnings: string[]
      }[]
      failed: { path: string; reason: string }[]
    }
  }

  'doc.list': {
    params: { dbPath: string; workspaceId: string }
    result: { documents: DocumentMeta[] }
  }

  'doc.preview': {
    params: { dbPath: string; documentId: string; limit?: number }
    result: { chunks: { ordinal: number; text: string }[] }
  }

  'doc.delete': {
    params: { dbPath: string; documentId: string }
    result: { deleted: true }
  }

  'retrieval.search': {
    params: {
      dbPath: string
      workspaceId: string
      query: string
      kinds?: DocKind[]
      topK?: number
    }
    result: { chunks: RetrievedChunk[] }
  }

  'text.postprocess': {
    params: {
      dbPath: string
      profileId?: string
      text: string
      correct?: boolean
    }
    result: {
      text: string
      raw: string
      corrections: [string, string][]
    }
  }

  'text.invalidateLexicon': {
    params: Record<string, never>
    result: { cleared: true }
  }

  'workspace.save': {
    params: {
      dbPath: string
      workspace: { id?: string; name: string; scenarioId?: string | null }
    }
    result: { workspace: Workspace }
  }

  'workspace.list': {
    params: { dbPath: string }
    result: { workspaces: Workspace[] }
  }

  'workspace.delete': {
    params: { dbPath: string; workspaceId: string; force?: boolean }
    result: { deleted: true }
  }

  'scenario.save': {
    params: {
      dbPath: string
      scenario: {
        id?: string
        name: string
        version: string
        category?: string | null
        role?: string | null
        seniority?: string | null
        config: Record<string, unknown>
      }
    }
    result: { scenario: Scenario }
  }

  'scenario.list': {
    params: { dbPath: string }
    result: { scenarios: Scenario[] }
  }

  'scenario.get': {
    params: { dbPath: string; scenarioId: string }
    result: { scenario: Scenario }
  }

  'scenario.usage': {
    params: { dbPath: string; scenarioId: string }
    result: { workspaces: ScenarioUsageEntry[] }
  }

  'session.save': {
    params: { dbPath: string; session: SessionPersist }
    result: { saved: true; turnCount: number; scoreCount: number }
  }

  'session.get': {
    params: { dbPath: string; sessionId: string }
    result: { session: SessionRecord; turns: SessionTurnRecord[]; scores: SessionScoreRecord[] }
  }

  'session.list': {
    params: { dbPath: string; limit?: number; offset?: number; workspaceId?: string }
    result: { sessions: SessionRecord[] }
  }

  'session.markInterrupted': {
    params: { dbPath: string; sessionId: string }
    result: { updated: boolean }
  }

  'intent.save': {
    params: { dbPath: string; intents: QuestionIntentRecord[] }
    result: { saved: true; count: number }
  }

  'intent.list': {
    params: { dbPath: string; sessionId: string }
    result: { intents: QuestionIntentRecord[] }
  }

  'intent.update': {
    params: {
      dbPath: string
      intentId: string
      status: string
      reason?: string | null
      coveredByTurnId?: string | null
      evidence?: string | null
    }
    result: { intent: QuestionIntentRecord }
  }

  'report.save': {
    params: {
      dbPath: string
      sessionId: string
      status: string
      report?: Record<string, unknown> | null
      md?: string | null
      error?: string | null
    }
    result: { saved: true; status: string }
  }

  'report.get': {
    params: { dbPath: string; sessionId: string }
    result: { status: string; error: string | null; report: ReportRecord | null }
  }

  'evidence.validate': {
    params: {
      answer: string
      dimensions: DimensionScore[]
      baseChunks?: { id: string; text: string }[]
      qaAnswer?: string | null
    }
    result: {
      dimensions: ValidatedDimension[]
      dropped: { quote: string; reason: string }[]
      turnFailed: boolean
    }
  }
}

export interface SessionPersistTurn {
  id: string
  idx: number
  questionNo: number
  phase: string
  question: string
  questionSources: string[]
  answer?: string
  answerDisplay?: string
  answerSource: 'voice' | 'text'
  followupDepth: number
  skipped: boolean
  qaHit?: boolean | null
}

export interface SessionPersistScore {
  turnId: string
  dimensions: {
    dimension: string
    score: number
    comment: string
    evidence: unknown[]
    invalid?: boolean
  }[]
}

export interface SessionPersist {
  id: string
  profileId: string
  workspaceId?: string | null
  scenarioId?: string | null
  scenarioSnapshot?: unknown
  effectiveConfig?: unknown
  preset: 'quick' | 'standard'
  followupLevel: 'gentle' | 'standard' | 'pressure'
  state: string
  phase: string
  plannedTurns: number
  totalScore?: number | null
  turns: SessionPersistTurn[]
  scores: SessionPersistScore[]
}

export interface SessionRecord {
  id: string
  profileId: string
  workspaceId: string | null
  state: string
  phase: string
  preset: string
  followupLevel: string
  plannedTurns: number
  totalScore: number | null
  reportStatus: string | null
  reportError: string | null
  createdAt: string
  updatedAt: string
}

export interface SessionTurnRecord {
  id: string
  idx: number
  questionNo: number
  phase: string
  question: string
  answer: string | null
  answerDisplay: string | null
  followupDepth: number
  skipped: boolean
  qaHit?: boolean | null
}

export interface SessionScoreRecord {
  turnId: string
  dimension: string
  score: number
  comment: string
  evidence: unknown[]
  invalid: boolean
}

export interface ReportRecord {
  id: string
  sessionId: string
  overall: number
  dims: unknown
  payload: Record<string, unknown>
  md: string
  intentCoverage: number | null
  completionRate: number | null
  qaCoverage: number | null
  payloadVersion: number | null
  partial: boolean | null
  overallAvailable: boolean | null
  createdAt: string
}

export interface QuestionIntentRecord {
  id: string
  sessionId: string
  phase: string
  dimension: string | null
  objective: string
  priority: number
  difficulty: string | null
  constraints: Record<string, unknown>
  status: string
  source: string
  order: number
  statusReason: string | null
  coveredByTurnId: string | null
  evidence: string | null
  askedAt: string | null
}

export interface Workspace {
  id: string
  name: string
  scenarioId: string | null
  status: 'active' | 'archived'
  createdAt: string
  updatedAt: string
}

export interface ScenarioUsageEntry {
  id: string
  name: string
  status: 'active' | 'archived'
}

export interface Scenario {
  id: string
  name: string
  version: string
  category: string | null
  role: string | null
  seniority: string | null
  config: Record<string, unknown>
  createdAt: string
  updatedAt: string
}

export type Dimension = string

export type EvidenceSource = 'candidate' | 'qa' | 'jd' | 'resume'

export interface Evidence {
  quote: string
  source: EvidenceSource
  sourceRef: string
}

export interface DimensionScore {
  dimension: Dimension
  score: number
  comment: string
  evidence: Evidence[]
  invalid?: boolean
}

export type ValidatedDimension = DimensionScore

export interface RetrievedChunk {
  chunkId: string
  text: string
  kind: DocKind
  score: number
  rank: number
  source: 'bm25' | 'vector'
}

export const ENGINE_METHODS = [
  'engine.manifest',
  'ping',
  'db.migrate',
  'profile.save',
  'profile.list',
  'profile.delete',
  'doc.ingest',
  'doc.ingestFolder',
  'doc.list',
  'doc.preview',
  'doc.delete',
  'retrieval.search',
  'text.postprocess',
  'text.invalidateLexicon',
  'report.save',
  'report.get',
  'intent.save',
  'intent.list',
  'intent.update',
  'session.save',
  'session.get',
  'session.list',
  'session.markInterrupted',
  'scenario.save',
  'workspace.save',
  'workspace.list',
  'workspace.delete',
  'scenario.list',
  'scenario.get',
  'scenario.usage',
  'evidence.validate'
] as const satisfies readonly EngineMethodName[]

export type EngineMethodName = keyof EngineMethods
export type ParamsOf<M extends EngineMethodName> = EngineMethods[M]['params']
export type ResultOf<M extends EngineMethodName> = EngineMethods[M]['result']

export interface IngestProgress {
  status: 'parsing' | 'chunking' | 'indexing'
  percent: number
}
