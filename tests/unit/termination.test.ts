import { describe, expect, it } from 'vitest'
import {
  isTerminalState,
  normalizeOnStartup,
  terminationLabel,
  persistFailureNotice,
  TERMINAL_STATES
} from '../../src/main/interview/termination'

describe('terminal state classification', () => {
  it('treats the four end states as terminal', () => {
    for (const state of TERMINAL_STATES) {
      expect(isTerminalState(state)).toBe(true)
    }
  })

  it('treats in flight states as non terminal', () => {
    for (const state of [
      'created',
      'preparing',
      'asking',
      'listening',
      'transcribing',
      'evaluating'
    ]) {
      expect(isTerminalState(state)).toBe(false)
    }
  })

  it('leaves terminal sessions alone on startup', () => {
    for (const state of TERMINAL_STATES) {
      expect(normalizeOnStartup(state)).toBeNull()
    }
  })

  it('marks every non terminal session as interrupted on startup', () => {
    for (const state of ['created', 'preparing', 'asking', 'listening', 'evaluating']) {
      expect(normalizeOnStartup(state)).toBe('interrupted')
    }
  })
})

describe('termination labels', () => {
  it('distinguishes finishing from closing', () => {
    expect(terminationLabel('finished')).toBe('已完成')
    expect(terminationLabel('closed')).toBe('已关闭')
  })

  it('names the unexpected case', () => {
    expect(terminationLabel('interrupted')).toBe('意外中断')
  })

  it('passes unknown states through rather than inventing a label', () => {
    expect(terminationLabel('aborted')).toBe('aborted')
  })
})

describe('persist failure notice', () => {
  it('tells the user the record may be missing', () => {
    const notice = persistFailureNotice('abcdef123456')
    expect(notice.level).toBe('error')
    expect(notice.message).toContain('可能没有保存成功')
    expect(notice.message).toContain('abcdef12')
  })
})
