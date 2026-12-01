import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { runReportPipeline } from '../../src/main/report/pipeline'

const root = resolve(__dirname, '../..')
const payload = JSON.parse(
  readFileSync(join(root, 'tests/fixtures/report_golden_v1.json'), 'utf8')
) as Record<string, unknown>

type PipelineDeps = Parameters<typeof runReportPipeline>[1]

function deps(over: Partial<PipelineDeps> = {}): PipelineDeps {
  return {
    saveStatus: vi.fn(async () => undefined),
    generate: vi.fn(async () => payload),
    saveReady: vi.fn(async () => undefined),
    onEvent: vi.fn(),
    ...over
  }
}

describe('report pipeline', () => {
  it('moves pending to generating to ready', async () => {
    const d = deps()
    const result = await runReportPipeline({ sessionId: 's1', scoringEnabled: true }, d)

    expect(result.status).toBe('ready')
    const saveStatus = vi.mocked(d.saveStatus)
    expect(saveStatus.mock.calls.map((c) => c[0])).toEqual(['pending', 'generating', 'ready'])
  })

  it('retries generation once before giving up', async () => {
    let attempts = 0
    const d = deps({
      generate: vi.fn(async () => {
        attempts += 1
        if (attempts === 1) throw new Error('bad json')
        return payload
      })
    })

    const result = await runReportPipeline({ sessionId: 's1', scoringEnabled: true }, d)

    expect(attempts).toBe(2)
    expect(result.status).toBe('ready')
  })

  it('marks failed after the retry also fails', async () => {
    const d = deps({
      generate: vi.fn(async () => {
        throw new Error('timeout')
      })
    })

    const result = await runReportPipeline({ sessionId: 's1', scoringEnabled: true }, d)

    expect(result.status).toBe('failed')
    expect(d.saveReady).not.toHaveBeenCalled()
  })

  it('does not generate a report when scoring is disabled', async () => {
    const d = deps()
    const result = await runReportPipeline({ sessionId: 's1', scoringEnabled: false }, d)

    expect(result.status).toBe('not_applicable')
    expect(d.generate).not.toHaveBeenCalled()
    expect(d.saveReady).not.toHaveBeenCalled()
  })

  it('rejects a payload whose shape is invalid instead of saving it', async () => {
    const d = deps({ generate: vi.fn(async () => ({ payloadVersion: 1 })) })

    const result = await runReportPipeline({ sessionId: 's1', scoringEnabled: true }, d)

    expect(result.status).toBe('failed')
    expect(d.saveReady).not.toHaveBeenCalled()
  })
})
