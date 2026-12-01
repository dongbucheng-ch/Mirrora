import { describe, expect, it } from 'vitest'
import {
  isReadOnlySession,
  legacyScoreLabel,
  legacyStateBadge,
  unattachedDocumentLabel
} from '../../src/renderer/src/lib/legacy'

describe('legacy state badge', () => {
  it('labels an aborted session as historical', () => {
    const badge = legacyStateBadge('aborted')
    expect(badge?.label).toContain('历史')
    expect(badge?.label).toContain('中止')
  })

  it('does not badge a current state', () => {
    expect(legacyStateBadge('finished')).toBeNull()
  })

  it('does not badge an unknown but non-legacy state', () => {
    expect(legacyStateBadge('asking')).toBeNull()
  })
})

describe('read-only sessions', () => {
  it('marks a legacy session read only', () => {
    expect(isReadOnlySession({ legacy: true })).toBe(true)
  })

  it('leaves a current session editable', () => {
    expect(isReadOnlySession({ legacy: false })).toBe(false)
  })

  it('treats a missing flag as editable', () => {
    expect(isReadOnlySession({})).toBe(false)
  })
})

describe('legacy score label', () => {
  it('marks historical scores as read only', () => {
    expect(legacyScoreLabel('legacy')).toContain('只读')
  })

  it('gives no label for new scores', () => {
    expect(legacyScoreLabel('deepseek')).toBe('')
  })
})

describe('unattached documents', () => {
  it('labels a document with no workspace', () => {
    expect(unattachedDocumentLabel(true)).toBe('未归属工作区')
  })

  it('gives no label when attached', () => {
    expect(unattachedDocumentLabel(false)).toBe('')
  })
})
