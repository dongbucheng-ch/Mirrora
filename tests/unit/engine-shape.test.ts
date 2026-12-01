import { describe, expect, it } from 'vitest'
import { isEngineMessage } from '../../src/main/engine/shape'

describe('engine message guard', () => {
  it('accepts an ok response', () => {
    expect(isEngineMessage({ id: '1', ok: true, data: { pong: true } })).toBe(true)
  })

  it('accepts a progress event', () => {
    expect(
      isEngineMessage({ id: '2', event: 'progress', progress: { status: 'parsing', percent: 0.1 } })
    ).toBe(true)
  })

  it('accepts an error response with code and message', () => {
    expect(
      isEngineMessage({ id: '3', ok: false, error: { code: 'BAD_PARAMS', message: 'bad' } })
    ).toBe(true)
  })

  it('rejects an ok response carrying an error', () => {
    expect(
      isEngineMessage({ id: '1', ok: true, data: {}, error: { code: 'X', message: 'y' } })
    ).toBe(false)
  })

  it('rejects an error response missing code', () => {
    expect(isEngineMessage({ id: '3', ok: false, error: { message: 'bad' } })).toBe(false)
  })

  it('rejects an error response missing the error object entirely', () => {
    expect(isEngineMessage({ id: '3', ok: false })).toBe(false)
  })

  it('rejects a response without id', () => {
    expect(isEngineMessage({ ok: true, data: {} })).toBe(false)
  })

  it('rejects a progress event without progress', () => {
    expect(isEngineMessage({ id: '2', event: 'progress' })).toBe(false)
  })

  it('rejects non-object payloads', () => {
    expect(isEngineMessage(null)).toBe(false)
    expect(isEngineMessage('x')).toBe(false)
    expect(isEngineMessage(42)).toBe(false)
  })
})
