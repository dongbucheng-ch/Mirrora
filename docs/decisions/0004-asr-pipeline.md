# ADR-0004 · ASR 管线：协议、历史重放与分片策略

- 状态：已采纳
- 日期：2026-11-30
- 代码：`src/main/voice/asr.ts`、`src/main/voice/asr-slice.ts`、`src/renderer/src/lib/useRecorder.ts`
- 承接：原 `asr.ts` / `asr-slice.ts` / `useRecorder.ts` 顶部与行内说明

## 背景

`resources/asr-local` 是 Mach-O arm64 可执行文件，封装 macOS Apple Speech。
实测行为与 Apple 文档描述不一致，多次踩坑后形成以下约束。

## 决策

### D1 子进程协议（单向、逐行 JSON）

| 方向 | 消息 | 说明 |
|---|---|---|
| 客户端 → 子进程 | `{"type":"init","locale":"zh_CN"}` | 必须首行 |
| 子进程 → 客户端 | `status`（`starting` / `asset-download`） | 之后才是 `ready` |
| 子进程 → 客户端 | `{"type":"ready","format":"int16@16000"}` | 之后才允许送音频 |
| 客户端 → 子进程 | `{"type":"audio","pcm":"<base64 Int16LE>","sampleRate":16000}` | 单行 < 2 MB |
| 客户端 → 子进程 | `{"type":"flush"}` / `{"type":"stop"}` | 切题 / 退出 |

**`ready` 前送音频会让子进程直接退出**：`init` 之后要跑 AssetInventory 检查与
`prepareToAnalyze`，首次可能下载语言模型（数秒到数十秒）。因此 `start()` 在
`ready` 到达前不 resolve，超时 90 s（首次下载留余量）。

### D2 不能只等 `isFinal=true`

实测 `SpeechTranscriber.progressiveTranscription` 预设**只产生 `isFinal=false`**，
flush / stop 之后仍是 false。用 macOS `say` 生成 5.4 s 中文语音验证：全程 partial，
flush 无输出。因此：

- 记录「最新文本，无论是否 final」（`currentPartial`）；
- 累积已定稿片段（`committedFinals`）；
- 取 partial 历史峰值（`bestText`）——partial 会「先长后短」，最终修正可能丢掉
  整句，对本项目（交给 LLM 评分）字多但个别错字优于字短但全对。

### D3 历史重放必须在客户端切掉

Apple 的 `SpeechAnalyzer` flush 后新建 session **内部时间轴不清零**，新 session 会把
历史全文原样重放。实测两段音频各 33 / 22 字，第二轮返回 55 字（前 33 字为第一轮）。

验证过无效的方案：

| 方案 | 结果 |
|---|---|
| flush 后等 0.3–2.0 s | 仍泄漏（R2 恒 55 字） |
| flush 前灌静音冲刷 | 1 s 以下无效，2 s 偶尔有效 |
| 每轮重启子进程 | 有效，但 init 约 8 s，不可接受 |

采用方案：客户端记 `prevHistoryText`，下一轮按**文本前缀匹配**切掉；长度兜底
（`prevRoundLen`）仅在匹配失败时使用。切完为空必须返回空串而非原文。

切错两种表现：切多 → 答案开头被吞；切少 → 上一轮原文拼接在开头。

### D4 结束会话要「等稳定」而不是「等固定时长」

`flush` 内部三步：`continuation.finish()` → `finalizeAndFinishThroughEndOfInput()`
（重放缓冲，长音频可达数百毫秒）→ `startSession()`。固定等待 400 ms 不够，会导致
reset 后到达的 final 被算进下一次回答。

当前策略：内容连续 400 ms 无变化 **且** 已等满 800 ms 才收工，总上限 2.5 s。

### D5 分片与同段多版本去重

- 单次 `write` 的 PCM 上限 512 KB（base64 后约 683 KB，低于 2 MB 行限制）。
- 同一次说话会产生多版本 final（`"…两年全山"` / `"…两年全战"` / 截断版），
  精确包含判断失效。判据：最长公共子序列占较长文本比例 > 0.6 视为同段重述，
  保留更长者；等长时保留后到的（finalize 后版本更准）。
- 相似度用 LCS 而非 Levenshtein：ASR 错误以替换/截断为主，LCS 对「前缀相同、后缀截断」
  判得更准，Levenshtein 会因长度差产生大距离。

## 后果

- 采集侧必须配合：`useRecorder` 补 300 ms 静音（实测断句临界值）、松手后先等
  120 ms 排空管线再摘回调。
- 每轮额外成本约 400 ms 等待，换取不串音。
- 相关缺陷：ADR 未覆盖的 `asr.start()` 回调覆盖问题见 `docs/issues/0001`。
