/**
 * Node ↔ Python 本地引擎 的协议类型。
 *
 * 这份文件是**跨语言的契约**，对应：
 *   Python: backend/app/protocol.py
 *   文档:   docs/03-接口契约.md §3.5
 *
 * 改这里必须同步改 Python 侧，否则运行时会收到不认识的 code。
 *
 * 为什么叫 engine 而不是 sidecar：
 *   sidecar 在 Electron 语境里指"挂在主进程旁的小配件"（如语音转文字）。
 *   但这里的 Python 承载了数据库、解析、检索、评分的全部后端逻辑，
 *   是后端主体而非配件。叫 engine 才不低估它的地位。
 */

/* ---------------- 信封 ---------------- */

/** 成功响应 */
export interface EngineOk<T = unknown> {
  id: string | number | null
  ok: true
  data: T
}

/** 失败响应 */
export interface EngineFail {
  id: string | number | null
  ok: false
  error: {
    code: EngineErrorCode
    message: string
  }
}

/** 中间事件（长任务进度）。与最终响应同 id，靠 event 字段区分。 */
export interface EngineEvent<T = unknown> {
  id: string | number | null
  event: 'progress'
  progress: T
}

export type EngineMessage<T = unknown> = EngineOk<T> | EngineFail | EngineEvent<T>

/* ---------------- 错误码 ---------------- */

/**
 * 与 backend/app/errors.py 的 ErrorCode 一一对应。
 * 新增必须两边同时加。
 */
export type EngineErrorCode =
  'BAD_PARAMS' | 'UNKNOWN_METHOD' | 'PARSE_FAILED' | 'NOT_FOUND' | 'DB_LOCKED' | 'INTERNAL'

/* ---------------- 请求 ---------------- */

export interface EngineRequest<P = Record<string, unknown>> {
  id: string
  method: string
  params?: P
}

/* ---------------- 方法清单 ---------------- */
/**
 * 当前 Python 侧注册的方法。**手写维护**，因为 TS 无法读取 Python。
 *
 * 用途：
 *   1. 给 client.call() 提供类型提示
 *   2. 启动自检 —— 主进程调 method_manifest 对比，发现不一致就警告
 *
 * 加新方法时：
 *   1. Python 里 @method("xxx") 注册
 *   2. 这里加一行类型
 *   3. 两边的 method_manifest 自检会自动校验
 */

/** 文档类型。与 documents 表的 CHECK 约束一致 */
export type DocKind = 'jd' | 'resume' | 'qa'

/** 文档状态机 */
export type DocStatus = 'pending' | 'parsing' | 'chunking' | 'indexing' | 'ready' | 'failed'

/** 所有方法的 params / result 类型映射 */
export interface EngineMethods {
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
    result: {
      profiles: {
        id: string
        name: string
        targetRole: string | null
        createdAt: string
        updatedAt: string
        hasJd: boolean
        resumeCount: number
        qaCount: number
      }[]
    }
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
    result: {
      documents: {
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
      }[]
    }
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
      /** false = 只清洗语气词，不做语料纠错 */
      correct?: boolean
    }
    result: {
      /** 处理后文本（展示与提交用） */
      text: string
      /** 原始文本（证据校验必须用这个） */
      raw: string
      /** 纠错记录 [[原词, 新词], ...] */
      corrections: [string, string][]
    }
  }

  'text.invalidateLexicon': {
    params: Record<string, never>
    result: { cleared: true }
  }

  'evidence.validate': {
    params: {
      /** 无 dbPath —— 这是唯一不碰数据库的方法（纯函数） */
      answer: string
      dimensions: DimensionScore[]
      baseChunks?: { id: string; text: string }[]
      qaAnswer?: string | null
    }
    result: {
      dimensions: ValidatedDimension[]
      dropped: { quote: string; reason: string }[]
      /** accuracy 与 structure 都无效时为 true → 整题 scoring_failed */
      turnFailed: boolean
    }
  }
}

/* ---------------- 评分相关类型 ---------------- */

export type Dimension = 'accuracy' | 'structure' | 'jd_fit' | 'conciseness'

export type EvidenceSource = 'candidate' | 'qa' | 'jd' | 'resume'

export interface Evidence {
  quote: string
  source: EvidenceSource
  /** turn:<turnId> | chunk:<chunkId> | qa:<qaItemId> */
  sourceRef: string
}

export interface DimensionScore {
  dimension: Dimension
  /** 0-5，允许 0.5 步长 */
  score: number
  /** <= 60 字 */
  comment: string
  /** 至少 1 条，否则该维度作废 */
  evidence: Evidence[]
}

/** 校验后的维度。invalid=true 表示证据未通过，该维度不计分 */
export interface ValidatedDimension extends DimensionScore {
  invalid?: boolean
}

/** 检索结果。source 恒为 'bm25'，向量层是 v1.1 的事（docs/05 §4） */
export interface RetrievedChunk {
  chunkId: string
  text: string
  kind: DocKind
  score: number
  /** 从 1 开始。RRF 融合依赖它 */
  rank: number
  source: 'bm25' | 'vector'
}

export type EngineMethodName = keyof EngineMethods
export type ParamsOf<M extends EngineMethodName> = EngineMethods[M]['params']
export type ResultOf<M extends EngineMethodName> = EngineMethods[M]['result']

/* ---------------- 进度事件 ---------------- */
/** 入库进度。对应 Python 侧 emit_progress 的 payload。 */
export interface IngestProgress {
  status: 'parsing' | 'chunking' | 'indexing'
  percent: number
}
