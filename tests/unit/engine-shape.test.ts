import { describe, expect, it } from 'vitest'

function isEngineOk(msg: unknown): boolean {
  if (typeof msg !== 'object' || msg === null) return false
  const m = msg as Record<string, unknown>
  return 'id' in m && m.ok === true && 'data' in m && !('event' in m) && !('error' in m)
}

function isEngineFail(msg: unknown): boolean {
  if (typeof msg !== 'object' || msg === null) return false
  const m = msg as Record<string, unknown>
  const err = m.error as Record<string, unknown> | undefined
  return (
    'id' in m &&
    m.ok === false &&
    typeof err === 'object' &&
    err !== null &&
    typeof err.code === 'string' &&
    typeof err.message === 'string'
  )
}

function isEngineProgress(msg: unknown): boolean {
  if (typeof msg !== 'object' || msg === null) return false
  const m = msg as Record<string, unknown>
  return (
    'id' in m && m.event === 'progress' && typeof m.progress === 'object' && m.progress !== null
  )
}

describe('engine stdio envelope shape', () => {
  it('accepts an ok response', () => {
    expect(isEngineOk({ id: '1', ok: true, data: { pong: true } })).toBe(true)
  })

  it('accepts a progress event', () => {
    expect(
      isEngineProgress({
        id: '2',
        event: 'progress',
        progress: { status: 'parsing', percent: 0.1 }
      })
    ).toBe(true)
  })

  it('accepts an error response with code and message', () => {
    expect(
      isEngineFail({ id: '3', ok: false, error: { code: 'BAD_PARAMS', message: 'bad' } })
    ).toBe(true)
  })

  it('rejects an error response missing code', () => {
    expect(isEngineFail({ id: '3', ok: false, error: { message: 'bad' } })).toBe(false)
  })

  it('rejects a response both ok and error', () => {
    expect(isEngineOk({ id: '1', ok: true, data: {}, error: { code: 'X', message: 'y' } })).toBe(
      false
    )
  })

  it('rejects non-object payloads', () => {
    expect(isEngineOk(null)).toBe(false)
    expect(isEngineOk('x')).toBe(false)
  })
})
