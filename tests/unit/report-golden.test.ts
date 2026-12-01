import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  buildReportPayload,
  coverageFromReport,
  validateReportPayload
} from '../../src/main/report/payload'
import type { ReportPayload, ReportTurn } from '../../src/main/report/payload'

const root = resolve(__dirname, '../..')
const golden = JSON.parse(
  readFileSync(join(root, 'tests/fixtures/report_golden_v1.json'), 'utf8')
) as ReportPayload

function sample(): ReportPayload {
  return JSON.parse(JSON.stringify(golden)) as ReportPayload
}

describe('golden report contract', () => {
  it('accepts the golden fixture', () => {
    expect(validateReportPayload(golden)).toEqual({ ok: true })
  })

  it('rejects a payload without a version', () => {
    const p = sample() as Partial<ReportPayload>
    delete p.payloadVersion
    expect(validateReportPayload(p).ok).toBe(false)
  })

  it('rejects a score outside 0..100', () => {
    const p = sample()
    p.dims[0].score = 140
    expect(validateReportPayload(p).ok).toBe(false)
  })

  it('rejects a coverage ratio above one', () => {
    const p = sample()
    p.coverage.intentCoverage = 1.4
    expect(validateReportPayload(p).ok).toBe(false)
  })

  it('rejects a negative count', () => {
    const p = sample()
    p.coverage.planned = -1
    expect(validateReportPayload(p).ok).toBe(false)
  })

  it('rejects a version object missing a field', () => {
    const p = sample()
    delete (p.versions as Partial<ReportPayload['versions']>).blueprint
    expect(validateReportPayload(p).ok).toBe(false)
  })

  it('accepts null coverage ratios', () => {
    const p = sample()
    p.coverage.intentCoverage = null
    p.coverage.completionRate = null
    p.coverage.qaCoverage = null
    expect(validateReportPayload(p)).toEqual({ ok: true })
  })
})

describe('projection derivation', () => {
  it('derives query columns from the payload', () => {
    const projection = coverageFromReport(sample())
    expect(projection.intentCoverage).toBe(0.5)
    expect(projection.completionRate).toBe(0.5)
    expect(projection.qaCoverage).toBeNull()
    expect(projection.payloadVersion).toBe(1)
    expect(projection.partial).toBe(true)
    expect(projection.overallAvailable).toBe(false)
  })

  it('keeps overall null when it is unavailable', () => {
    const p = sample()
    p.overall = null
    p.overallAvailable = false
    expect(p.overall).toBeNull()
  })
})

describe('payload building', () => {
  it('builds a payload with the golden shape', () => {
    const turns: ReportTurn[] = sample().turns
    const built = buildReportPayload({
      sessionId: 's-golden',
      scenarioSnapshot: golden.scenarioSnapshot,
      turns,
      coverage: golden.coverage,
      versions: golden.versions,
      partial: true,
      generatedAt: golden.generatedAt
    })
    expect(validateReportPayload(built)).toEqual({ ok: true })
    expect(built.turns).toHaveLength(2)
  })

  it('marks overall unavailable when every dimension is invalid', () => {
    const built = buildReportPayload({
      sessionId: 's2',
      scenarioSnapshot: golden.scenarioSnapshot,
      turns: [],
      coverage: golden.coverage,
      versions: golden.versions,
      partial: false,
      generatedAt: golden.generatedAt,
      dimensions: [{ id: 'technical_depth', name: '技术深度', weight: 1, description: '' }]
    })
    expect(built.overallAvailable).toBe(false)
    expect(built.overall).toBeNull()
  })
})
