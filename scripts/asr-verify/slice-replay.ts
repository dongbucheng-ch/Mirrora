/**
 * 切前缀逻辑的离线验证 —— 覆盖"吞字 / 拼接"两种切错的边界。
 *
 * 跑法：node --import ./scripts/tts-verify/register.mjs scripts/asr-verify/slice-replay.ts
 */
import { sliceReplayedText } from '../../src/main/voice/asr-slice.ts'

const results: Array<[string, boolean, string]> = []
function check(name: string, got: string, want: string): void {
  const ok = got === want
  results.push([name, ok, ''])
  console.log((ok ? 'PASS ' : 'FAIL ') + name + (ok ? '' : '  得到 ' + JSON.stringify(got) + ' 期望 ' + JSON.stringify(want)))
}

const H1 = '面试官你好我叫马志东做过两年全栈'

// 1. 第一轮：没有历史，全文就是本轮内容
check(
  '第一轮无历史 → 全文',
  sliceReplayedText(H1, '', 0),
  H1
)

// 2. 正常第二轮：历史原样重放 + 本轮新增
const R2 = '我在做视频计费的网关项目'
check(
  '正常重放 → 切出本轮新增',
  sliceReplayedText(H1 + R2, H1, H1.length),
  R2
)

// 3. bestText 峰值版：返回给界面的是峰值（更长），但前缀仍是历史
//    峰值 = 历史 + 峰值多出的内容，必须完整保留多出的部分（不吞字）
const peak = H1 + '做过AI网关和限流熔断'
check(
  'bestText 峰值版 → 保留峰值多出的内容',
  sliceReplayedText(peak, H1, H1.length),
  '做过AI网关和限流熔断'
)

// 4. 短答案：历史很长、本轮只回答一个字，不能把历史拼进来
check(
  '短答案 → 不拼接历史',
  sliceReplayedText(H1 + '嗯', H1, H1.length),
  '嗯'
)

// 5. 用户没说话：本轮文本 == 历史，切完为空
check(
  '没说话 → 切完为空',
  sliceReplayedText(H1, H1, H1.length),
  ''
)

// 6. ASR 没重放（新 session 没有历史）：raw 不含历史且比 prevRoundLen 短
//    → 不能按长度硬切，返回原文
const noReplay = '这是全新的一轮回答'
check(
  '没重放且更短 → 返回原文',
  sliceReplayedText(noReplay, H1, H1.length),
  noReplay
)

// 7. 文本不匹配（被改写）但更长 → 长度兜底
const rewritten = H1.slice(0, 5) + 'XXXXX' + R2
check(
  '文本不匹配且更长 → 长度兜底',
  sliceReplayedText(rewritten, H1, H1.length),
  rewritten.slice(H1.length)
)

const bad = results.filter(([, ok]) => !ok)
console.log('')
console.log('通过 ' + (results.length - bad.length) + '，失败 ' + bad.length)
process.exit(bad.length ? 1 : 0)
