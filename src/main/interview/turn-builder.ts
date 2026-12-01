import type { FollowupLevel, Phase, Turn } from './types'
import type { LlmConfig } from '../llm/deepseek'
import * as tts from '../voice/tts'
import { createSentenceBuffer, generateQuestionOutcome } from './questions'
import type { ScenarioBriefing } from '../llm/prompts'

export interface TurnBuilderDeps {
  retrieve: (args: {
    profileId: string
    query: string
    kinds: ('jd' | 'resume' | 'qa')[]
    topK: number
  }) => Promise<{ id: string; kind: string; text: string }[]>
  llmConfig: () => LlmConfig
  matchQa?: (args: { profileId: string; question: string }) => Promise<{
    id: string
    answer: string
    keyPoints?: string[]
  } | null>
}

export interface TurnBuilderInput {
  sessionId: string
  profileId: string
  phase: Phase
  idx: number
  followupDepth: number
  withVoice: boolean
  followupLevel: FollowupLevel
  plannedTurns: number
  turns: Turn[]
  briefing?: ScenarioBriefing
  deps: TurnBuilderDeps
}

export interface TurnFailure {
  code: string
  message: string
}

export interface BuiltTurn {
  turn: Turn
  chunks: { id: string; kind: string; text: string }[]
  qa: { id: string; answer: string; keyPoints?: string[] } | null
  failure?: TurnFailure
}

const PHASE_LABEL_OF = (p: Phase): string =>
  ({
    intro: '自我介绍',
    resume_deep: '项目经历 具体做了什么 难点',
    jd_skill: '岗位要求 技术能力',
    behavior: '团队协作 冲突 失败经历',
    closing: '你有什么想问的'
  })[p]

export async function buildTurn(input: TurnBuilderInput): Promise<BuiltTurn | null> {
  const { deps, phase, idx, followupDepth } = input

  const kinds: ('jd' | 'resume' | 'qa')[] =
    phase === 'jd_skill'
      ? ['jd', 'resume', 'qa']
      : phase === 'resume_deep'
        ? ['resume', 'jd', 'qa']
        : ['jd', 'resume', 'qa']

  const lastAnswer = [...input.turns].reverse().find((t) => t.answer)?.answer ?? ''
  const query = lastAnswer
    ? `${PHASE_LABEL_OF(phase)} ${lastAnswer.slice(0, 80)}`
    : PHASE_LABEL_OF(phase)

  let chunks: { id: string; kind: string; text: string }[] = []
  try {
    chunks = await deps.retrieve({
      profileId: input.profileId,
      query,
      kinds,
      topK: 6
    })
  } catch (err) {
    console.warn('[turn-builder] 检索失败', (err as Error).message)
  }

  const turnId = `${input.sessionId}-t${idx}${followupDepth > 0 ? `-f${followupDepth}` : ''}`

  let presynthStarted = false
  let streamedText = ''
  let presynthRest = ''
  const sentences = createSentenceBuffer((piece) => {
    if (!presynthStarted) {
      presynthStarted = true
      tts.presynth(turnId, piece)
    } else {
      presynthRest += piece
    }
  })

  const outcome = await generateQuestionOutcome({
    cfg: deps.llmConfig(),
    onQuestionText: input.withVoice
      ? (delta) => {
          streamedText += delta
          sentences.feed(delta)
        }
      : undefined,
    phase,
    chunks,
    historyQuestions: input.turns.filter((t) => t.followupDepth === 0).map((t) => t.question),
    turn: {
      id: turnId,
      sessionId: input.sessionId,
      idx,
      phase,
      question: '',
      questionSources: [],
      answerSource: 'voice',
      followupDepth,
      skipped: false
    },
    plannedTurns: input.plannedTurns,
    level: input.followupLevel,
    briefing: input.briefing
  })

  const planned = outcome.question

  if (planned && presynthStarted) {
    sentences.flush()
    if (presynthRest) tts.appendSynth(turnId, presynthRest)
    tts.endSynth(turnId)
    const norm = (s: string): string => s.replace(/\s+/g, '')
    if (norm(streamedText) !== norm(planned.question)) {
      console.warn('[T] 流式题面与最终文本不一致，丢弃预合成')
      tts.dropPresynth(turnId)
      presynthStarted = false
    }
  }

  if (!planned) {
    tts.dropPresynth(turnId)
    return {
      turn: {
        id: turnId,
        sessionId: input.sessionId,
        idx,
        phase,
        question: '',
        questionSources: [],
        answerSource: 'voice',
        followupDepth,
        skipped: false
      },
      chunks,
      qa: null,
      failure: {
        code: 'failure' in outcome ? outcome.code : 'INTERNAL',
        message: 'failure' in outcome ? outcome.message : '出题失败'
      }
    }
  }

  let qa: BuiltTurn['qa'] = null
  if (deps.matchQa) {
    try {
      qa = await deps.matchQa({ profileId: input.profileId, question: planned.question })
    } catch {
      qa = null
    }
  }

  return {
    turn: {
      id: turnId,
      sessionId: input.sessionId,
      idx,
      phase,
      question: planned.question,
      questionSources: planned.sources,
      qaItemId: qa?.id,
      answerSource: 'voice',
      followupDepth,
      skipped: false
    },
    chunks,
    qa
  }
}
