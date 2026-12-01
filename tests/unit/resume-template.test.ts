import { describe, expect, it } from 'vitest'
import { hasTemplateContent, renderResumeMarkdown } from '../../src/main/workspace/resume-template'

describe('resume template content detection', () => {
  it('treats an all-blank form as empty', () => {
    expect(hasTemplateContent({})).toBe(false)
    expect(
      hasTemplateContent({
        name: '张三',
        experience: '  ',
        education: '\n',
        projects: '',
        skills: ''
      })
    ).toBe(false)
  })

  it('does not count a name alone as content', () => {
    expect(hasTemplateContent({ name: '张三' })).toBe(false)
  })

  it('detects content in each of the four sections', () => {
    for (const key of ['experience', 'education', 'projects', 'skills'] as const) {
      expect(hasTemplateContent({ [key]: '有内容' })).toBe(true)
    }
  })
})

describe('resume markdown rendering', () => {
  it('renders only the sections that have content', () => {
    const md = renderResumeMarkdown({ name: '张三', experience: '五年后端', skills: 'Rust' })
    expect(md).toContain('# 张三')
    expect(md).toContain('## 个人经历')
    expect(md).toContain('五年后端')
    expect(md).toContain('## 技能')
    expect(md).not.toContain('## 教育背景')
    expect(md).not.toContain('## 项目经历')
  })

  it('falls back to a generic title when the name is blank', () => {
    const md = renderResumeMarkdown({ experience: '五年后端' })
    expect(md.startsWith('# 候选人')).toBe(true)
  })

  it('trims surrounding whitespace from section bodies', () => {
    const md = renderResumeMarkdown({ experience: '  五年后端  ' })
    expect(md).toContain('五年后端')
    expect(md).not.toContain('  五年后端  ')
  })
})
