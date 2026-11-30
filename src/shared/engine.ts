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
  'BAD_PARAMS' | 'UNKNOWN_METHOD' | 'PARSE_FAILED' | 'NOT_FOUND' | 'DB_LOCKED' | 'INTERNAL'

export interface EngineRequest<P = Record<string, unknown>> {
  id: string
  method: string
  params?: P
}

export type Preset = 'quick' | 'standard'

export type DocKind = 'jd' | 'resume' | 'qa'

export type DocStatus = 'pending' | 'parsing' | 'chunking' | 'indexing' | 'ready' | 'failed'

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
    params: { dbPath: string; profileId: string; kind: DocKind; path: string }
    result: {
      documentId: string
      chunkCount: number
      qaCount: number
      charCount: number
    }
  }

  'doc.list': {
    params: { dbPath: string; profileId: string }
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
      profileId: string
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

export type Dimension = 'accuracy' | 'structure' | 'jd_fit' | 'conciseness'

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
  'doc.list',
  'doc.preview',
  'doc.delete',
  'retrieval.search',
  'text.postprocess',
  'text.invalidateLexicon',
  'evidence.validate'
] as const satisfies readonly EngineMethodName[]

export type EngineMethodName = keyof EngineMethods
export type ParamsOf<M extends EngineMethodName> = EngineMethods[M]['params']
export type ResultOf<M extends EngineMethodName> = EngineMethods[M]['result']

export interface IngestProgress {
  status: 'parsing' | 'chunking' | 'indexing'
  percent: number
}
