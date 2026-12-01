import { scoringEnabled as scoringFromEnv, followupEnabled as followupFromEnv } from './flags-env'

export interface InterviewFlags {
  scoringEnabled: boolean
  followupEnabled: boolean
}

let override: InterviewFlags | null = null

export function setInterviewFlags(flags: InterviewFlags): void {
  override = { ...flags }
}

export function getInterviewFlags(): InterviewFlags {
  if (override) return { ...override }
  return { scoringEnabled: scoringFromEnv, followupEnabled: followupFromEnv }
}

export const scoringEnabled = scoringFromEnv
export const followupEnabled = followupFromEnv
