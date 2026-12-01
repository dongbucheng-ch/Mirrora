import type { FollowupLevel, Phase, Preset } from './engine'

export interface ScenarioInterviewConfig {
  question_count?: number
  duration_minutes?: number
  follow_up_depth?: number
  follow_up_rules?: string[]
}

export interface ScenarioSnapshot {
  id: string
  name: string
  version: string
  config: Record<string, unknown>
  capturedAt: string
}

export interface EffectiveConfig {
  preset: Preset
  followup: FollowupLevel
  question_count: number
  duration_minutes: number
  follow_up_depth: number
  follow_up_rules: string[]
  scoring_enabled: boolean
  scenario_id: string | null
  scenario_name: string | null
  scenario_version: string | null
}

export const PRESET_MULTIPLIER: Record<Preset, number> = {
  quick: 1,
  standard: 1.5
}

export const FOLLOWUP_DEPTH_OFFSET: Record<FollowupLevel, number> = {
  gentle: -1,
  standard: 0,
  pressure: 1
}

export const FALLBACK_QUESTION_COUNT = 8
export const FALLBACK_DURATION_MINUTES = 15
export const FALLBACK_FOLLOWUP_DEPTH = 1

function positiveInt(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null
  const rounded = Math.floor(value)
  return rounded > 0 ? rounded : null
}

function depth(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null
  if (value < 0) return null
  return Math.floor(value)
}

function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value.filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
}

export function readScenarioConfig(snapshot: ScenarioSnapshot | null): ScenarioInterviewConfig {
  if (!snapshot) return {}
  const raw = snapshot.config['interview_config']
  if (typeof raw !== 'object' || raw === null) return {}
  const src = raw as Record<string, unknown>
  return {
    question_count: positiveInt(src.question_count) ?? undefined,
    duration_minutes: positiveInt(src.duration_minutes) ?? undefined,
    follow_up_depth: depth(src.follow_up_depth) ?? undefined,
    follow_up_rules: stringList(src.follow_up_rules)
  }
}

export function resolveEffectiveConfig(args: {
  scenario: ScenarioSnapshot | null
  preset: Preset
  followup: FollowupLevel
  scoringEnabled: boolean
}): EffectiveConfig {
  const cfg = readScenarioConfig(args.scenario)
  const baseQuestions = cfg.question_count ?? FALLBACK_QUESTION_COUNT
  const baseDuration = cfg.duration_minutes ?? FALLBACK_DURATION_MINUTES
  const baseDepth = cfg.follow_up_depth ?? FALLBACK_FOLLOWUP_DEPTH

  const multiplier = PRESET_MULTIPLIER[args.preset]
  const questionCount = Math.max(1, Math.round(baseQuestions * multiplier))
  const durationMinutes = Math.max(1, Math.round(baseDuration * multiplier))
  const followUpDepth = Math.max(0, baseDepth + FOLLOWUP_DEPTH_OFFSET[args.followup])

  return {
    preset: args.preset,
    followup: args.followup,
    question_count: questionCount,
    duration_minutes: durationMinutes,
    follow_up_depth: followUpDepth,
    follow_up_rules: cfg.follow_up_rules ?? [],
    scoring_enabled: args.scoringEnabled,
    scenario_id: args.scenario?.id ?? null,
    scenario_name: args.scenario?.name ?? null,
    scenario_version: args.scenario?.version ?? null
  }
}

export interface ScenarioTeaching {
  objectives: string[]
  dimensions: string[]
  difficulties: string[]
  focusPhases: Phase[]
}

const FOCUS_PHASE_BY_KEYWORD: { key: string; phase: Phase }[] = [
  { key: '简历', phase: 'resume_deep' },
  { key: '项目', phase: 'resume_deep' },
  { key: '技术', phase: 'jd_skill' },
  { key: '岗位', phase: 'jd_skill' },
  { key: '协作', phase: 'behavior' },
  { key: '沟通', phase: 'behavior' }
]

export function readScenarioTeaching(snapshot: ScenarioSnapshot | null): ScenarioTeaching {
  if (!snapshot) return { objectives: [], dimensions: [], difficulties: [], focusPhases: [] }
  const objectives = stringList(snapshot.config['objectives'])
  const dimensions = stringList(snapshot.config['dimensions'])
  const difficulties = stringList(snapshot.config['difficulties'])
  const focusPhases = new Set<Phase>()
  for (const text of [...objectives, ...stringList(snapshot.config['focus'])]) {
    for (const rule of FOCUS_PHASE_BY_KEYWORD) {
      if (text.includes(rule.key)) focusPhases.add(rule.phase)
    }
  }
  return {
    objectives,
    dimensions,
    difficulties: difficulties.length > 0 ? difficulties : ['easy', 'medium', 'hard'],
    focusPhases: [...focusPhases]
  }
}

export function effectiveConfigLabel(config: EffectiveConfig): string {
  const scenario = config.scenario_name
    ? `${config.scenario_name} v${config.scenario_version ?? ''}`.trim()
    : '未绑定场景'
  const scoring = config.scoring_enabled ? '评分开启' : '不评分'
  return `${scenario} · ${config.question_count} 题 · ${config.duration_minutes} 分钟 · 追问深度 ${config.follow_up_depth} · ${scoring}`
}
