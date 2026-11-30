/**
 * 出题与追问 —— 把「检索 → prompt → LLM → 校验」串起来。
 *
 * ── 为什么校验这么严 ────────────────────────────────────────
 *   docs/06 §4 明确：「sources 里的 id 必须都存在于传入的 chunks。
 *   不存在的剔除；全空则该题标记"资料不足出题"」。
 *   模型很爱编 chunk id（它会自己造一个 "chunk_1"），
 *   不校验的话报告里会出现"这题出自某段不存在的资料"。
 *
 * ── 为什么不用重试 ──────────────────────────────────────────
 *   出题失败可以让用户重试（点一下的事），不像评分失败那样需要
 *   自动重试一次。这里失败就返回 null，由 runner 推 notice 降级。
 */
import type { LlmConfig } from '../llm/deepseek'
import { chat, chatStream, parseJson } from '../llm/deepseek'
import { PHASE_LABEL, planFollowup, planQuestion, type PromptChunk } from '../llm/prompts'
import type { Phase, Turn } from './types'

/** 出题时给模型的返回结构（docs/06 §4） */
interface PlanQuestionResult {
  question: string
  sources?: string[]
  qaItemId?: string | null
  focus?: string
}

/**
 * 从「还没写完的 JSON」里挖出 question 字段已经到达的部分。
 *
 * 为什么要手写这种扫描而不是等 JSON 完整：
 *   出题是全场唯一"用户在等"的环节。等整段 JSON 出来再合成，
 *   就白等了模型吐字 + 合成首包这两段时间。JSON 流是只追加的，
 *   所以"已到达的 question 文本"是稳定前缀，可以边到边念。
 *
 * 返回 null 表示 key 或开引号还没出现。
 */
function extractPartialQuestion(raw: string): { value: string; complete: boolean } | null {
  const key = '"question"'
  const k = raw.indexOf(key)
  if (k < 0) return null

  let i = k + key.length
  // 跳到冒号后的开引号
  while (i < raw.length && raw[i] !== ':') i++
  if (i >= raw.length) return null
  i++
  while (i < raw.length && (raw[i] === ' ' || raw[i] === '\n' || raw[i] === '\r' || raw[i] === '\t')) i++
  if (i >= raw.length || raw[i] !== '"') return null
  i++

  let out = ''
  while (i < raw.length) {
    const ch = raw[i]
    if (ch === '"') return { value: out, complete: true }
    if (ch === '\\') {
      const next = raw[i + 1]
      if (next === undefined) return { value: out, complete: false }
      if (next === 'u') {
        // \uXXXX 还没凑齐 4 位就先停
        const hex = raw.slice(i + 2, i + 6)
        if (hex.length < 4) return { value: out, complete: false }
        const code = Number.parseInt(hex, 16)
        if (Number.isNaN(code)) return { value: out, complete: false }
        out += String.fromCharCode(code)
        i += 6
        continue
      }
      const map: Record<string, string> = { n: '\n', t: '\t', r: '\r', b: '\b', f: '\f' }
      out += map[next] ?? next
      i += 2
      continue
    }
    out += ch
    i++
  }
  return { value: out, complete: false }
}

/** 句子边界：先按这些切，念起来最自然 */
const SENTENCE_END = '，。！？；：、,.!?;:'

/**
 * 把流式到达的题面文本攒成"可念的片段"。
 *
 * 为什么不逐字送：合成是按段算的，一句一段最省开销；
 * 为什么不在片段过长时还等：括号、英文混排里可能长时间没有标点，
 * 攒到 24 字就硬切，宁可断在词中间也不能让第一声拖到 3 秒后。
 */
export function createSentenceBuffer(onPiece: (piece: string) => void): {
  feed: (delta: string) => void
  flush: () => void
} {
  let buf = ''
  return {
    feed(delta: string): void {
      buf += delta
      for (;;) {
        let cut = -1
        for (let i = 0; i < buf.length; i++) {
          if (SENTENCE_END.includes(buf[i])) {
            cut = i + 1
            break
          }
        }
        if (cut < 0) {
          if (buf.length >= 24) {
            const piece = buf.trim()
            buf = ''
            if (piece) onPiece(piece)
            continue
          }
          return
        }
        const piece = buf.slice(0, cut).trim()
        buf = buf.slice(cut)
        if (piece) onPiece(piece)
      }
    },
    flush(): void {
      const piece = buf.trim()
      buf = ''
      if (piece) onPiece(piece)
    }
  }
}

export interface PlannedQuestion {
  question: string
  /** 已校验过的 chunk id（不存在的已剔除） */
  sources: string[]
  qaItemId?: string
  focus?: string
  /** 一个有效 sources 都没有 → 资料不足出题，报告里要标出来 */
  insufficientContext: boolean
}

/**
 * 生成一道题。
 *
 * 返回 null 表示 LLM 调用或解析失败 —— 调用方应推 notice 并让用户重试。
 * 返回 insufficientContext=true 表示题目生成了，但没有资料支撑
 * （比如档案里只传了一份简历，还没传 JD）。
 */
export async function generateQuestion(args: {
  cfg: LlmConfig
  phase: Phase
  chunks: PromptChunk[]
  historyQuestions: string[]
  turn: Turn
  plannedTurns: number
  level: 'gentle' | 'standard' | 'pressure'
  /** 题面文本边生成边回调（delta, 目前已到达的完整前缀） */
  onQuestionText?: (delta: string, full: string) => void
  /** 上层取消（换题、用户抢话） */
  signal?: AbortSignal
}): Promise<PlannedQuestion | null> {
  const prompt = planQuestion({
    phase: args.phase,
    chunks: args.chunks,
    historyQuestions: args.historyQuestions
  })

  const { systemInterviewer } = await import('../llm/prompts')
  const system = systemInterviewer({
    phase: args.phase,
    turnIdx: args.turn.idx,
    plannedTurns: args.plannedTurns,
    level: args.level
  })

  try {
    const __t = Date.now()
    const messages = [
      { role: 'system' as const, content: system },
      { role: 'user' as const, content: prompt }
    ]

    let res
    if (args.onQuestionText) {
      // 流式：第一段文字一到就开始合成，不等整条 JSON
      let raw = ''
      let emitted = 0
      let firstAt = 0
      const onText = args.onQuestionText
      res = await chatStream(
        args.cfg,
        messages,
        (delta) => {
          raw += delta
          const partial = extractPartialQuestion(raw)
          if (!partial) return
          if (partial.value.length <= emitted) return
          if (!firstAt) {
            firstAt = Date.now()
            console.log('[T]   题面首字 ' + (firstAt - __t) + 'ms')
          }
          const piece = partial.value.slice(emitted)
          emitted = partial.value.length
          onText(piece, partial.value)
        },
        { signal: args.signal }
      )
      console.log('[T]   出题 LLM ' + (Date.now() - __t) + 'ms（流式）')
    } else {
      res = await chat(args.cfg, messages)
      console.log('[T]   出题 LLM ' + (Date.now() - __t) + 'ms')
    }

    const parsed = parseJson<PlanQuestionResult>(res.content)

    const question = (parsed.question ?? '').trim()
    if (!question) return null

    // 校验 sources —— 只保留真实存在的 id
    const validIds = new Set(args.chunks.map((c) => c.id))
    const sources = (parsed.sources ?? []).filter((id) => validIds.has(id))

    return {
      question,
      sources,
      qaItemId: parsed.qaItemId ?? undefined,
      focus: parsed.focus,
      insufficientContext: sources.length === 0
    }
  } catch (err) {
    console.warn('[question] 生成失败', (err as Error).message)
    return null
  }
}

/** 追问的返回结构（docs/06 §5） */
interface PlanFollowupResult {
  question: string
  focus?: string
}

/**
 * 生成一句追问。
 *
 * 追问失败不是致命的 —— 返回 null，runner 会跳过追问直接进下一题。
 * 这比"因为追问失败卡住整场面试"好。
 */
export async function generateFollowup(args: {
  cfg: LlmConfig
  turn: Turn
  reason: string
  hint: string
  plannedTurns: number
}): Promise<string | null> {
  const prompt = planFollowup({ turn: args.turn, reason: args.reason, hint: args.hint })

  const { systemInterviewer } = await import('../llm/prompts')
  const system = systemInterviewer({
    phase: args.turn.phase,
    turnIdx: args.turn.idx,
    plannedTurns: args.plannedTurns,
    level: 'standard'
  })

  try {
    const res = await chat(args.cfg, [
      { role: 'system', content: system },
      { role: 'user', content: prompt }
    ])
    const parsed = parseJson<PlanFollowupResult>(res.content)
    const q = (parsed.question ?? '').trim()
    return q || null
  } catch (err) {
    console.warn('[followup] 生成失败', (err as Error).message)
    return null
  }
}

/** 供调试：当前阶段的中文名 */
export function phaseLabel(phase: Phase): string {
  return PHASE_LABEL[phase]
}
