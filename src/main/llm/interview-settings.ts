import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'

export interface InterviewSettings {
  scoringEnabled: boolean
  followupEnabled: boolean
}

export const DEFAULT_INTERVIEW_SETTINGS: InterviewSettings = {
  scoringEnabled: false,
  followupEnabled: false
}

const FILE = 'interview-settings.json'

export function loadInterviewSettings(dir: string): InterviewSettings {
  const path = join(dir, FILE)
  if (!existsSync(path)) return { ...DEFAULT_INTERVIEW_SETTINGS }

  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8')) as Partial<InterviewSettings>
    const out = { ...DEFAULT_INTERVIEW_SETTINGS }
    if (typeof parsed.scoringEnabled === 'boolean') out.scoringEnabled = parsed.scoringEnabled
    if (typeof parsed.followupEnabled === 'boolean') out.followupEnabled = parsed.followupEnabled
    return out
  } catch {
    return { ...DEFAULT_INTERVIEW_SETTINGS }
  }
}

export function saveInterviewSettings(
  dir: string,
  patch: Partial<InterviewSettings>
): InterviewSettings {
  const next = { ...loadInterviewSettings(dir), ...patch }
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, FILE), JSON.stringify(next, null, 2), 'utf8')
  return next
}
