import type { Phase } from './types'

export type IntentStatus =
  'pending' | 'window' | 'asked' | 'completed' | 'covered_by_answer' | 'skipped' | 'invalidated'

export type IntentSource = 'blueprint' | 'opportunity'

export interface QuestionIntent {
  id: string
  phase: Phase
  dimension: string
  objective: string
  priority: number
  difficulty: string
  constraints: Record<string, unknown>
  status: IntentStatus
  source: IntentSource
  order: number
  statusReason?: string
}

export interface Blueprint {
  version: number
  intents: QuestionIntent[]
  createdAt: string
}

export const PHASE_ORDER: Phase[] = ['intro', 'resume_deep', 'jd_skill', 'behavior', 'closing']

export function isTerminal(status: IntentStatus): boolean {
  return (
    status === 'completed' ||
    status === 'covered_by_answer' ||
    status === 'skipped' ||
    status === 'invalidated'
  )
}

export function isSelectable(status: IntentStatus): boolean {
  return status === 'pending' || status === 'window'
}

export function deterministicBlueprint(args: {
  questionCount: number
  difficulties: string[]
  dimensions: string[]
}): Blueprint {
  const { questionCount, difficulties, dimensions } = args
  const perPhase = Math.max(1, Math.ceil(questionCount / PHASE_ORDER.length))
  const intents: QuestionIntent[] = []
  let order = 1

  for (const phase of PHASE_ORDER) {
    for (let i = 0; i < perPhase && intents.length < questionCount; i++) {
      intents.push({
        id: `bp-${order}`,
        phase,
        dimension: dimensions[i % dimensions.length] ?? 'general',
        objective: `${phase} 阶段考察目标 ${i + 1}`,
        priority: Math.max(1, 5 - i),
        difficulty: difficulties[i % difficulties.length] ?? 'medium',
        constraints: {},
        status: 'pending',
        source: 'blueprint',
        order
      })
      order += 1
    }
  }

  return {
    version: 1,
    intents,
    createdAt: new Date().toISOString()
  }
}
