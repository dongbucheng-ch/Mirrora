import type { LlmConfig } from '../llm/deepseek'
import { chat, chatStream, parseJson } from '../llm/deepseek'
import {
  PHASE_LABEL,
  planFollowup,
  planQuestion,
  type PromptChunk,
  type ScenarioBriefing
} from '../llm/prompts'
import type { Phase, Turn } from './types'

interface PlanQuestionResult {
  question: string
  sources?: string[]
  qaItemId?: string | null
  focus?: string
}

function extractPartialQuestion(raw: string): { value: string; complete: boolean } | null {
  const key = '"question"'
  const k = raw.indexOf(key)
  if (k < 0) return null

  let i = k + key.length
  while (i < raw.length && raw[i] !== ':') i++
  if (i >= raw.length) return null
  i++
  while (
    i < raw.length &&
    (raw[i] === ' ' || raw[i] === '\n' || raw[i] === '\r' || raw[i] === '\t')
  )
    i++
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

const SENTENCE_END = '，。！？；：、,.!?;:'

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
  sources: string[]
  qaItemId?: string
  focus?: string
  insufficientContext: boolean
}

export async function generateQuestion(args: {
  cfg: LlmConfig
  phase: Phase
  chunks: PromptChunk[]
  historyQuestions: string[]
  turn: Turn
  plannedTurns: number
  level: 'gentle' | 'standard' | 'pressure'
  onQuestionText?: (delta: string, full: string) => void
  signal?: AbortSignal
}): Promise<PlannedQuestion | null> {
  const outcome = await generateQuestionOutcome(args)
  return outcome.question
}

export interface QuestionFailure {
  question: null
  code: string
  message: string
}

export type QuestionOutcome = { question: PlannedQuestion } | QuestionFailure

export async function generateQuestionOutcome(args: {
  cfg: LlmConfig
  phase: Phase
  chunks: PromptChunk[]
  historyQuestions: string[]
  turn: Turn
  plannedTurns: number
  level: 'gentle' | 'standard' | 'pressure'
  briefing?: ScenarioBriefing
  onQuestionText?: (delta: string, full: string) => void
  signal?: AbortSignal
}): Promise<QuestionOutcome> {
  const prompt = planQuestion({
    phase: args.phase,
    chunks: args.chunks,
    historyQuestions: args.historyQuestions,
    briefing: args.briefing
  })

  const { systemInterviewer } = await import('../llm/prompts')
  const system = systemInterviewer({
    phase: args.phase,
    turnIdx: args.turn.idx,
    plannedTurns: args.plannedTurns,
    level: args.level,
    briefing: args.briefing
  })

  try {
    const __t = Date.now()
    const messages = [
      { role: 'system' as const, content: system },
      { role: 'user' as const, content: prompt }
    ]

    let res
    if (args.onQuestionText) {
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
    if (!question) {
      return {
        question: null,
        failure: null,
        code: 'MODEL_OUTPUT_INVALID',
        message: '模型没有返回题目'
      } as never
    }

    const validIds = new Set(args.chunks.map((c) => c.id))
    const sources = (parsed.sources ?? []).filter((id) => validIds.has(id))

    return {
      question: {
        question,
        sources,
        qaItemId: parsed.qaItemId ?? undefined,
        focus: parsed.focus,
        insufficientContext: sources.length === 0
      }
    }
  } catch (err) {
    const e = err as { code?: string; message?: string }
    console.warn('[question] 生成失败', e.code ?? '', e.message ?? String(err))
    return {
      question: null,
      code: e.code ?? 'INTERNAL',
      message: e.message ?? String(err)
    }
  }
}

interface PlanFollowupResult {
  question: string
  focus?: string
}

export async function generateFollowup(args: {
  cfg: LlmConfig
  turn: Turn
  reason: string
  hint: string
  plannedTurns: number
  briefing?: ScenarioBriefing
}): Promise<string | null> {
  const prompt = planFollowup({ turn: args.turn, reason: args.reason, hint: args.hint })

  const { systemInterviewer } = await import('../llm/prompts')
  const system = systemInterviewer({
    phase: args.turn.phase,
    turnIdx: args.turn.idx,
    plannedTurns: args.plannedTurns,
    level: 'standard',
    briefing: args.briefing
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

export function phaseLabel(phase: Phase): string {
  return PHASE_LABEL[phase]
}
