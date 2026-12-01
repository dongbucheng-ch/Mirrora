import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  DEFAULT_INTERVIEW_SETTINGS,
  loadInterviewSettings,
  saveInterviewSettings
} from '../../src/main/llm/interview-settings'

let dir: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'mirrora-settings-'))
})

afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

describe('interview settings', () => {
  it('defaults to scoring and follow-up disabled', () => {
    expect(DEFAULT_INTERVIEW_SETTINGS).toEqual({ scoringEnabled: false, followupEnabled: false })
  })

  it('returns defaults when the file does not exist', () => {
    expect(loadInterviewSettings(dir)).toEqual(DEFAULT_INTERVIEW_SETTINGS)
  })

  it('persists a patch and reads it back', () => {
    saveInterviewSettings(dir, { scoringEnabled: true })
    expect(loadInterviewSettings(dir)).toEqual({ scoringEnabled: true, followupEnabled: false })
  })

  it('keeps unrelated fields when patching one field', () => {
    saveInterviewSettings(dir, { scoringEnabled: true, followupEnabled: true })
    saveInterviewSettings(dir, { followupEnabled: false })
    expect(loadInterviewSettings(dir)).toEqual({ scoringEnabled: true, followupEnabled: false })
  })

  it('falls back to defaults when the file is corrupt', async () => {
    const { writeFileSync } = await import('node:fs')
    writeFileSync(join(dir, 'interview-settings.json'), '{not json', 'utf8')
    expect(loadInterviewSettings(dir)).toEqual(DEFAULT_INTERVIEW_SETTINGS)
  })

  it('ignores non-boolean values from the file', async () => {
    const { writeFileSync } = await import('node:fs')
    writeFileSync(
      join(dir, 'interview-settings.json'),
      JSON.stringify({ scoringEnabled: 'yes', followupEnabled: 1 }),
      'utf8'
    )
    expect(loadInterviewSettings(dir)).toEqual(DEFAULT_INTERVIEW_SETTINGS)
  })
})
