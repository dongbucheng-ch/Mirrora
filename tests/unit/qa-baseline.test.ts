import { describe, expect, it } from 'vitest'
import { scoreTurn, qaChunksOf } from '../../src/main/llm/prompts'

const JD = { id: 'j1', kind: 'jd', text: '要求精通 Redis' }
const RESUME = { id: 'r1', kind: 'resume', text: '做过缓存优化' }
const QA = { id: 'q1', kind: 'qa', text: '缓存击穿用互斥锁，只让一个请求回源' }

describe('qa baseline selection', () => {
  it('separates qa chunks from the rest', () => {
    expect(qaChunksOf({ baseChunks: [JD, RESUME, QA] })).toEqual([QA])
  })

  it('returns nothing when no qa chunk was retrieved', () => {
    expect(qaChunksOf({ baseChunks: [JD, RESUME] })).toEqual([])
  })
})

describe('scoring prompt baseline', () => {
  it('renders the qa chunk as the primary baseline when one is present', () => {
    const prompt = scoreTurn({
      question: '缓存击穿怎么办',
      answer: '用互斥锁',
      baseline: { baseChunks: [JD, QA] }
    })
    expect(prompt).toContain('准备过答案')
    expect(prompt).toContain('只让一个请求回源')
    expect(prompt).toContain('要求精通 Redis')
  })

  it('falls back to jd and resume when nothing hit the qa library', () => {
    const prompt = scoreTurn({
      question: '介绍一下项目',
      answer: '做过缓存优化',
      baseline: { baseChunks: [JD, RESUME] }
    })
    expect(prompt).not.toContain('准备过答案')
    expect(prompt).toContain('做过缓存优化')
  })

  it('says there is no material rather than rendering an empty block', () => {
    const prompt = scoreTurn({ question: 'q', answer: 'a', baseline: { baseChunks: [] } })
    expect(prompt).toContain('（没有相关资料）')
  })

  it('still asks for evidence with a source of qa', () => {
    const prompt = scoreTurn({
      question: 'q',
      answer: 'a',
      baseline: { baseChunks: [QA] }
    })
    expect(prompt).toContain('source="qa"')
  })
})
