import type { TtsTask, TaskIdentity, DropReason } from './tts-task'
import { isTerminal, taskIdOf, transition } from './tts-task'

export interface QueueOptions {
  capacity: number
  now?: () => number
}

export class TtsQueue {
  private tasks = new Map<string, TtsTask>()
  private order: string[] = []
  private capacity: number
  private now: () => number

  constructor(options: QueueOptions) {
    this.capacity = options.capacity
    this.now = options.now ?? Date.now
    void this.now
  }

  enqueue(input: TaskIdentity & { text: string; priority: number }): TtsTask | null {
    const taskId = taskIdOf(input)
    const existing = this.tasks.get(taskId)
    if (existing) return existing

    const live = this.all().filter((t) => !isTerminal(t.status))
    if (live.length >= this.capacity) {
      if (input.priority <= 0) {
        const evictable = this.lowestPreemptable()
        if (evictable) this.drop(evictable.taskId, 'preempted')
        else return null
      } else {
        return null
      }
    }

    const task: TtsTask = { ...input, taskId, status: 'queued' }
    this.tasks.set(taskId, task)
    this.order.push(taskId)
    return task
  }

  get(taskId: string): TtsTask | undefined {
    return this.tasks.get(taskId)
  }

  all(): TtsTask[] {
    return this.order.map((id) => this.tasks.get(id)).filter((t): t is TtsTask => Boolean(t))
  }

  next(): TtsTask | null {
    const live = this.all().filter((t) => t.status === 'queued')
    if (live.length === 0) return null
    live.sort((a, b) => a.priority - b.priority || this.seqOf(a) - this.seqOf(b))
    return live[0]
  }

  mark(taskId: string, status: TtsTask['status'], reason?: DropReason): TtsTask | undefined {
    const task = this.tasks.get(taskId)
    if (!task) return undefined
    const next = transition(task, status, reason)
    this.tasks.set(taskId, next)
    return next
  }

  drop(taskId: string, reason: DropReason): TtsTask | undefined {
    return this.mark(taskId, 'dropped', reason)
  }

  cancel(taskId: string): TtsTask | undefined {
    return this.mark(taskId, 'cancelled')
  }

  cancelWhere(predicate: (task: TtsTask) => boolean): string[] {
    const cancelled: string[] = []
    for (const task of this.all()) {
      if (isTerminal(task.status)) continue
      if (!predicate(task)) continue
      this.mark(task.taskId, 'cancelled')
      cancelled.push(task.taskId)
    }
    return cancelled
  }

  clear(): string[] {
    const ids = this.all()
      .filter((t) => !isTerminal(t.status))
      .map((t) => t.taskId)
    for (const id of ids) this.mark(id, 'cancelled')
    return ids
  }

  private lowestPreemptable(): TtsTask | null {
    const candidates = this.all().filter((t) => t.status === 'queued' && t.priority >= 2)
    if (candidates.length === 0) return null
    candidates.sort((a, b) => b.priority - a.priority || this.seqOf(a) - this.seqOf(b))
    return candidates[0]
  }

  private seqOf(task: TtsTask): number {
    return this.order.indexOf(task.taskId)
  }
}
