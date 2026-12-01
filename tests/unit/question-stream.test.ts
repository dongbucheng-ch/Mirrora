import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { createSessionView, applySessionEvent } from '../../src/renderer/src/lib/sessionView'

const root = resolve(__dirname, '../..')

function view(): ReturnType<typeof createSessionView> {
  return createSessionView(8)
}

function run(
  v: ReturnType<typeof createSessionView>,
  event: Parameters<typeof applySessionEvent>[1]
): ReturnType<typeof applySessionEvent> {
  return applySessionEvent(v, event)
}

function textOf(v: ReturnType<typeof createSessionView>): string {
  return v.messages
    .filter((m) => m.role === 'interviewer')
    .map((m) => m.text)
    .join('|')
}

describe('legacy question:start path', () => {
  it('still renders the full question as one message', () => {
    const r = run(view(), {
      type: 'question:start',
      turnId: 't1',
      idx: 1,
      phase: 'intro',
      text: '请介绍一下你自己',
      speaking: true
    })
    expect(textOf(r.next)).toBe('请介绍一下你自己')
    expect(r.next.state).toBe('speaking')
  })
})

describe('streaming path', () => {
  it('accumulates deltas into a single message', () => {
    let v = view()
    v = run(v, {
      type: 'question:streamStart',
      turnId: 't1',
      idx: 1,
      phase: 'intro',
      generation: 1,
      speaking: true
    }).next
    for (const [seq, text] of [
      [1, '请先做'],
      [2, '一个自我介绍']
    ] as const) {
      v = run(v, {
        type: 'question:delta',
        turnId: 't1',
        idx: 1,
        generation: 1,
        seq,
        text
      }).next
    }
    expect(run(v, { type: 'question:done', turnId: 't1' }).next.messages).toHaveLength(1)
  })

  it('keeps only one message when the full question arrives after deltas', () => {
    let v = run(view(), {
      type: 'question:streamStart',
      turnId: 't1',
      idx: 1,
      phase: 'intro',
      generation: 1,
      speaking: true
    }).next
    v = run(v, {
      type: 'question:delta',
      turnId: 't1',
      idx: 1,
      generation: 1,
      seq: 1,
      text: '请先做'
    }).next
    v = run(v, {
      type: 'question:start',
      turnId: 't1',
      idx: 1,
      phase: 'intro',
      text: '请先做一个自我介绍',
      speaking: true
    }).next
    expect(v.messages).toHaveLength(1)
    expect(v.messages[0].text).toBe('请先做一个自我介绍')
  })

  it('ignores deltas from a stale generation', () => {
    let v = run(view(), {
      type: 'question:streamStart',
      turnId: 't1',
      idx: 1,
      phase: 'intro',
      generation: 5,
      speaking: true
    }).next
    v = run(v, {
      type: 'question:delta',
      turnId: 't1',
      idx: 1,
      generation: 4,
      seq: 1,
      text: '过期内容'
    }).next
    expect(textOf(v)).toBe('')
  })

  it('ignores a duplicated delta seq', () => {
    let v = run(view(), {
      type: 'question:streamStart',
      turnId: 't1',
      idx: 1,
      phase: 'intro',
      generation: 1,
      speaking: true
    }).next
    for (const _pass of [1, 2]) {
      void _pass
      v = run(v, {
        type: 'question:delta',
        turnId: 't1',
        idx: 1,
        generation: 1,
        seq: 1,
        text: '片段'
      }).next
    }
    expect(textOf(v)).toBe('片段')
  })

  it('does not show a half question when the stream fails', () => {
    let v = run(view(), {
      type: 'question:streamStart',
      turnId: 't1',
      idx: 1,
      phase: 'intro',
      generation: 1,
      speaking: true
    }).next
    v = run(v, {
      type: 'question:delta',
      turnId: 't1',
      idx: 1,
      generation: 1,
      seq: 1,
      text: '半截'
    }).next
    v = run(v, { type: 'question:done', turnId: 't1', generation: 1, status: 'failed' }).next
    expect(textOf(v)).toBe('')
    expect(v.state).not.toBe('speaking')
  })

  it('starts a fresh message for the next turn', () => {
    let v = run(view(), {
      type: 'question:streamStart',
      turnId: 't1',
      idx: 1,
      phase: 'intro',
      generation: 1,
      speaking: true
    }).next
    v = run(v, {
      type: 'question:delta',
      turnId: 't1',
      idx: 1,
      generation: 1,
      seq: 1,
      text: '第一题'
    }).next
    v = run(v, {
      type: 'question:streamStart',
      turnId: 't2',
      idx: 2,
      phase: 'intro',
      generation: 1,
      speaking: true
    }).next
    v = run(v, {
      type: 'question:delta',
      turnId: 't2',
      idx: 2,
      generation: 1,
      seq: 1,
      text: '第二题'
    }).next
    expect(v.messages).toHaveLength(2)
    expect(v.messages.map((m) => m.text)).toEqual(['第一题', '第二题'])
  })
})

describe('main process emits streaming events', () => {
  const runner = readFileSync(join(root, 'src/main/interview/runner.ts'), 'utf8')

  it('emits question:streamStart before the delta', () => {
    expect(runner).toMatch(/question:streamStart/)
    expect(runner.indexOf('question:streamStart')).toBeLessThan(runner.indexOf('question:delta'))
  })

  it('emits the full question after the deltas', () => {
    expect(runner).toMatch(/question:start/)
    expect(runner.indexOf('question:delta')).toBeLessThan(runner.indexOf("type: 'question:start'"))
  })

  it('marks question:done with a status', () => {
    expect(runner).toMatch(/status: 'complete'/)
  })
})

describe('event contract', () => {
  const ipc = readFileSync(join(root, 'src/shared/ipc.ts'), 'utf8')

  it('declares the streaming events', () => {
    expect(ipc).toMatch(/question:streamStart/)
    expect(ipc).toMatch(/question:delta/)
  })

  it('keeps question:start carrying a full text field', () => {
    expect(ipc).toMatch(/type: 'question:start'[\s\S]{0,200}text: string/)
  })

  it('makes the new question:done fields optional', () => {
    expect(ipc).toMatch(/type: 'question:done'[\s\S]{0,300}status\?/)
  })
})
