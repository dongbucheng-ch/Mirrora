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
  stream: {
    turnId: string
    generation: number
    messageId: string
    text: string
    seqs: number[]
  } | null
}

export type SessionViewEffect =
  | { kind: 'ttsBegin'; turnId: string }
  | { kind: 'ttsClear'; turnId: string }
  | { kind: 'stopClock' }
  | { kind: 'interviewFinished'; sessionId: string }
  | { kind: 'interviewClosed'; sessionId: string }
  | { kind: 'interviewInterrupted'; sessionId: string }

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
    nextMessageId: 1,
    stream: null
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

    case 'question:streamStart': {
      const phase = event.phase as Phase
      const existing = view.stream
      if (existing && existing.turnId === String(event.turnId)) {
        return { next: view, effects: [] }
      }
      const messageId = 'm' + view.nextMessageId
      return {
        next: {
          ...view,
          phase,
          turnIdx: Number(event.idx ?? view.turnIdx),
          currentTurnId: String(event.turnId ?? ''),
          state: 'speaking',
          nextMessageId: view.nextMessageId + 1,
          messages: [
            ...view.messages,
            { id: messageId, role: 'interviewer', text: '', phase, turn: Number(event.idx) }
          ],
          stream: {
            turnId: String(event.turnId),
            generation: Number(event.generation ?? 0),
            messageId,
            text: '',
            seqs: []
          }
        },
        effects: []
      }
    }

    case 'question:delta': {
      const stream = view.stream
      if (!stream) return { next: view, effects: [] }
      if (stream.turnId !== String(event.turnId)) return { next: view, effects: [] }
      if (stream.generation !== Number(event.generation ?? 0)) return { next: view, effects: [] }
      const seq = Number(event.seq ?? 0)
      if (stream.seqs.includes(seq)) return { next: view, effects: [] }

      const text = stream.text + String(event.text ?? '')
      return {
        next: {
          ...view,
          messages: view.messages.map((m) => (m.id === stream.messageId ? { ...m, text } : m)),
          stream: { ...stream, text, seqs: [...stream.seqs, seq] }
        },
        effects: []
      }
    }

    case 'question:done': {
      const stream = view.stream
      if (!stream || stream.turnId !== String(event.turnId)) {
        return { next: view, effects: [] }
      }
      if (event.generation !== undefined && stream.generation !== Number(event.generation)) {
        return { next: view, effects: [] }
      }

      if (event.status === 'failed' || event.status === 'cancelled') {
        return {
          next: {
            ...view,
            messages: view.messages.filter((m) => m.id !== stream.messageId),
            stream: null,
            state: view.state === 'speaking' ? 'idle' : view.state
          },
          effects: []
        }
      }

      const finalText = String(event.text ?? stream.text)
      return {
        next: {
          ...view,
          messages: view.messages.map((m) =>
            m.id === stream.messageId ? { ...m, text: finalText } : m
          ),
          stream: { ...stream, text: finalText }
        },
        effects: []
      }
    }

    case 'question:start': {
      const phase = event.phase as Phase
      const stream = view.stream
      if (stream && stream.turnId === String(event.turnId)) {
        return {
          next: {
            ...view,
            phase,
            turnIdx: Number(event.idx ?? view.turnIdx),
            currentTurnId: String(event.turnId ?? ''),
            state: 'speaking',
            messages: view.messages.map((m) =>
              m.id === stream.messageId ? { ...m, text: String(event.text ?? '') } : m
            ),
            stream: { ...stream, text: String(event.text ?? '') }
          },
          effects: []
        }
      }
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
        next: { ...view, state: 'idle', notice: '面试已答完，正在生成复盘报告…' },
        effects: [
          { kind: 'stopClock' },
          { kind: 'interviewFinished', sessionId: String(event.sessionId ?? '') }
        ]
      }

    case 'session:closed':
      return {
        next: { ...view, state: 'idle', notice: '本轮面试已关闭' },
        effects: [
          { kind: 'stopClock' },
          { kind: 'interviewClosed', sessionId: String(event.sessionId ?? '') }
        ]
      }

    case 'session:interrupted':
      return {
        next: { ...view, state: 'idle', notice: '面试意外中断' },
        effects: [
          { kind: 'stopClock' },
          { kind: 'interviewInterrupted', sessionId: String(event.sessionId ?? '') }
        ]
      }

    case 'persist:failed':
      return {
        next: { ...view, errorMsg: String(event.message ?? '记录可能未保存') },
        effects: []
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
