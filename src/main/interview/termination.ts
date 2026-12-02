import type { SessionState } from './types'

export const TERMINAL_STATES: SessionState[] = ['finished', 'closed', 'interrupted', 'failed']

export const ABANDONED_STATES: SessionState[] = ['error']

export function isTerminalState(state: string): boolean {
  return (TERMINAL_STATES as string[]).includes(state)
}

export function isAbandonedState(state: string): boolean {
  return (ABANDONED_STATES as string[]).includes(state)
}

export function isSettledState(state: string): boolean {
  return isTerminalState(state) || isAbandonedState(state)
}

export function normalizeOnStartup(state: string): SessionState | null {
  if (isSettledState(state)) return null
  return 'interrupted'
}

export type TerminationLabel = '已完成' | '已关闭' | '意外中断' | '失败'

export function terminationLabel(state: string): string {
  switch (state) {
    case 'finished':
      return '已完成'
    case 'closed':
      return '已关闭'
    case 'interrupted':
      return '意外中断'
    case 'failed':
      return '失败'
    default:
      return state
  }
}

export interface PersistFailureNotice {
  level: 'error'
  message: string
}

export function persistFailureNotice(sessionId: string): PersistFailureNotice {
  return {
    level: 'error',
    message: `本场面试（${sessionId.slice(0, 8)}）的记录可能没有保存成功，重启后可能看不到这场记录`
  }
}
