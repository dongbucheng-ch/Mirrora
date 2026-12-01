import { describe, expect, it } from 'vitest'
import {
  canRetry,
  empty,
  failed,
  loading,
  ready,
  resolveRead,
  resolveWrite
} from '../../src/renderer/src/lib/asyncState'

describe('state shapes', () => {
  it('marks loading as non retryable', () => {
    expect(canRetry(loading())).toBe(false)
  })

  it('marks ready as non retryable', () => {
    expect(canRetry(ready())).toBe(false)
  })

  it('marks empty with its message', () => {
    expect(empty('还没有内容').phase).toBe('empty')
    expect(empty('还没有内容').message).toBe('还没有内容')
  })

  it('allows retry on a failure', () => {
    expect(canRetry(failed('网络出错'))).toBe(true)
  })

  it('disallows retry when the failure is not retryable', () => {
    expect(canRetry(failed('参数错误', false))).toBe(false)
  })
})

describe('read resolution', () => {
  it('returns ready for a non empty result', () => {
    const r = resolveRead({ ok: true, data: [1, 2] }, (d) => d.length === 0, '空')
    expect(r.state.phase).toBe('ready')
    expect(r.data).toEqual([1, 2])
  })

  it('returns empty when the result has no rows', () => {
    const r = resolveRead({ ok: true, data: [] as number[] }, (d) => d.length === 0, '还没有会话')
    expect(r.state.phase).toBe('empty')
    expect(r.state.message).toBe('还没有会话')
  })

  it('returns a retryable error when the call fails', () => {
    const r = resolveRead<number[]>({ ok: false, message: '读取失败' }, () => false, '空')
    expect(r.state.phase).toBe('error')
    expect(r.state.message).toBe('读取失败')
    expect(canRetry(r.state)).toBe(true)
    expect(r.data).toBeNull()
  })
})

describe('write resolution', () => {
  it('reports success with a confirmation message', () => {
    expect(resolveWrite({ ok: true }, '已保存').message).toBe('已保存')
  })

  it('reports failure with the server message', () => {
    const s = resolveWrite({ ok: false, message: '名字重复' }, '已保存')
    expect(s.phase).toBe('error')
    expect(s.message).toBe('名字重复')
  })

  it('falls back to a default message when none is given', () => {
    expect(resolveWrite({ ok: false }, '已保存').message).toBe('操作失败')
  })

  it('accepts a boolean result', () => {
    expect(resolveWrite(true, '已删除').phase).toBe('ready')
    expect(resolveWrite(false, '已删除').phase).toBe('error')
  })
})
