/**
 * 面试相关的 IPC 通道。
 *
 * ── 事件流的传输方式 ────────────────────────────────────────
 *   docs/03 §3 要求「面试不是函数返回，是事件流」。
 *   所以 session:start 立即返回 sessionId，后续进展全部走
 *   session:event（webContents.send）。
 *
 *   这样界面在 LLM 出题的那 2 秒里能显示"正在准备第一题"，
 *   而不是卡在一个 await 上。
 */
import { ipcMain, webContents } from 'electron'
import type { Result } from '../../shared/ipc'
import type { FollowupLevel, Preset } from '../interview/types'
import { getLlmConfig } from '../llm/config-store'
import { search } from '../retrieval'
import * as engine from '../engine/client'
import { dbPath } from '../engine/paths'
import {
  dispatch,
  endSession,
  getSnapshot,
  startSession,
  type RunnerDeps,
  type SessionEventOut
} from '../interview/runner'

function toResult<T>(fn: () => Promise<T> | T): Promise<Result<T>> {
  return Promise.resolve()
    .then(fn)
    .then(
      (data): Result<T> => ({ ok: true, data }),
      (err): Result<T> => {
        const e = err as { code?: string; message?: string }
        return { ok: false, code: e.code ?? 'INTERNAL', message: e.message ?? String(err) }
      }
    )
}

/** 把事件推给所有窗口。同一时刻只会有一场面试，所以不需要按 sessionId 路由。 */
function broadcast(event: SessionEventOut): void {
  for (const wc of webContents.getAllWebContents()) {
    if (!wc.isDestroyed()) wc.send('session:event', event)
  }
}

/**
 * 组装 runner 依赖。
 *
 * 为什么每次 startSession 都新建：
 *   用户在设置页改模型后，新的一场面试应该用新配置。
 *   把配置固定在模块级会导致"改了设置但没生效"。
 */
function buildDeps(): RunnerDeps {
  const cfg = getLlmConfig()

  return {
    retrieve: async ({ profileId, query, kinds, topK }) => {
      const chunks = await search({ profileId, query, kinds, topK })
      return chunks.map((c) => ({ id: c.chunkId, kind: c.kind, text: c.text }))
    },

    validateEvidence: async ({ answer, dimensions, baseChunks, qaAnswer }) => {
      const __t = Date.now()
      // 走 Python 引擎 —— 校验规则与分词、切片共用同一套实现（docs/05 §7）
      const res = await engine.call('evidence.validate', {
        answer,
        dimensions,
        baseChunks,
        qaAnswer: qaAnswer ?? null
      })
      console.log('[T]   证据校验 ' + (Date.now() - __t) + 'ms')
      return {
        dimensions: res.dimensions,
        dropped: res.dropped,
        turnFailed: res.turnFailed
      }
    },

    emit: broadcast,

    llmConfig: () => ({
      baseUrl: cfg.baseUrl,
      apiKey: cfg.apiKey,
      model: cfg.modelChat,
      thinking: cfg.thinkingChat,
      jsonMode: true
    }),

    /**
     * 评分专用配置。
     *
     * ── 为什么必须分开（这是一个 bug 修复）─────────────────
     *   docs/06 §0 明确要求两个模型：
     *     出题/追问 → modelChat（deepseek-flash，要快）
     *     评分/报告 → modelScore（deepseek-v4-pro，要准）
     *
     *   但 scorer.ts 之前复用了 llmConfig()，拿到的是 modelChat ——
     *   等于用"快的模型"做"要准的事"，而且 thinking 档位也可能不匹配。
     *
     *   实测症状：评分要 7-9 秒，而模型本该在 v4-pro + high 下更快给出
     *   结构化的四维评分（flash 的 JSON 输出稳定性更差，容易触发重试）。
     */
    scoreConfig: () => ({
      baseUrl: cfg.baseUrl,
      apiKey: cfg.apiKey,
      model: cfg.modelScore,
      thinking: cfg.thinkingScore,
      jsonMode: true
    }),

    // 题库匹配是 T07，现在返回 null（qa_items 表还没有数据）
    matchQa: undefined
  }
}

export function registerInterviewIpc(): void {
  ipcMain.handle(
    'session:start',
    (
      _e,
      input: { profileId: string; preset: Preset; followupLevel: FollowupLevel; withVoice: boolean }
    ) =>
      toResult(() => {
        // 前置检查：没有 key 就别开始了，否则第一题必然失败
        const cfg = getLlmConfig()
        if (!cfg.apiKey) {
          throw Object.assign(new Error('还没有配置 DeepSeek API Key，请先到设置页填写'), {
            code: 'NO_API_KEY'
          })
        }

        const sessionId = startSession({
          deps: buildDeps(),
          profileId: input.profileId,
          preset: input.preset,
          followupLevel: input.followupLevel,
          withVoice: input.withVoice
        })

        return { sessionId }
      })
  )

  ipcMain.handle(
    'session:answer',
    (_e, input: { sessionId: string; text: string; source: 'voice' | 'text' }) =>
      // async：文本后处理要 await 引擎调用
      toResult(async () => {
        const snap = getSnapshot(input.sessionId)
        if (!snap) throw new Error('会话不存在')

        const turnId = snap.currentTurnId
        if (!turnId) throw new Error('当前没有正在进行的题目')

        // 语音与打字走不同的动作：
        //   voice → 先 PTT_UP（listening → transcribing），再 ASR_FINAL
        //   text  → TYPE_ANSWER（允许 asking/listening）
        //
        // 为什么 voice 要先 PTT_UP：
        //   状态机要求 ASR_FINAL 只在 transcribing 有效（docs/04 §3）。
        //   渲染层是从 listening 直接送识别结果的，中间那一步没走过 ——
        //   不补这一下，ASR_FINAL 会被当成非法迁移静默忽略，
        //   用户看到的就是"说了话但没反应"。
        /*
         * 语音作答先做文本后处理：去语气词 + 语料锚定纠错。
         *
         * ── 为什么在这里做 ────────────────────────────────────
         *   这是"ASR 文本进入业务"的唯一入口。放在 runner 或 scorer 里
         *   会有多处调用、容易漏。打字作答不需要（人不会打错同音字）。
         *
         * ── 为什么 answer 保留原文 ───────────────────────────
         *   证据校验要求 quote 是「逐字原文」（docs/05 §7）。
         *   如果拿清洗后的文本去校验，模型引用带「呃」的原句会找不到，
         *   整个维度被作废。
         *   所以：answer = 原文（校验用），answerDisplay = 处理后（展示用）。
         */
        let answerText = input.text
        let displayText = input.text
        if (input.source === 'voice') {
          try {
            const fixed = await engine.call('text.postprocess', {
              dbPath: dbPath(),
              profileId: snap.profileId,
              text: input.text
            })
            answerText = fixed.raw
            displayText = fixed.text
            if (fixed.corrections.length > 0) {
              console.log(
                '[text] 纠错 ' + fixed.corrections.length + ' 处:',
                fixed.corrections.map(([a, b]) => a + '→' + b).join(', ')
              )
            }
          } catch (err) {
            // 后处理失败不能阻断作答 —— 用原文继续
            console.warn('[text] 后处理失败，使用原文:', (err as Error).message)
          }
        }

        if (input.source === 'voice') {
          if (snap.state === 'listening') {
            dispatch(input.sessionId, { type: 'PTT_UP', turnId })
          }
          dispatch(input.sessionId, {
            type: 'ASR_FINAL',
            turnId,
            text: answerText,
            displayText
          })
        } else {
          dispatch(input.sessionId, { type: 'TYPE_ANSWER', turnId, text: answerText, displayText })
        }

        return { accepted: true as const }
      })
  )

  /**
   * 按下麦克风（PTT_DOWN）。
   *
   * ── 为什么之前没这个通道 ───────────────────────────────
   *   PTT_DOWN 一直是状态机的合法入口，但渲染层从来没有派发过它 ——
   *   渲染层在 onStart 里只做了录音，状态机的切换全靠后续的
   *   session:answer 补 PTT_UP。结果：
   *     · asking 状态按麦克风 → 状态机直接 ignore，用户按着没反应
   *     · 抢话（面试官还在念题就开口）根本无法表达
   *
   * ── 为什么抢话要靠它 ──────────────────────────────────
   *   machine.ts 里 PTT_DOWN 在 asking 会推进到 listening 并触发
   *   stopSpeak 掐掉 TTS。没有这个通道，渲染层掐了声音，
   *   状态机却还在 asking，session:answer 里的 PTT_UP 也被忽略，
   *   ASR_FINAL 跟着被静默丢弃 —— 用户说了话完全没反应。
   */
  ipcMain.handle('session:pttDown', (_e, input: { sessionId: string }) =>
    toResult(async () => {
      const snap = getSnapshot(input.sessionId)
      if (!snap) throw new Error('会话不存在')

      const turnId = snap.currentTurnId
      if (!turnId) throw new Error('当前没有正在进行的题目')

      dispatch(input.sessionId, { type: 'PTT_DOWN', turnId })
      return { accepted: true as const, state: getSnapshot(input.sessionId)?.state ?? null }
    })
  )

  ipcMain.handle('session:skip', (_e, input: { sessionId: string }) =>
    toResult(() => {
      const snap = getSnapshot(input.sessionId)
      if (!snap?.currentTurnId) throw new Error('当前没有正在进行的题目')

      dispatch(input.sessionId, { type: 'SKIP', turnId: snap.currentTurnId })
      return { accepted: true as const }
    })
  )

  ipcMain.handle('session:end', (_e, input: { sessionId: string; reason: 'user' | 'completed' }) =>
    toResult(() => {
      dispatch(input.sessionId, { type: 'FINISH', reason: input.reason })
      // 报告生成是 T14，现在给占位 id
      const reportId = `report-${input.sessionId}`
      endSession(input.sessionId)
      void dbPath() // 保留引用，将来报告落库要用
      return { reportId }
    })
  )

  ipcMain.handle('session:snapshot', (_e, sessionId: string) =>
    toResult(() => {
      const snap = getSnapshot(sessionId)
      if (!snap) throw new Error('会话不存在')
      return { snapshot: snap }
    })
  )
}
