/**
 * 抢话链路的纯状态机验证 —— 不开 UI、不联网、不起子进程。
 *
 * 断言：
 *   1. PREPARED → asking，effects 同时含 askQuestion 和 speak
 *   2. asking 时 PTT_DOWN（抢话）→ listening，effects 是 stopSpeak、无 speak
 *   3. asking 时 TTS_DONE → listening + listen（正常播完路径）
 *   4. listening 时 PTT_DOWN → 状态不变、无 stopSpeak（防双击不算抢话）
 *   5. 抢话后再来 TTS_DONE → 按非法迁移忽略，状态不被搞乱
 *
 * 跑法：node --import ./scripts/tts-verify/register.mjs scripts/tts-verify/machine-barge.ts
 *      （Node ≥ 22.6 原生跑 TS；register.mjs 给无扩展名导入补 .ts）
 */
import { createSnapshot, reduce } from '../../src/main/interview/machine.ts'
import type { Turn } from '../../src/main/interview/types.ts'

const results: Array<[string, boolean, string]> = []
function check(name: string, cond: boolean, detail = ''): void {
  results.push([name, cond, detail])
  console.log((cond ? 'PASS ' : 'FAIL ') + name + (detail ? '  ' + detail : ''))
}

const turn = {
  id: 't1',
  sessionId: 's1',
  idx: 1,
  phase: 'intro' as const,
  question: '请做一个自我介绍。',
  questionSources: [],
  answerSource: 'voice' as const,
  followupDepth: 0,
  skipped: false
} satisfies Turn

const snap = createSnapshot({
  sessionId: 's1',
  profileId: 'p1',
  preset: 'standard',
  followupLevel: 'standard',
  withVoice: true
})

// 1. 进入 asking
let r = reduce(snap, { type: 'START' })
r = reduce(r.next, { type: 'PREPARED', firstTurn: turn })
const asking = r.next
const kinds = (res: { effects: Array<{ kind: string }> }) => res.effects.map((e) => e.kind)
check('PREPARED → asking', asking.state === 'asking')
check(
  'PREPARED 同时产出 askQuestion 与 speak',
  kinds(r).includes('askQuestion') && kinds(r).includes('speak'),
  JSON.stringify(kinds(r))
)
check(
  'PREPARED 的 speak 绑定当前题',
  (r.effects.find((e) => e.kind === 'speak') as { turnId?: string } | undefined)?.turnId === 't1'
)

// 2. 抢话：asking 时按下
r = reduce(asking, { type: 'PTT_DOWN', turnId: 't1' })
check('抢话 PTT_DOWN → listening', r.next.state === 'listening')
check(
  '抢话 effects 只有 stopSpeak',
  r.effects.length === 1 && r.effects[0].kind === 'stopSpeak',
  JSON.stringify(kinds(r))
)

// 3. 正常路径：asking 时 TTS_DONE
const snap2 = createSnapshot({
  sessionId: 's2',
  profileId: 'p1',
  preset: 'standard',
  followupLevel: 'standard',
  withVoice: true
})
let r2 = reduce(snap2, { type: 'START' })
r2 = reduce(r2.next, { type: 'PREPARED', firstTurn: { ...turn, id: 't2', sessionId: 's2' } })
r2 = reduce(r2.next, { type: 'TTS_DONE', turnId: 't2' })
check('TTS_DONE → listening', r2.next.state === 'listening')
check('TTS_DONE 产出 listen', kinds(r2).includes('listen'), JSON.stringify(kinds(r2)))

// 4. listening 时再按：只是防双击，不算抢话
r = reduce(r.next, { type: 'PTT_DOWN', turnId: 't1' })
check('listening 再按 → 状态不变', r.next.state === 'listening')
check('listening 再按 → 无 stopSpeak', !r.effects.some((e) => e.kind === 'stopSpeak'))

// 5. 抢话之后的迟到 ack：应被忽略而不是炸状态
r = reduce(r.next, { type: 'TTS_DONE', turnId: 't1' })
check('抢话后迟到 TTS_DONE → 忽略且状态不变', r.next.state === 'listening')
check('迟到 TTS_DONE 无 listen 效果', !r.effects.some((e) => e.kind === 'listen'))

const bad = results.filter(([, ok]) => !ok)
console.log('')
console.log('通过 ' + (results.length - bad.length) + '，失败 ' + bad.length)
process.exit(bad.length ? 1 : 0)
