export type TaskStatus =
  'queued' | 'synthesizing' | 'ready' | 'playing' | 'done' | 'dropped' | 'cancelled' | 'failed'

export type DropReason = 'preempted' | 'next_turn_invalid' | 'question_invalid'

export interface TaskIdentity {
  sessionId: string
  turnId: string
  questionNo: number
  segmentSeq: number
  generation: number
}

export const TERMINAL: ReadonlySet<TaskStatus> = new Set<TaskStatus>([
  'done',
  'dropped',
  'cancelled',
  'failed'
])

export interface TtsTask extends TaskIdentity {
  taskId: string
  priority: number
  text: string
  status: TaskStatus
  dropReason?: DropReason
}

const ALLOWED: Record<TaskStatus, TaskStatus[]> = {
  queued: ['synthesizing', 'dropped', 'cancelled'],
  synthesizing: ['ready', 'cancelled', 'failed'],
  ready: ['playing', 'dropped', 'cancelled'],
  playing: ['done', 'cancelled'],
  done: [],
  dropped: [],
  cancelled: [],
  failed: []
}

export function taskIdOf(id: TaskIdentity): string {
  return `${id.sessionId}:${id.turnId}:${id.questionNo}:${id.segmentSeq}:${id.generation}`
}

export function canTransition(from: TaskStatus, to: TaskStatus): boolean {
  return ALLOWED[from].includes(to)
}

export function isTerminal(status: TaskStatus): boolean {
  return TERMINAL.has(status)
}

export function transition(task: TtsTask, to: TaskStatus, reason?: DropReason): TtsTask {
  if (isTerminal(task.status)) return task
  if (!canTransition(task.status, to)) return task
  const next: TtsTask = { ...task, status: to }
  if (to === 'dropped' && reason) next.dropReason = reason
  return next
}
