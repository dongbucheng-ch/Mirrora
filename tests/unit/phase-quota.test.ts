import { describe, expect, it } from 'vitest'
import { deriveQuota, quotaTotal, PHASE_ORDER } from '../../src/main/interview/phase-quota'

describe('phase quota derivation', () => {
  it('always sums exactly to the requested question count', () => {
    for (const total of [1, 2, 5, 6, 8, 10, 12, 15, 20, 30]) {
      expect(quotaTotal(deriveQuota(total))).toBe(total)
    }
  })

  it('gives every phase at least one question once there are enough to spread', () => {
    const quota = deriveQuota(5)
    for (const phase of PHASE_ORDER) {
      expect(quota[phase]).toBeGreaterThanOrEqual(1)
    }
  })

  it('does not invent questions when the count is below the phase count', () => {
    const quota = deriveQuota(2)
    expect(quotaTotal(quota)).toBe(2)
    expect(PHASE_ORDER.filter((p) => quota[p] > 0)).toHaveLength(2)
  })

  it('scales with the requested count', () => {
    const six = deriveQuota(6)
    const fifteen = deriveQuota(15)
    expect(quotaTotal(fifteen)).toBeGreaterThan(quotaTotal(six))
    expect(fifteen.resume_deep).toBeGreaterThanOrEqual(six.resume_deep)
  })

  it('weights resume and jd heavier than intro and closing', () => {
    const quota = deriveQuota(15)
    expect(quota.resume_deep).toBeGreaterThan(quota.intro)
    expect(quota.jd_skill).toBeGreaterThan(quota.closing)
  })

  it('shifts weight toward the focused phases', () => {
    const plain = deriveQuota(12)
    const focused = deriveQuota(12, ['behavior'])
    expect(focused.behavior).toBeGreaterThan(plain.behavior)
    expect(quotaTotal(focused)).toBe(12)
  })

  it('treats a zero or negative count as one question', () => {
    expect(quotaTotal(deriveQuota(0))).toBe(1)
    expect(quotaTotal(deriveQuota(-3))).toBe(1)
  })

  it('is deterministic', () => {
    expect(deriveQuota(15, ['resume_deep'])).toEqual(deriveQuota(15, ['resume_deep']))
  })
})
