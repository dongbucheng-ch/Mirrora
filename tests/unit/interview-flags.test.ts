import { afterEach, describe, expect, it } from 'vitest'
import { getInterviewFlags, setInterviewFlags } from '../../src/main/interview/flags'

afterEach(() => {
  setInterviewFlags({
    scoringEnabled: process.env.MIRRORA_INTERVIEW_SCORE === '1',
    followupEnabled: process.env.MIRRORA_INTERVIEW_FOLLOWUP === '1'
  })
})

describe('interview flags', () => {
  it('returns the override once set', () => {
    setInterviewFlags({ scoringEnabled: true, followupEnabled: false, planningEnabled: true })
    expect(getInterviewFlags()).toEqual({
      scoringEnabled: true,
      followupEnabled: false,
      planningEnabled: true
    })
  })

  it('reflects a later override', () => {
    setInterviewFlags({ scoringEnabled: true, followupEnabled: true })
    setInterviewFlags({ scoringEnabled: false, followupEnabled: true })
    const flags = getInterviewFlags()
    expect(flags.scoringEnabled).toBe(false)
    expect(flags.followupEnabled).toBe(true)
  })

  it('does not leak mutations of the returned object', () => {
    setInterviewFlags({ scoringEnabled: true, followupEnabled: false })
    const flags = getInterviewFlags()
    flags.scoringEnabled = false
    expect(getInterviewFlags().scoringEnabled).toBe(true)
  })
})
