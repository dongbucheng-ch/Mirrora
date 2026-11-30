import type { InterviewerState, Message, Phase } from '../types'
import type { SessionEventPayload } from '../../../shared/ipc'

export interface SessionView {
  state: InterviewerState
  phase: Phase
  turnIdx: number
  total: number
  messages: Message[]
  currentTurnId: string | null
  listening: boolean
  notice: string | null
  errorMsg: string | null
  nextMessageId: number
}

export type SessionViewEffect =
  | { kind: 'ttsBegin'; turnId: string }
  | { kind: 'ttsClear'; turnId: string }
  | { kind: 'stopClock' }

export function createSessionView(total: number): SessionView {
  return {
    state: 'thinking',
    phase: 'intro',
    turnIdx: 1,
    total,
    messages: [],
    currentTurnId: null,
    listening: false,
    notice: null,
    errorMsg: null,
    nextMessageId: 1
  }
}

function append(
  view: SessionView,
  role: Message['role'],
  text: string,
  extra: Partial<Message> = {}
): SessionView {
  const message: Message = { id: 'm' + view.nextMessageId, role, text, ...extra }
  return {
    ...view,
    messages: [...view.messages, message],
    nextMessageId: view.nextMessageId + 1
  }
}

export function applySessionEvent(
  view: SessionView,
  event: SessionEventPayload
): { next: SessionView; effects: SessionViewEffect[] } {
  switch (event.type) {
    case 'session:ready':
      return {
        next: { ...view, total: Number(event.plannedTurns ?? view.total), state: 'thinking' },
        effects: []
      }

    case 'phase:changed':
      return { next: { ...view, phase: event.phase as Phase }, effects: [] }

    case 'question:start': {
      const phase = event.phase as Phase
      const next = append(
        {
          ...view,
          phase,
          turnIdx: Number(event.idx ?? view.turnIdx),
          currentTurnId: String(event.turnId ?? ''),
          state: 'speaking'
        },
        'interviewer',
        String(event.text ?? ''),
        { phase, turn: Number(event.idx ?? view.turnIdx) }
      )
      return { next, effects: [] }
    }

    case 'tts:started':
      return { next: view, effects: [{ kind: 'ttsBegin', turnId: String(event.turnId ?? '') }] }

    case 'tts:finished':
      return {
        next: { ...view, state: 'listening' },
        effects: [{ kind: 'ttsClear', turnId: String(event.turnId ?? '') }]
      }

    case 'listening:on':
      return { next: { ...view, listening: true }, effects: [] }

    case 'listening:off':
      return { next: { ...view, listening: false }, effects: [] }

    case 'answer:committed':
      return { next: append(view, 'candidate', String(event.text ?? '')), effects: [] }

    case 'followup:planned':
      return { next: { ...view, notice: `第 ${Number(event.depth ?? 1)} 次追问` }, effects: [] }

    case 'session:finished':
      return {
        next: { ...view, state: 'idle', notice: '面试结束' },
        effects: [{ kind: 'stopClock' }]
      }

    case 'session:error':
      return {
        next: { ...view, errorMsg: String(event.message ?? '出错了'), state: 'idle' },
        effects: []
      }

    case 'notice':
      return { next: { ...view, notice: String(event.message ?? '') }, effects: [] }

    default:
      return { next: view, effects: [] }
  }
}
