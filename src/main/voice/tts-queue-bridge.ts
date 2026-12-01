import { TtsQueue } from './tts-queue'
import type { TtsTask } from './tts-task'

export type Priority = 0 | 1 | 2 | 3

export interface EnqueueRequest {
  sessionId: string
  turnId: string
  questionNo: number
  segmentSeq: number
  generation: number
  text: string
  priority: Priority
}

export interface QueueStats {
  live: number
  playing: number
  dropped: number
  cancelled: number
}

const CAPACITY = 24

export class TtsQueueBridge {
  private queue = new TtsQueue({ capacity: CAPACITY })

  enqueue(request: EnqueueRequest): TtsTask | null {
    return this.queue.enqueue(request)
  }

  next(): TtsTask | null {
    return this.queue.next()
  }

  markSynthesizing(taskId: string): TtsTask | undefined {
    return this.queue.mark(taskId, 'synthesizing')
  }

  markReady(taskId: string): TtsTask | undefined {
    return this.queue.mark(taskId, 'ready')
  }

  markPlaying(taskId: string): TtsTask | undefined {
    return this.queue.mark(taskId, 'playing')
  }

  completePlayback(turnId: string, taskId: string): TtsTask | undefined {
    const task = this.queue.get(taskId)
    if (!task) return undefined
    if (task.turnId !== turnId) return undefined
    if (task.status !== 'playing') return undefined
    return this.queue.mark(taskId, 'done')
  }

  dropNextTurn(reason: 'next_turn_invalid' | 'question_invalid' = 'next_turn_invalid'): string[] {
    const dropped: string[] = []
    for (const task of this.queue.all()) {
      if (task.priority >= 2 && task.status !== 'done' && task.status !== 'dropped') {
        this.queue.drop(task.taskId, reason)
        dropped.push(task.taskId)
      }
    }
    return dropped
  }

  cancelTurn(turnId: string): string[] {
    return this.queue.cancelWhere((t) => t.turnId === turnId)
  }

  close(): string[] {
    return this.queue.clear()
  }

  stats(): QueueStats {
    const all = this.queue.all()
    return {
      live: all.filter((t) => t.status === 'queued' || t.status === 'synthesizing').length,
      playing: all.filter((t) => t.status === 'playing').length,
      dropped: all.filter((t) => t.status === 'dropped').length,
      cancelled: all.filter((t) => t.status === 'cancelled').length
    }
  }
}
