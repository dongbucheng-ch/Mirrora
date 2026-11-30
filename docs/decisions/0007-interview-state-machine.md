# ADR-0007 · 面试状态机与评分旁路

- 状态：已采纳
- 日期：2026-11-30
- 代码：`src/main/interview/machine.ts`、`planner.ts`、`runner.ts`、`scorer.ts`、`flags.ts`

## 决策

### D1 reducer 纯函数 + effects 声明

`reduce(snapshot, action) → { next, effects }`。三条硬约束：不 IO、不可变、非法迁移
记日志并推 notice 后忽略。

返回 effects 而不是自己执行，是为了单测直接断言 effects 数组，无需 mock TTS/ASR/LLM。
（原设计要求单测能在不联网、不开 UI 下覆盖每条路径。）

### D2 先规则决策、评分走旁路

原流程 `commitAnswer → scoring → 等评分 → afterScore`，实测每轮 7–11 s，评分占 80%，
而 7 次决策中评分一次未用（全是规则 1「深度到顶」与规则 5「回答太短」）。

现流程：规则立即决定追问/下一题（< 1 ms），评分由 `scoreAsync` 后台跑，只写
`snapshot.scores` 供报告用。代价：规则 2（答得好不追）与规则 6（低分换角度）不生效，
实测命中率 0/7，可接受。

`MIRRORA_INTERVIEW_SCORE` / `MIRRORA_INTERVIEW_FOLLOWUP` 两个开关默认关闭，
调语音链路时避免每轮 5–10 s 等待与 token 消耗。

### D3 提交答案必须先合并 turns 再决策

踩过的坑：`decideWithoutScore(snapshot, turn)` 传旧快照，`next` 用的是不含新答案的
`snapshot.turns`，导致 `turn.answer` 与 `answerDisplay` 丢失、证据校验无原文。
症状是「日志显示纠错成功，但界面还是错的」。

### D4 配额判定优先于追问

`afterScore` 判定顺序：记录分数 → 配额满则 FINISH → 追问 → NEXT_TURN。
最初追问在前，结果「最后一题答完自动 FINISH」永不触发，用户被卡在追问循环。
产品取舍：面试结束权高于追问权，最后一题可能不追问。

### D5 抢话（barge-in）

`asking` 状态下 `PTT_DOWN` 直接推进 `listening` 并 `stopSpeak`，不等 `TTS_DONE`——
声音已停，再等只是在等一个自己造成的、永不到来的 ack。

### D6 评分模型与 thinking 档位

出题/追问用 `modelChat`（快），评分/报告用 `modelScore`（准）。`scorer` 曾复用
`llmConfig`，等于用 flash 做评分。

thinking 必须 `high`：实测（3 题样本）high → 6636 / 6066 / 5042 / 3508 ms，
low → 13009 / 10075 / 7433 ms，慢近 2 倍且证据校验更易失败。参数不要动。

### D7 追问策略与配额

| 预设 | intro | resume_deep | jd_skill | behavior | closing | 合计 |
|---|---|---|---|---|---|---|
| quick | 1 | 3 | 2 | 1 | 1 | 8 |
| standard | 1 | 5 | 5 | 3 | 1 | 15 |

追问三档：gentle 不追问；standard 最多 1 层、均分 < 3.5 才追问；pressure 最多 3 层、
< 5.0 追问。压力档连续 2 题追问后第 3 题放过（防用户崩溃退出）。追问不计入配额。

### D8 答案上屏独立成 `commitAnswer` effect

它曾挂在 `scoreAsync` 里，评分默认关闭后候选人的话就再也没上过屏。语义上它属于
「答案已接收」，与评分无关。

## 后果

- 报告页尚未实现，`session:finished` 的 `reportId` 为占位。
- 废弃的阻塞式评分分支保留在 `runner.ts`，见 `docs/issues/0003`。
