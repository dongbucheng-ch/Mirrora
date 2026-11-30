/**
 * 会话执行器 —— 把状态机的 effects 变成真实的副作用。
 *
 * ── 职责分界 ────────────────────────────────────────────────
 *   machine.ts  纯函数，只决定「下一步是什么」（可单测）
 *   runner.ts   IO 层，执行 effects（TTS、ASR、LLM、引擎调用）
 *
 *   这个分层是 docs/04 的核心要求：状态机必须能在不联网、
 *   不开 UI 的情况下把每条路径测一遍。所以 reducer 里不能 await。
 *
 * ── 为什么不用 class ────────────────────────────────────────
 *   会话是「一次面试的上下文」，天然单例（同时只跑一场）。
 *   用模块级 Map<sessionId, RunnerState> 比 class 实例更简单，
 *   也不需要处理「谁持有这个实例」的问题。
 *   将来要支持多场并发面试时，把 Map 的 key 用好就行。
 */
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

/* ============================================================
   依赖注入
   ============================================================ */

/**
 * Runner 需要的外部能力。
 *
 * 为什么全部注入而不是直接 import：
 *   ① 测试时可以传 mock（不联网、不开 UI 跑完整流程）
 *   ② 渲染层的 TTS/ASR 还没做，先留接口
 *   ③ 避免 runner 直接依赖 electron（比如 webContents）
 */
export interface RunnerDeps {
  /** 检索：返回出题依据的 chunk */
  retrieve: (args: {
    profileId: string
    query: string
    kinds: ('jd' | 'resume' | 'qa')[]
    topK: number
  }) => Promise<{ id: string; kind: string; text: string }[]>

  /** 证据校验（走 Python 引擎） */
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

  /** 把事件推给渲染层 */
  emit: (event: SessionEventOut) => void

  /** LLM 配置（出题/追问用，modelChat + thinkingChat） */
  llmConfig: () => LlmConfig

  /**
   * 评分专用配置（modelScore + thinkingScore）。
   *
   * 为什么不复用 llmConfig：docs/06 §0 要求出题用快模型、评分用准模型。
   * 之前 scorer 复用 llmConfig，等于用 deepseek-flash 做评分 —— 又慢又不准。
   */
  scoreConfig: () => LlmConfig

  /** 题库匹配。T07 之前返回 null */
  matchQa?: (args: { profileId: string; question: string }) => Promise<{
    id: string
    answer: string
    keyPoints?: string[]
  } | null>
}

/** 事件形状与 docs/03 §3 的 SessionEvent 对齐 */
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

/* ============================================================
   内部状态
   ============================================================ */

interface RunnerState {
  snapshot: SessionSnapshot
  deps: RunnerDeps
  /** 每题命中题库的信息，评分时用 */
  qaByTurn: Map<string, { id: string; answer: string; keyPoints?: string[] }>
  /** 每题出题依据的 chunk，评分基准用 */
  chunksByTurn: Map<string, { id: string; text: string }[]>
  /** 当前题的检索结果缓存（追问时复用） */
  lastChunks: Map<string, { id: string; kind: string; text: string }[]>
}

const runners = new Map<string, RunnerState>()

/* ============================================================
   生命周期
   ============================================================ */

/**
 * 开始一场面试。
 *
 * 同步返回 sessionId，异步准备第一题（期间推 session:ready）。
 * 为什么不在开始前 await 完第一题：
 *   LLM 出题要 1-3 秒，用户点了"开始"却看到界面卡住 3 秒体验很差。
 *   先推 session:ready 进 preparing 态，界面显示"正在准备第一题"。
 */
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

  // START
  dispatch(sessionId, { type: 'START' })

  // 异步准备第一题
  void prepareFirstTurn(sessionId)

  return sessionId
}

/**
 * 派发一个动作。所有外部输入（PTT、ASR、打字、跳过）都从这里进。
 *
 * 关键：dispatch 是同步的（reducer 是纯函数），
 * 它返回后状态已经迁移完毕，effects 在后台执行。
 */
export function dispatch(sessionId: string, action: SessionAction): SessionSnapshot | null {
  const state = runners.get(sessionId)
  if (!state) {
    console.warn('[runner] 未知会话', sessionId)
    return null
  }

  const { next, effects } = reduce(state.snapshot, action)
  state.snapshot = next

  // 状态变化推事件
  if (next.state !== 'created') {
    if (action.type === 'PREPARED' || action.type === 'NEXT_TURN') {
      state.deps.emit({
        type: 'phase:changed',
        phase: next.phase,
        label: next.phase
      })
    }
  }

  // effects 异步执行，不阻塞 dispatch 返回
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
  // 会话结束必须掐掉还在响的播报，否则下一题的开场白与残留音混在一起
  tts.interrupt()
}

/* ============================================================
   播报收尾
   ============================================================ */

/**
 * 一次播报结束：推进状态机 + 通知界面。
 *
 * ── 为什么要收敛成这一个函数 ─────────────────────────────
 *   有三种收尾来源，全部要走同一套校验：
 *     ① 渲染层 ack（voice:ttsPlaybackDone，用户确实听完了）
 *     ② TTS 看门狗（合成完但渲染层迟迟不 ack）
 *     ③ spoken=false 兜底（没有语音引擎）
 *   各自写一遍容易漏掉"状态已经不是 asking 就别动"的判断，
 *   结果是 TTS_DONE 打到已换题的状态机上被丢弃，界面永远不解锁。
 */
function finishTts(sessionId: string, turnId: string): void {
  const state = runners.get(sessionId)
  if (!state) return
  // 已换题 / 已结束：这个 ack 是迟到的，忽略
  if (state.snapshot.state !== 'asking' || state.snapshot.currentTurnId !== turnId) return

  dispatch(sessionId, { type: 'TTS_DONE', turnId })
  state.deps.emit({ type: 'tts:finished', turnId })
}

/**
 * 渲染层播完的 ack 入口。由 ipc/voice.ts 在收到 voice:ttsPlaybackDone 时调用。
 *
 * ── 为什么要按 turnId 反查会话 ─────────────────────────────
 *   播报和 ack 都只带 turnId（不带 sessionId）：
 *   渲染层不知道 sessionId 的耦合只会让它在 UI 层再存一份映射，
 *   而这里反正只有几个会话，遍历一遍比多传一层状态更省事。
 */
export function notifyTtsPlaybackDone(turnId: string): void {
  for (const [sid, state] of runners) {
    if (state.snapshot.currentTurnId === turnId) finishTts(sid, turnId)
  }
}

// tts-local 的 ack 回调只能注册一份，模块加载时注册一次
tts.setPlaybackDoneHandler(notifyTtsPlaybackDone)

/* ============================================================
   effects 执行
   ============================================================ */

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
      /*
       * 真正的语音播报。
       *
       * 时序（双工的分界线）：
       *   tts:started → tts.speak() 开始合成并往渲染层推 PCM 块
       *   渲染层播完 → voice:ttsPlaybackDone → finishTts() → TTS_DONE
       *   状态机 asking → listening，麦克风才解锁
       *
       * ── 为什么解锁要等"真播完"而不是等"合成完" ─────────────
       *   合成完只是音频进了队列，用户耳朵里还在响。
       *   早解锁的后果：用户听到一半就开口，ASR 把题目声音也录进去，
       *   答案开头会带上"请先做个自我介绍"这种串音。
       *
       * ── 为什么要 spoken=false 的兜底 ───────────────────────
       *   没有 GPT-SoVITS、python 不在、进程崩了 —— 任何一种情况下
       *   都不能让麦克风永远不解锁（用户只能重进会话）。
       *   这时退回旧的"等 600ms 当说完"，静音但流程正确。
       */
      state.deps.emit({ type: 'tts:started', turnId: effect.turnId })
      const spoken = await tts.speak({ turnId: effect.turnId, text: effect.text })
      if (spoken.spoken) return
      setTimeout(() => finishTts(sessionId, effect.turnId), 600)
      return
    }

    case 'stopSpeak': {
      /*
       * 抢话：用户按下麦克风时把面试官掐了。
       *
       * tts:finished 必须发 —— 否则界面仍显示"面试官正在说"，
       * 而状态机已经在 listening，用户按着说话却看不到麦克风亮起。
       */
      tts.interrupt()
      // 预合成中的题面也要作废：否则用户抢话后，下一题的开头会是上一题的残句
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
      // 没有 in-flight 的 turnId 时给个空串，渲染层据此关闭麦克风 UI
      return

    case 'transcribe':
      // 真正的识别发生在渲染层（麦克风只能在 renderer 采集）。
      // 这个 effect 只负责告诉界面"进入识别态了，去跑 asrChunk/asrStop"，
      // 拿到文本后由渲染层调 session:answer(source='voice') 派发 ASR_FINAL。
      //
      // 为什么不在 main 里做识别：
      //   PCM 数据本来就在 renderer 的 AudioWorklet 里，
      //   若传到 main 再传回来等于多两次 IPC 拷贝。
      state.deps.emit({ type: 'listening:off', turnId: effect.turnId, reason: 'released' })
      state.deps.emit({
        type: 'notice',
        level: 'info',
        message: '正在识别…'
      })
      return

    case 'commitAnswer': {
      /*
       * 候选人答案上屏。
       *
       * 以前这段在 'scoreAsync' 分支里，评分默认关掉后答案就再也没上过屏
       * （症状：界面只有面试官的问题，候选人说的话不显示）。
       * 这条事件与评分无关，必须无条件发出。
       */
      if (effect.turn.answer) {
        state.deps.emit({
          type: 'answer:committed',
          turnId: effect.turn.id,
          // answerDisplay 是清洗+纠错后的文本（见 commitAnswer 的后处理），
          // 没有时退回原始文本
          text: effect.turn.answerDisplay ?? effect.turn.answer,
          source: effect.turn.answerSource
        })
      }
      return
    }

    case 'scoreAsync': {
      /*
       * 评分旁路：后台跑，不阻塞对话。
       *
       * 结果只写进 snapshot.scores（供报告用），不影响追问决策。
       * 失败也不阻断 —— 报告里标 scoringFailed 即可。
       */

      // 答案上屏已改由 'commitAnswer' 负责 —— 这里只管评分本身，
      // 这样关掉评分（MIRRORA_INTERVIEW_SCORE）也不会影响界面显示。
      void runScoringAsync(sessionId, effect.turn)
      return
    }

    case 'followupByRule': {
      /*
       * 规则触发的追问：直接生成追问句。
       *
       * 与旧路径的区别：不经过 afterScore，所以不需要评分。
       * 追问生成失败也不卡住 —— 退回直接出下一题。
       */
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
      /*
       * 已废弃：阻塞式评分。
       *
       * 正常流程不再派发这个 effect —— commitAnswer 现在走
       * 'scoreAsync'（旁路）+ 'followupByRule'/'nextTurn'（决策）。
       *
       * 保留这个分支只为兼容旧的快照（断点恢复到 scoring 态时），
       * 并且明确记账，避免有人以为它还在生效。
       */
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
        // 报告生成是 T14。现在给一个占位 id，界面据此跳转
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

/* ============================================================
   出题
   ============================================================ */

async function prepareFirstTurn(sessionId: string): Promise<void> {
  const state = runners.get(sessionId)
  if (!state) return

  const turn = await buildTurn(state, 'intro', 1, 0)
  if (!turn) {
    // 失败必须把状态机推进到 error —— 只推事件不改状态的话，
    // 快照会永远停在 preparing，界面一直转圈，用户也无法重试。
    // 这是 docs/04 §1「状态是唯一真相」的直接推论：
    // 事件的职责是通知，状态的职责是定义界面该显示什么。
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

/**
 * 造一道题：检索 → LLM 出题 → 组装 Turn。
 *
 * 检索 query 的构造（docs/05 §5 的三处调用点）：
 *   intro / behavior  → 用岗位名（简历里的项目不够代表性）
 *   resume_deep       → 用上一题答案里的关键词（深挖）
 *   jd_skill          → 用 JD 的要求
 * 这里简化成「用 phase 决定 kinds，用上一题答案 + phase 标签当 query」。
 */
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
      // docs/06 §9：topK=6 是省 token 的第一手段
      topK: 6
    })
  } catch (err) {
    console.warn('[runner] 检索失败', (err as Error).message)
    // 检索失败不阻断出题 —— 让模型基于常识出题（会标资料不足）
  }

  const turnId = `${state.snapshot.sessionId}-t${idx}${followupDepth > 0 ? `-f${followupDepth}` : ''}`

  /*
   * 边生成边合成（"2+3" 里的 2）。
   *
   * 题面是模型逐字吐出来的，而合成首包也要 2 秒上下 —— 这两段时间
   * 以前是串行叠加的。现在题面第一句一到就丢给引擎排队，等状态机走到
   * speak 时音频已经在缓冲里，首声可以从「3~5 秒」压到「1 秒级」。
   *
   * 为什么不在这里直接播：此刻状态机还没切到 asking，麦克风/界面状态
   * 都没准备好。音频先进 tts 的预合成缓冲，由 speak() 接管。
   */
  const voiceOn = state.snapshot.withVoice
  let presynthStarted = false
  let streamedText = ''
  /*
   * 只有第一段走预合成，其余全部攒成一段一次性追加。
   *
   * 为什么不在每个标点处都切：每次切分都是一次完整的引擎调用
   * （参考音频/参考文本特征重算 + 首包 1~3.5s）。实测同一道题切成
   * 3 段要 17 秒才合成完，切成 2 段只要 8 秒左右 —— 切得越碎反而越慢。
   * 首段单独短切是为了压首包延迟，这件事一次就够。
   */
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
    // 流式拼出来的是"已到达前缀"，万一与最终文本不一致（模型改写、截断），
    // 以最终文本为准：丢掉预合成，回退到整句合成，宁可慢也不能念错话
    const norm = (s: string): string => s.replace(/\s+/g, '')
    if (norm(streamedText) !== norm(planned.question)) {
      console.warn('[T] 流式题面与最终文本不一致，丢弃预合成')
      tts.dropPresynth(turnId)
      presynthStarted = false
    }
  }

  if (!planned) {
    // 出题失败：把已经排进去的句子作废，避免下一题听到半截
    tts.dropPresynth(turnId)
    return null
  }

  // 命中题库？（T07 之前 matchQa 不存在，返回 undefined）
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
    } catch {
      /* 题库匹配失败不影响出题 */
    }
  }

  // 记录本题的评分基准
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

/* ============================================================
   评分
   ============================================================ */

/**
 * 评分旁路：跑完写进 snapshot.scores，不触发任何状态迁移。
 *
 * 为什么单独一个函数而不是复用 runScoring：
 *   runScoring 跑完会 dispatch('SCORED')，那会触发 afterScore 的状态迁移 ——
 *   而对话早就推进到下一题了，再迁移一次会把状态搞乱。
 *   这里只更新 scores 数组，别的什么都不做。
 */
async function runScoringAsync(sessionId: string, turn: Turn): Promise<void> {
  const state = runners.get(sessionId)
  if (!state) return

  const qa = state.qaByTurn.get(turn.id)
  const baseChunks = state.chunksByTurn.get(turn.id) ?? []

  const t = Date.now()
  try {
    const score = await scoreOneTurn({
      // 评分用 scoreConfig（modelScore），不是出题用的 modelChat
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

    // 只更新 scores，不动 state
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
    // 评分失败也要推进，否则面试卡住
    advanceAfterScore(sessionId, turn, {
      turnId: turn.id,
      dimensions: [],
      qaHit: !!qa,
      scoringFailed: true
    })
    return
  }

  state.deps.emit({ type: 'turn:scored', turnId: turn.id })

  // 追问判定在状态机内部做（afterScore），这里先派发 SCORED
  dispatch(sessionId, { type: 'SCORED', turnId: turn.id, score })

  // 状态机把"该追问"的信号放在 notice effect 里 ——
  // 这里补一步：如果状态仍是 scoring（说明机器希望追问），去生成追问句
  await maybeFollowup(sessionId, turn, score)
}

/** 评分失败时的兜底推进（不进 reducer，直接派发 SCORED） */
function advanceAfterScore(sessionId: string, turn: Turn, score: TurnScore): void {
  dispatch(sessionId, { type: 'SCORED', turnId: turn.id, score })
  void turn
}

/**
 * 需要追问时生成追问句并派发 FOLLOWUP。
 *
 * 为什么用「状态仍是 scoring」作为判据：
 *   afterScore 里如果决定追问，会保持 state='scoring' 并推 notice；
 *   如果决定进下一题，状态已经变成 asking；
 *   如果决定结束，状态变成 finished。
 *   所以「scoring + 未结束」== 需要追问。
 */
async function maybeFollowup(sessionId: string, turn: Turn, score: TurnScore): Promise<void> {
  // score 目前只用于日志（追问的判定在 reducer 里做完了）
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
    // 追问生成失败 → 直接进下一题，别卡住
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

/* ============================================================
   工具
   ============================================================ */

const PHASE_LABEL_OF = (p: Phase): string =>
  ({
    intro: '自我介绍',
    resume_deep: '项目经历 具体做了什么 难点',
    jd_skill: '岗位要求 技术能力',
    behavior: '团队协作 冲突 失败经历',
    closing: '你有什么想问的'
  })[p]
