import { describe, expect, it } from 'vitest'
import {
  buildLlmPatch,
  isLlmFormComplete,
  type LlmFormValues
} from '../../src/renderer/src/lib/llmSettings'

const VALUES: LlmFormValues = {
  baseUrl: 'https://example.com/v1',
  modelChat: 'deepseek-flash',
  modelScore: 'deepseek-v4-pro',
  thinkingChat: 'disabled',
  thinkingScore: 'high'
}

describe('llm patch building', () => {
  it('always carries the base url so a footer save persists it', () => {
    const patch = buildLlmPatch(VALUES, '')
    expect(patch.baseUrl).toBe('https://example.com/v1')
    expect(patch.modelChat).toBe('deepseek-flash')
  })

  it('omits the key when the field is left blank', () => {
    expect(buildLlmPatch(VALUES, '   ').apiKey).toBeUndefined()
  })

  it('trims and includes a typed key', () => {
    expect(buildLlmPatch(VALUES, '  sk-abc  ').apiKey).toBe('sk-abc')
  })

  it('does not drop the other fields when a key is present', () => {
    const patch = buildLlmPatch(VALUES, 'sk-1')
    expect(patch.thinkingChat).toBe('disabled')
    expect(patch.thinkingScore).toBe('high')
    expect(patch.modelScore).toBe('deepseek-v4-pro')
  })

  it('flags an incomplete form so save can be refused early', () => {
    expect(isLlmFormComplete(VALUES)).toBe(true)
    expect(isLlmFormComplete({ ...VALUES, baseUrl: '  ' })).toBe(false)
  })
})
