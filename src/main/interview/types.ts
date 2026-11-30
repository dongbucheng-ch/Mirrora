/**
 * 面试会话的类型定义。
 *
 * 与 docs/03 §3 / docs/04 对齐。放在 main/interview 而不是 shared，
 * 因为渲染层只认 SessionEvent（见 shared/events.ts），
 * 不需要知道快照的内部结构 —— 那是编排层的事。
 */

/* ---------------- 基础枚举 ---------------- */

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

export type Preset = 'quick' | 'standard'

export type FollowupLevel = 'gentle' | 'standard' | 'pressure'

export type Dimension = 'accuracy' | 'structure' | 'jd_fit' | 'conciseness'

export type AnswerSource = 'voice' | 'text'

/* ---------------- 实体 ---------------- */

export interface Turn {
  id: string
  sessionId: string
  /** 第几题，从 1 开始 */
  idx: number
  phase: Phase
  question: string
  /** 出题依据的 chunk id，用于报告里"这题出自哪段资料" */
  questionSources: string[]
  /** 命中题库时的 qa_items.id */
  qaItemId?: string
  answer?: string
  /**
   * 展示用的文本：去掉语气词、纠正同音错字后的版本。
   *
   * 为什么和 answer 分开：
   *   answer 是 ASR 原始输出，证据校验必须用它
   *   （docs/05 §7 要求 quote 是「逐字原文」，模型引用带「呃」的句子
   *     在清洗后的文本里找不到，整个维度会被作废）。
   *   answerDisplay 只用于界面展示。
   */
  answerDisplay?: string
  answerSource: AnswerSource
  /** 追问深度，0 = 原题，1+ = 追问 */
  followupDepth: number
  skipped: boolean
}

export interface Evidence {
  quote: string
  source: 'candidate' | 'qa' | 'jd' | 'resume'
  sourceRef: string
}

export interface DimensionScore {
  dimension: Dimension
  score: number
  comment: string
  evidence: Evidence[]
  /** 证据校验未通过 → 该维度作废 */
  invalid?: boolean
}

export interface TurnScore {
  turnId: string
  dimensions: DimensionScore[]
  keyPoints?: { point: string; hit: boolean }[]
  qaHit: boolean
  /** accuracy 与 structure 都无效 → 整题失败，不计入总分 */
  scoringFailed?: boolean
}

/* ---------------- 快照 ---------------- */

/**
 * 会话快照 —— 状态的唯一真相（docs/04 开头）。
 *
 * 不可变：每次迁移都产生新对象，reducer 是纯函数。
 * 这样断点恢复只需要存这一个 JSON。
 */
export interface SessionSnapshot {
  sessionId: string
  profileId: string
  state: SessionState
  phase: Phase
  preset: Preset
  followupLevel: FollowupLevel
  withVoice: boolean

  /** 计划轮数（quick=8 / standard=15） */
  plannedTurns: number
  /** 所有题目（含已答、未答、追问） */
  turns: Turn[]
  /** 当前正在处理的那一题；created/preparing 时为 null */
  currentTurnId: string | null
  /** 各维度已得分的累计，用于"总分 < 2.5 就追问" */
  scores: TurnScore[]

  /** 各 phase 已用轮数，用于推进 phase */
  phaseUsed: Record<Phase, number>
  /** 连续触发追问的题数，压力档的熔断用（docs/04 §5 最后一条） */
  consecutiveFollowups: number

  /** error 状态下的原因 */
  error?: { code: string; message: string; recoverable: boolean }
  /** 结束原因 */
  terminationReason?: 'completed' | 'user' | 'error'
}

/* ---------------- 动作 ---------------- */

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
      /**
       * 展示用文本（清洗语气词 + 纠错后）。
       *
       * 为什么随动作传而不是 dispatch 之后单独设：
       *   dispatch 会同步执行 effects（含 scoreAsync），
       *   那时再去改 snapshot.turns[i].answerDisplay 已经晚了 ——
       *   answer:committed 早就用原文发出去了。
       *   实测症状：界面显示「马志东…全战」，而日志里明明纠错成功了。
       */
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

/* ---------------- 副作用 ---------------- */

/**
 * reducer 不产生副作用，只声明"接下来该做什么"。
 *
 * 为什么不让 reducer 直接调 TTS/ASR：
 *   那样就没法单测了。现在可以在不联网、不开 UI 的情况下
 *   把每条路径跑一遍（docs/04 开头的要求）。
 */
export type SessionEffect =
  | { kind: 'askQuestion'; turn: Turn }
  | { kind: 'speak'; turnId: string; text: string }
  /** 抢话：立刻掐掉面试官的声音（TTS 打断） */
  | { kind: 'stopSpeak'; turnId?: string }
  | { kind: 'listen'; turnId: string }
  | { kind: 'stopListen' }
  | { kind: 'transcribe'; turnId: string }
  | { kind: 'score'; turn: Turn }
  /**
   * 把候选人答案立刻推到界面（answer:committed）。
   *
   * 独立成一个 effect 的原因：它以前挂在 scoreAsync 里，
   * 而评分现在默认关闭 —— 关掉评分就连带把「候选人消息」一起关没了。
   * 语义上它属于「答案已被接收」，与评分毫无关系。
   */
  | { kind: 'commitAnswer'; turn: Turn }
  /** 评分旁路：不阻塞对话，只落库供报告用 */
  | { kind: 'scoreAsync'; turn: Turn }
  /** 规则触发的追问（不需要评分） */
  | { kind: 'followupByRule'; turn: Turn; reason: string; hint: string }
  | { kind: 'nextTurn'; phase: Phase }
  | { kind: 'finish'; reason: 'completed' | 'user' }
  | { kind: 'abort' }
  | { kind: 'notice'; level: 'info' | 'warn' | 'error'; message: string }

export interface ReduceResult {
  next: SessionSnapshot
  effects: SessionEffect[]
}
