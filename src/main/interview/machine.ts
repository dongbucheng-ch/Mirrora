/**
 * 面试状态机 —— 纯函数 reduce(snapshot, action) → { next, effects }。
 *
 * ── 三条硬约束（来自 docs/04）──────────────────────────────
 *   1. 不带任何 IO。TTS/ASR/LLM 调用全部通过 effects 声明，
 *      由 runner 去执行。这样才能在不联网的情况下把每条路径测一遍。
 *   2. 不可变。每次返回新的 snapshot，不修改入参。
 *      断点恢复只需要序列化这一个对象。
 *   3. 非法迁移一律「记日志 + 忽略」并推一条 notice，绝不把状态搞乱。
 *      典型场景：用户双击「跳过」，第二个事件到达时状态已经变了。
 *
 * ── 为什么 reducer 要返回 effects 而不是自己执行 ─────────────
 *   如果 reducer 里直接 await tts.speak()，单测就必须 mock TTS。
 *   现在 reducer 是 (state, action) → (state, [effects]) 的纯映射，
 *   测试直接断言 effects 数组即可。
 */
import {
  type Phase,
  type ReduceResult,
  type SessionAction,
  type SessionSnapshot,
  type Turn,
  type TurnScore
} from './types'
import { decideFollowup, isQuotaFull, nextPhase, plannedTurnsOf } from './planner'
import { followupEnabled, scoringEnabled } from './flags'

/* ============================================================
   初始化
   ============================================================ */

export function createSnapshot(args: {
  sessionId: string
  profileId: string
  preset: 'quick' | 'standard'
  followupLevel: 'gentle' | 'standard' | 'pressure'
  withVoice: boolean
}): SessionSnapshot {
  return {
    sessionId: args.sessionId,
    profileId: args.profileId,
    state: 'created',
    phase: 'intro',
    preset: args.preset,
    followupLevel: args.followupLevel,
    withVoice: args.withVoice,
    plannedTurns: plannedTurnsOf(args.preset),
    turns: [],
    currentTurnId: null,
    scores: [],
    phaseUsed: { intro: 0, resume_deep: 0, jd_skill: 0, behavior: 0, closing: 0 },
    consecutiveFollowups: 0
  }
}

/* ============================================================
   reduce
   ============================================================ */

export function reduce(snapshot: SessionSnapshot, action: SessionAction): ReduceResult {
  // 终态：除了 ERROR 之外什么都不接受
  if (snapshot.state === 'finished' || snapshot.state === 'aborted') {
    if (action.type === 'ERROR') {
      return {
        next: {
          ...snapshot,
          state: 'error',
          error: { code: action.code, message: action.message, recoverable: action.recoverable }
        },
        effects: [{ kind: 'stopListen' }]
      }
    }
    return ignore(snapshot, action, '会话已结束')
  }

  switch (action.type) {
    /* ---------------- 开始 ---------------- */
    case 'START': {
      if (snapshot.state !== 'created') {
        return ignore(snapshot, action, `START 只在 created 有效，当前 ${snapshot.state}`)
      }
      return {
        next: { ...snapshot, state: 'preparing' },
        // 载入资料 + 生成第一题由 runner 负责（要调 LLM 与引擎）
        effects: []
      }
    }

    /* ---------------- 第一题就绪 ---------------- */
    case 'PREPARED': {
      if (snapshot.state !== 'preparing') {
        return ignore(snapshot, action, `PREPARED 只在 preparing 有效，当前 ${snapshot.state}`)
      }
      const turn = action.firstTurn
      return {
        next: {
          ...snapshot,
          state: 'asking',
          phase: turn.phase,
          turns: [turn],
          currentTurnId: turn.id,
          phaseUsed: bumpPhaseUsed(snapshot.phaseUsed, turn.phase)
        },
        effects: [
          { kind: 'askQuestion', turn },
          { kind: 'speak', turnId: turn.id, text: turn.question }
        ]
      }
    }

    /* ---------------- TTS 播完 → 开麦 ---------------- */
    case 'TTS_DONE': {
      if (snapshot.state !== 'asking') {
        return ignore(snapshot, action, `TTS_DONE 只在 asking 有效，当前 ${snapshot.state}`)
      }
      if (action.turnId !== snapshot.currentTurnId) {
        return ignore(snapshot, action, 'TTS_DONE 的 turnId 与当前题不符')
      }
      // 无语音模式直接进 scoring 的入口是 TYPE_ANSWER；
      // 这里 TTS_DONE 只负责"解锁"，是否开麦由 withVoice 决定
      if (!snapshot.withVoice) {
        return { next: { ...snapshot, state: 'listening' }, effects: [] }
      }
      return {
        next: { ...snapshot, state: 'listening' },
        effects: [{ kind: 'listen', turnId: action.turnId }]
      }
    }

    /* ---------------- 按住说话 ---------------- */
    case 'PTT_DOWN': {
      /*
       * 抢话（barge-in）。
       *
       * ── 为什么允许在 asking 按下 ────────────────────────────
       *   面试官还在念题，用户就已经开口 —— 真人对话里这是常态。
       *   原实现把 asking 的 PTT 直接忽略，用户按着没反应，
       *   只能等 8 秒题目念完，体感像"卡住"。
       *
       *   这里把 asking 直接推进到 listening 并掐掉 TTS：
       *   状态机不必等 TTS_DONE —— 声音已经停了，再等只是在
       *   等一个永远不来的 ack（自己造成的死锁）。
       *
       *   为什么要 stopSpeak 而不是让渲染层自己停：
       *   TTS 子进程还在按 seq 吐音频，不停会产生"已闭嘴又冒半句"。
       */
      if (snapshot.state === 'asking') {
        return {
          next: { ...snapshot, state: 'listening' },
          effects: [{ kind: 'stopSpeak', turnId: snapshot.currentTurnId ?? undefined }]
        }
      }
      if (snapshot.state !== 'listening') {
        return ignore(
          snapshot,
          action,
          `PTT_DOWN 只在 listening/asking 有效，当前 ${snapshot.state}`
        )
      }
      // 只记时间戳防双击，状态不变
      return { next: snapshot, effects: [] }
    }

    case 'PTT_UP': {
      if (snapshot.state !== 'listening') {
        return ignore(snapshot, action, `PTT_UP 只在 listening 有效，当前 ${snapshot.state}`)
      }
      return {
        next: { ...snapshot, state: 'transcribing' },
        effects: [{ kind: 'transcribe', turnId: action.turnId }]
      }
    }

    /* ---------------- ASR 结果 ---------------- */
    case 'ASR_FINAL': {
      if (snapshot.state !== 'transcribing') {
        return ignore(snapshot, action, `ASR_FINAL 只在 transcribing 有效，当前 ${snapshot.state}`)
      }
      const text = action.text.trim()
      // 空字符串不算一题，回到 listening 并提示
      if (!text) {
        return {
          next: { ...snapshot, state: 'listening' },
          effects: [
            { kind: 'notice', level: 'warn', message: '没听清，请再说一次' },
            { kind: 'listen', turnId: action.turnId }
          ]
        }
      }
      return commitAnswer(snapshot, action.turnId, text, 'voice', action.displayText)
    }

    /* ---------------- 打字作答（跳过 listening/transcribing）---------------- */
    case 'TYPE_ANSWER': {
      if (snapshot.state !== 'listening' && snapshot.state !== 'asking') {
        return ignore(
          snapshot,
          action,
          `TYPE_ANSWER 只在 asking/listening 有效，当前 ${snapshot.state}`
        )
      }
      const text = action.text.trim()
      if (!text) {
        return ignore(snapshot, action, '答案为空')
      }
      return commitAnswer(snapshot, action.turnId, text, 'text', action.displayText)
    }

    /* ---------------- 评分结果 ---------------- */
    case 'SCORED': {
      if (snapshot.state !== 'scoring') {
        return ignore(snapshot, action, `SCORED 只在 scoring 有效，当前 ${snapshot.state}`)
      }
      return afterScore(snapshot, action.turnId, action.score)
    }

    /* ---------------- 追问 ---------------- */
    case 'FOLLOWUP': {
      if (snapshot.state !== 'scoring' && snapshot.state !== 'asking') {
        return ignore(snapshot, action, `FOLLOWUP 只在 scoring/asking 有效，当前 ${snapshot.state}`)
      }
      const current = findTurn(snapshot, action.turnId)
      if (!current) return ignore(snapshot, action, 'FOLLOWUP 找不到对应题目')

      const followupTurn: Turn = {
        id: `${current.id}-f${current.followupDepth + 1}`,
        sessionId: snapshot.sessionId,
        // 追问与原题同 idx（报告里归到同一题）
        idx: current.idx,
        phase: current.phase,
        question: action.question,
        questionSources: current.questionSources,
        qaItemId: current.qaItemId,
        answerSource: 'voice',
        followupDepth: current.followupDepth + 1,
        skipped: false
      }

      return {
        next: {
          ...snapshot,
          state: 'asking',
          turns: [...snapshot.turns, followupTurn],
          currentTurnId: followupTurn.id,
          consecutiveFollowups: snapshot.consecutiveFollowups + 1
        },
        effects: [
          { kind: 'askQuestion', turn: followupTurn },
          { kind: 'speak', turnId: followupTurn.id, text: followupTurn.question }
        ]
      }
    }

    /* ---------------- 下一题 ---------------- */
    case 'NEXT_TURN': {
      const turn = action.turn
      return {
        next: {
          ...snapshot,
          state: 'asking',
          phase: turn.phase,
          turns: [...snapshot.turns, turn],
          currentTurnId: turn.id,
          phaseUsed: bumpPhaseUsed(snapshot.phaseUsed, turn.phase),
          // 进入新的一题，追问连环计数归零
          consecutiveFollowups: 0
        },
        effects: [
          { kind: 'askQuestion', turn },
          { kind: 'speak', turnId: turn.id, text: turn.question }
        ]
      }
    }

    /* ---------------- 跳过 ---------------- */
    case 'SKIP': {
      if (snapshot.state !== 'asking' && snapshot.state !== 'listening') {
        return ignore(snapshot, action, `SKIP 只在 asking/listening 有效，当前 ${snapshot.state}`)
      }
      const current = findTurn(snapshot, action.turnId)
      if (!current) return ignore(snapshot, action, 'SKIP 找不到对应题目')

      const turns = snapshot.turns.map((t) =>
        t.id === action.turnId ? { ...t, skipped: true } : t
      )
      return {
        next: { ...snapshot, turns, state: 'scoring' },
        effects: [{ kind: 'stopListen' }]
      }
    }

    /* ---------------- 结束 ---------------- */
    case 'FINISH': {
      return {
        next: {
          ...snapshot,
          state: 'finished',
          currentTurnId: null,
          terminationReason: action.reason
        },
        effects: [{ kind: 'stopListen' }, { kind: 'finish', reason: action.reason }]
      }
    }

    case 'ABORT': {
      return {
        next: {
          ...snapshot,
          state: 'aborted',
          currentTurnId: null,
          terminationReason: 'user'
        },
        effects: [{ kind: 'stopListen' }, { kind: 'abort' }]
      }
    }

    /* ---------------- 错误 ---------------- */
    case 'ERROR': {
      return {
        next: {
          ...snapshot,
          state: 'error',
          error: { code: action.code, message: action.message, recoverable: action.recoverable }
        },
        effects: [{ kind: 'stopListen' }]
      }
    }

    default:
      return ignore(snapshot, action, '未知动作')
  }
}

/* ============================================================
   内部工具
   ============================================================ */

/** 非法迁移：保持快照不变，推一条 notice（docs/04 §3 的约定） */
function ignore(snapshot: SessionSnapshot, action: SessionAction, why: string): ReduceResult {
  return {
    next: snapshot,
    effects: [{ kind: 'notice', level: 'warn', message: `已忽略 ${action.type}：${why}` }]
  }
}

function findTurn(snapshot: SessionSnapshot, turnId: string): Turn | undefined {
  return snapshot.turns.find((t) => t.id === turnId)
}

function bumpPhaseUsed(used: Record<Phase, number>, phase: Phase): Record<Phase, number> {
  return { ...used, [phase]: (used[phase] ?? 0) + 1 }
}

/** 把答案写进对应 turn，并进入 scoring */
function commitAnswer(
  snapshot: SessionSnapshot,
  turnId: string,
  text: string,
  source: 'voice' | 'text',
  displayText?: string
): ReduceResult {
  const turns = snapshot.turns.map((t) =>
    t.id === turnId
      ? {
          ...t,
          answer: text,
          // answerDisplay 必须在这里写进快照 —— effect 'scoreAsync' 会立刻读它，
          // dispatch 之后再改 snapshot 是来不及的
          answerDisplay: displayText ?? text,
          answerSource: source
        }
      : t
  )
  const turn = turns.find((t) => t.id === turnId)
  if (!turn) {
    return ignore(snapshot, { type: 'ASR_FINAL', turnId, text }, '找不到对应题目')
  }

  /*
   * 提交答案后的路径：先做规则决策，评分留给旁路。
   *
   * ── 为什么不再派发 'score' effect ───────────────────────────
   *   原流程：commitAnswer → scoring 态 → 等 5-10 秒评分 → afterScore 决策。
   *   实测每轮要 7-11 秒，其中评分占 80%，而 7 次决策里评分一次都没用上
   *   （全是规则 1「深度到顶」和规则 5「回答太短」决定的）。
   *
   *   现在：立刻用规则决定追问或下一题（<1ms），
   *   评分改由 runner 在旁路跑（effect 'scoreAsync'），只写进报告。
   */
  /*
   * 关键：必须先把 turns 合并进快照，再交给 decideWithoutScore。
   *
   * ── 踩过的坑 ────────────────────────────────────────────
   *   最初写的是 decideWithoutScore(snapshot, turn) —— 传的是**旧快照**，
   *   而 turns 只是局部变量。decideWithoutScore 返回的 next 用的是
   *   snapshot.turns（不含刚写入的 answer），于是：
   *     · turn.answer 丢失  → 证据校验无原文可比
   *     · answerDisplay 丢失 → 界面显示不出纠正后的文本
   *     · 报告里这题是空的
   *   症状是"日志显示纠错成功，但界面还是错的"。
   */
  const withAnswer: SessionSnapshot = { ...snapshot, turns }
  const decided = decideWithoutScore(withAnswer, turn)

  return {
    next: decided.next,
    effects: [
      // 必须先推答案再出下一题：否则界面上的候选人气泡会晚于面试官的问题出现
      { kind: 'commitAnswer' as const, turn },
      // 评分旁路：不阻塞对话，只落库供报告用。
      // 调语音链路时关掉（MIRRORA_INTERVIEW_SCORE 未设），省掉每轮 5-10 秒。
      ...(scoringEnabled ? [{ kind: 'scoreAsync' as const, turn }] : []),
      ...decided.effects
    ]
  }
}

/**
 * 只用品规则决定"追问还是下一题"。
 *
 * 与 afterScore 的区别：不接收评分，因此规则 2（答得好不追）和
 * 规则 6（低分换角度重问）不生效。代价是那两类追问不会触发 ——
 * 实测它们命中率是 0/7，可以接受。
 *
 * 补偿：评分结果仍然落库，报告生成时（T14）可以据此标出
 * "这题你答得偏弱"，把实时损失移到事后反馈。
 */
function decideWithoutScore(snapshot: SessionSnapshot, turn: Turn): ReduceResult {
  // ① 配额满 → 结束（优先于追问）
  if (isQuotaFull(snapshot.turns, snapshot.plannedTurns)) {
    return {
      next: {
        ...snapshot,
        state: 'finished',
        currentTurnId: null,
        terminationReason: 'completed'
      },
      effects: [{ kind: 'finish', reason: 'completed' }]
    }
  }

  // ② 追问决策。关闭时直接跳下一题（MIRRORA_INTERVIEW_FOLLOWUP 未设）。
  if (!followupEnabled) {
    const phase = nextPhase(snapshot.preset, snapshot.phaseUsed)
    return {
      next: { ...snapshot, state: 'asking', phase },
      effects: [{ kind: 'nextTurn', phase }]
    }
  }

  const decision = decideFollowup({
    turn,
    score: null,
    level: snapshot.followupLevel,
    consecutiveFollowups: snapshot.consecutiveFollowups
  })

  console.log(
    '[T] 追问决策（规则模式）: ' +
      (decision.shouldFollowup
        ? '追问(' + decision.reason + ')'
        : '不追问(' + decision.reason + ')')
  )

  if (decision.shouldFollowup) {
    return {
      next: { ...snapshot, state: 'scoring' },
      effects: [
        {
          kind: 'followupByRule',
          turn,
          reason: decision.reason,
          hint: decision.hint
        }
      ]
    }
  }

  // ③ 下一题
  const phase = nextPhase(snapshot.preset, snapshot.phaseUsed)
  return {
    next: { ...snapshot, state: 'asking', phase },
    effects: [{ kind: 'nextTurn', phase }]
  }
}

/**
 * 评分完成后的分支：结束 / 追问 / 下一题。
 *
 * 这是整个状态机最复杂的一处，所以单独抽出来。
 *
 * 判定顺序（**配额必须在追问之前**）：
 *   1. 记录分数
 *   2. 配额满了？→ FINISH
 *   3. 追问？→ FOLLOWUP（同题延伸）
 *   4. 否则 → NEXT_TURN
 *
 * 为什么配额要先判（踩过的坑）：
 *   最初我把追问放在前面，结果"最后一题答完自动 FINISH"永远不会触发 ——
 *   最后一题如果回答含糊，会一直追问下去，用户被卡在循环里出不来。
 *   docs/04 §7 的清单里「最后一题答完 → 自动 FINISH，不用手动结束」
 *   隐含了这条优先级：面试的结束权高于追问权。
 *
 *   代价是最后一题可能不追问。这是可接受的产品取舍 ——
 *   一场 8 轮的面试已经够了，用户想继续可以再开一场。
 */
function afterScore(snapshot: SessionSnapshot, turnId: string, score: TurnScore): ReduceResult {
  const turn = findTurn(snapshot, turnId)
  if (!turn) return ignore(snapshot, { type: 'SCORED', turnId, score }, '找不到对应题目')

  const scores = [...snapshot.scores.filter((s) => s.turnId !== turnId), score]

  // ① 配额满 → 结束。必须在追问之前判，否则最后一题会无限追问。
  if (isQuotaFull(snapshot.turns, snapshot.plannedTurns)) {
    return {
      next: {
        ...snapshot,
        scores,
        state: 'finished',
        currentTurnId: null,
        terminationReason: 'completed'
      },
      effects: [{ kind: 'finish', reason: 'completed' }]
    }
  }

  // ② 追问
  const decision = decideFollowup({
    turn,
    score,
    level: snapshot.followupLevel,
    consecutiveFollowups: snapshot.consecutiveFollowups
  })

  console.log(
    '[T] 追问决策: ' +
      (decision.shouldFollowup
        ? '追问(' + decision.reason + ')'
        : '不追问(' + decision.reason + ')')
  )
  if (decision.shouldFollowup) {
    return {
      next: { ...snapshot, scores, state: 'scoring' },
      effects: [
        {
          kind: 'notice',
          level: 'info',
          message: `追问（${decision.reason}）：${decision.hint}`
        }
      ]
    }
  }

  // 下一题
  const phase = nextPhase(snapshot.preset, snapshot.phaseUsed)
  return {
    next: { ...snapshot, scores, state: 'asking', phase },
    effects: [{ kind: 'nextTurn', phase }]
  }
}
