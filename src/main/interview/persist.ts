export interface PersistQueue<T> {
  enqueue: (value: T, key?: string) => void
  drain: () => Promise<void>
  epoch: () => number
  bumpEpoch: () => void
  onError: (fn: (err: unknown, value: T) => void) => void
}

const RETRY_DELAYS = [50, 150, 400]

export function createPersistQueue<T>(
  save: (value: T) => Promise<void>,
  defaultKey = 'default'
): PersistQueue<T> {
  const pending = new Map<string, T>()
  let running = false
  let current: Promise<void> = Promise.resolve()
  let epoch = 0
  let errorHandler: ((err: unknown, value: T) => void) | null = null

  async function run(): Promise<void> {
    if (running) return
    running = true
    try {
      while (pending.size > 0) {
        const [key, value] = pending.entries().next().value as [string, T]
        pending.delete(key)

        let lastError: unknown = null
        let ok = false
        for (let attempt = 0; attempt <= RETRY_DELAYS.length; attempt++) {
          try {
            await save(value)
            ok = true
            break
          } catch (err) {
            lastError = err
            if (attempt < RETRY_DELAYS.length) {
              await new Promise((r) => setTimeout(r, RETRY_DELAYS[attempt]))
            }
          }
        }
        if (!ok) errorHandler?.(lastError, value)
      }
    } finally {
      running = false
    }
  }

  return {
    enqueue(value: T, key: string = defaultKey) {
      pending.set(key, value)
      current = current.then(run, run)
    },
    drain() {
      return current.then(run)
    },
    epoch() {
      return epoch
    },
    bumpEpoch() {
      epoch += 1
    },
    onError(fn) {
      errorHandler = fn
    }
  }
}
