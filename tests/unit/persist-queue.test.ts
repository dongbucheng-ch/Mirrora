import { describe, expect, it, vi } from 'vitest'
import { createPersistQueue } from '../../src/main/interview/persist'

describe('persist queue', () => {
  it('runs saves strictly in enqueue order', async () => {
    const order: number[] = []
    const queue = createPersistQueue<number>(async (n) => {
      await new Promise((r) => setTimeout(r, n === 1 ? 15 : 1))
      order.push(n)
    })

    queue.enqueue(1, 'a')
    queue.enqueue(2, 'b')
    queue.enqueue(3, 'c')
    await queue.drain()

    expect(order).toEqual([1, 2, 3])
  })

  it('keeps the latest snapshot per key', async () => {
    const seen: string[] = []
    const queue = createPersistQueue<string>(async (v) => {
      seen.push(v)
    }, 'session')

    queue.enqueue('a', 's1')
    queue.enqueue('b', 's1')
    await queue.drain()

    expect(seen[seen.length - 1]).toBe('b')
  })

  it('retries a failing save before giving up', async () => {
    let attempts = 0
    const queue = createPersistQueue<number>(async () => {
      attempts += 1
      if (attempts < 3) throw new Error('disk busy')
    })

    queue.enqueue(1)
    await queue.drain()

    expect(attempts).toBe(3)
  })

  it('reports failure after exhausting retries and keeps draining', async () => {
    const onError = vi.fn()
    const done: number[] = []
    const queue = createPersistQueue<number>(async (n) => {
      if (n === 1) throw new Error('permanent')
      done.push(n)
    })

    queue.onError(onError)
    queue.enqueue(1, 'bad')
    queue.enqueue(2, 'good')
    await queue.drain()

    expect(done).toEqual([2])
    expect(onError).toHaveBeenCalledTimes(1)
  })

  it('discards results whose epoch is stale', async () => {
    const saved: string[] = []
    let release: (() => void) | null = null
    const queue = createPersistQueue<string>(async (v) => {
      if (v === 'slow') {
        await new Promise<void>((r) => {
          release = r
        })
        saved.push(v)
        return
      }
      saved.push(v)
    })

    const releaseSlow = (): void => {
      const fn = release as (() => void) | null
      if (fn) fn()
    }

    const epoch = queue.epoch()
    queue.enqueue('slow', 's1')
    queue.bumpEpoch()
    queue.enqueue('fresh', 's1')
    releaseSlow()
    await queue.drain()

    expect(saved).toContain('fresh')
    expect(queue.epoch()).toBeGreaterThan(epoch)
  })
})
