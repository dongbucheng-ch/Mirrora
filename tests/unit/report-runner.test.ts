import { describe, expect, it, vi } from 'vitest'
import { runReportPipeline, type ReportStatus } from '../../src/main/report/pipeline'
import type { ReportPayload } from '../../src/main/report/payload'

function minimalPayload(over: Partial<ReportPayload> = {}): ReportPayload {
  return {
    payloadVersion: 1,
    sessionId: 's1',
    scenarioSnapshot: { schemaVersion: '1', scenarioId: 'sc-1', version: '1.0.0' },
    overall: 72.5,
    overallAvailable: true,
    dims: [],
    turns: [],
    coverage: {
      planned: 8,
      effectivePlanned: 8,
      completed: 6,
      covered: 1,
      skipped: 0,
      invalidated: 0,
      unfinished: 1,
      intentCoverage: 0.875,
      completionRate: 0.75,
      qaCoverage: null,
      skippedReasons: []
    },
    versions: {
      scoringRules: 'quick',
      engine: '0.1.0',
      prompt: 'v1',
      blueprint: '1.0.0',
      scenario: '1.0.0'
    },
    partial: false,
    generatedAt: '2026-12-02T00:00:00+08:00',
    ...over
  }
}

interface Harness {
  statuses: ReportStatus[]
  events: string[]
  deps: Parameters<typeof runReportPipeline>[1]
}

function deps(over: Partial<Parameters<typeof runReportPipeline>[1]> = {}): Harness {
  const statuses: ReportStatus[] = []
  const events: string[] = []
  return {
    statuses,
    events,
    deps: {
      saveStatus: vi.fn(async (status: ReportStatus) => {
        statuses.push(status)
      }),
      generate: vi.fn(async () => minimalPayload()),
      saveReady: vi.fn(async () => {}),
      onEvent: vi.fn((e: { type: string }) => {
        events.push(e.type)
      }),
      ...over
    }
  }
}

describe('report pipeline', () => {
  it('marks a session without scoring as not applicable', async () => {
    const h = deps()
    const r = await runReportPipeline({ sessionId: 's1', scoringEnabled: false }, h.deps)
    expect(r.status).toBe('not_applicable')
    expect(h.statuses).toEqual(['not_applicable'])
    expect(h.deps.generate).not.toHaveBeenCalled()
  })

  it('moves pending to generating to ready on success', async () => {
    const h = deps()
    const r = await runReportPipeline({ sessionId: 's1', scoringEnabled: true }, h.deps)
    expect(r.status).toBe('ready')
    expect(h.statuses).toEqual(['pending', 'generating', 'ready'])
    expect(h.deps.saveReady).toHaveBeenCalledOnce()
  })

  it('retries once after a failure and succeeds', async () => {
    let attempt = 0
    const h = deps({
      generate: vi.fn(async () => {
        attempt += 1
        if (attempt === 1) throw new Error('第一次失败')
        return minimalPayload()
      })
    })
    const r = await runReportPipeline({ sessionId: 's1', scoringEnabled: true }, h.deps)
    expect(attempt).toBe(2)
    expect(r.status).toBe('ready')
  })

  it('records the failure reason after both attempts fail', async () => {
    const h = deps({
      generate: vi.fn(async () => {
        throw new Error('模型超时')
      })
    })
    const r = await runReportPipeline({ sessionId: 's1', scoringEnabled: true }, h.deps)
    expect(r.status).toBe('failed')
    expect(r.error).toContain('模型超时')
    expect(h.statuses).toContain('failed')
  })

  it('rejects an invalid payload instead of saving it', async () => {
    const h = deps({ generate: vi.fn(async () => ({ payloadVersion: 1 })) })
    const r = await runReportPipeline({ sessionId: 's1', scoringEnabled: true }, h.deps)
    expect(r.status).toBe('failed')
    expect(h.deps.saveReady).not.toHaveBeenCalled()
  })

  it('emits an event for each observed state', async () => {
    const h = deps()
    await runReportPipeline({ sessionId: 's1', scoringEnabled: true }, h.deps)
    expect(h.events).toContain('report:generating')
    expect(h.events).toContain('report:ready')
  })
})
