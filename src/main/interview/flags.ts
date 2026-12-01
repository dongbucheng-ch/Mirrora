import { scoringEnabled as scoringFromEnv, followupEnabled as followupFromEnv } from './flags-env'

export interface InterviewFlags {
  scoringEnabled: boolean
  followupEnabled: boolean
  planningEnabled?: boolean
}

let override: InterviewFlags | null = null

export function setInterviewFlags(flags: InterviewFlags): void {
  override = { ...flags }
}

export const planningEnabledFromEnv = process.env.MIRRORA_INTERVIEW_PLANNING !== '0'

export function getInterviewFlags(): InterviewFlags {
  if (override) {
    return {
      ...override,
      planningEnabled: override.planningEnabled ?? planningEnabledFromEnv
    }
  }
  return {
    scoringEnabled: scoringFromEnv,
    followupEnabled: followupFromEnv,
    planningEnabled: planningEnabledFromEnv
  }
}

export const scoringEnabled = scoringFromEnv
export const followupEnabled = followupFromEnv
