# ADR-0028 · TTS 分块流式合成与自适应缓冲

- 状态：**Q10-1 分块流式、Q11-1 A 合成/播放解耦、R11-11/R11-12、Q11-6、Q9/Q18/Q19/Q27/Q28/Q36/Q37/Q42/Q43/Q48/Q52/Q60 已人工裁定（2026-12-01）**；Q11-6 保持 `auto` 顺序 GPT-SoVITS → CosyVoice2 → say；Q9 明确 Main 维护 P0–P3 队列；实测见 `docs/records/2.1-q11-6-tts-measurement.md`
- 日期：2026-12-01
- 关联差异：D-56
- 关联 ADR：ADR-0005（TTS 管线，整句默认被本 ADR 修订）、ADR-0026（禁止抢话/半双工）、ADR-0029（规划协作）

## 背景

ADR-0005 默认「整句合成后播放」（`MIRRORA_TTS_WHOLE` 默认开），LLM 流式出题时首句预合成。Q10-1 人工裁定改为**分块流式合成 + 自适应缓冲播放**，目标首声 1–3s、块间空档尽量 <1s（最大 3s），LLM 与 TTS 尽可能并行，按语义边界切分，音频严格有序、可取消、可超时、可异常关闭。

**验证状态**：Q11-6 已于 2026-12-01 在 M1 Pro CPU 实测（见 `docs/records/2.1-q11-6-tts-measurement.md`）；CosyVoice2 支持增量输出，但 CPU 首声 14–19s、块间 7–9s，不能把“分块合成”等同于“低延迟流式”。

## 现状证据

- `resources/tts-local/main.py` 的 `SovitsEngine.stream` / `CosyvoiceEngine.stream` / `SayEngine.stream` 已按块 `yield`；CosyVoice2 使用 `model.tts(stream=True)`；代码注释称约 0.6s/块，但本次 M1 CPU 实测块时长 1.44–4.44s。
- `src/main/voice/tts.ts` 的 `WHOLE_UTTERANCE = env !== '0'` 默认把音频块扣在 `heldChunks`，`done` 后一次交付；`presynth` 仅首句，`appendSynth` 其余；`activeTurnId` 期间 `presynth` 直接 return。
- `useVoicePlayer` 固定预缓冲 1.1s / 900ms，队列按 seq 顺序播放。
- `main.py` 代码注释记录：CosyVoice2 本机 CPU RTF 4.6–5.0、首包 12–15s；GPT-SoVITS RTF 1.0–1.5。Q11-6 实测确认：CosyVoice2 CPU 与 1–3s 首声目标冲突；GPT-SoVITS 热态更接近目标。

## 决策

1. **合成/播放解耦（Q11-1 A）**：单 TTS Engine 串行合成；播放层并行消费；当前题音频分块生产/播放；当前播放期间允许后台合成下一题；不使用双 Worker。
2. **优先级队列**：当前题合成高优先级；下一题预合成低优先级；下一题失效时取消任务/丢弃音频；不得因预合成影响当前题实时播报。
3. **目标模式**：分块流式合成 + 自适应缓冲播放；`WHOLE_UTTERANCE` 不再作为默认目标。
4. **语义边界切分**：LLM 文本按句/段/代码块等语义边界切分，文本段确定即送入 TTS，不等待全文。
5. **并行**：LLM 流式文本与 TTS 合成尽可能并行；首段文本到达即开始合成/播放准备。
6. **自适应缓冲**：渲染层根据实测块间空档动态调整预缓冲；目标块间空档 <1s，最大 3s；具体算法/上下限 Plan 定。
7. **严格顺序**：每段/每块带单调序号与 generation token；渲染层按序播放；取消/超时/错误/会话关闭时清空队列并丢弃旧 token；不丢失、不重复、不乱序。
8. **取消/超时**：当前题可取消；下一题预合成在 Gate 失效时取消；会话关闭/错误清理队列与预合成。
9. **引擎验证门（Q11-6 已裁定）**：保持 `auto` 顺序 GPT-SoVITS → CosyVoice2 → say；CosyVoice2 仅在 GPT-SoVITS 不可用或显式指定时使用，不把其 CPU 结果作为流式主引擎。
10. **与 Q9-5 B 一致**：禁止抢话；TTS 播报期间 PTT 锁定；`stopSpeak` 只用于关闭/错误。

## 优先级、抢占与任务身份（Q11-1/Q11-2/R11-11/R11-12/Q9 已裁定）

**Q9/Q18/Q19/Q27 落地约束**：Main 维护 P0–P3 队列并决定优先级；Main 是 TTS 任务状态唯一权威；sidecar 保持单 worker 执行、只报合成事实，不维护 Renderer 播放状态；播放完成仍由 `ttsPlaybackDone` 回传。`synthesize` 扩 `taskId/generation/priority/segmentSeq`（可选），保留 `seq` 兼容；新增 `cancel{taskId,generation}`；`audio/done/error` 回传同字段；`interrupt` 仅关闭/错误取消全部；选择性取消在任务/块边界停止，迟到结果按 generation 丢弃。**Q36/Q37/Q42/Q43/Q48：Main 维护 `queued→synthesizing→ready→playing→done` 与 `dropped/cancelled/failed`；终态不可复活；Sidecar 只报合成事实；`queued→dropped` 记原因（P0/下一题失效/题面失效）；关闭清理 queued/synthesizing/ready + 活动任务取消；旧 generation 同 taskId 也隔离；ttsPlaybackDone 校验任务/turnId/generation；测试覆盖 9 场景，Fake Sidecar 测真实协议边界，真实引擎仅冒烟；沿用现有测试目录，不新增 integration。**

**Q52/Q60 测试映射**：`tts-queue.test.ts` 覆盖 1/2/7/8；`tts-task-state.test.ts` 覆盖 4/5/6/9；`tts-fake-sidecar.test.ts` 覆盖 2/3/4 协议；`backend/tests/test_tts_protocol.py` 覆盖消息/取消/错误；`voice-player.test.ts` 优先扩展现有；同场景不同层不同断言，不重复无新增价值测试；每用例断言实际状态/队列/事件参数/丢弃原因；用例 2/4/6/7/8/9 额外断言按 Q60。

### 优先级

| 级别 | 任务 | 示例 | 可被抢占 | 可丢弃 |
|---|---|---|---|---|
| P0 | 当前题尚未合成、播放即将断流的段 | 当前题第 3 段，播放缓冲只剩 0.5s | 无 | 仅关闭/错误 |
| P1 | 当前题后续段（正常流式） | 当前题第 4–6 段 | P0 | 关闭/题面失效 |
| P2 | 下一题预合成 | 已确认下一 Intent 的题干段 | P0/P1 | 下一题失效/窗口变化/关闭 |
| P3 | 重试/修复/非紧急 | 失败段重合成、缓存修复 | P0/P1/P2 | 随时 |

- 同级 FIFO；跨级严格优先级；P2 不得插到当前题未合成段之前；当前题音频永不被下一题抢占。
- 追问属于当前题链，按 P0/P1；不得被下一题 P2 阻塞。

### 抢占规则

1. 抢占发生在任务边界或音频块边界；单 worker 正在推理的段不要求瞬时中断，最多等当前块（Q11-6 实测 CosyVoice2 块时长 1.44–4.44s，因此有界等待可能达数秒）。
2. P0 到达时，若 worker 正在合成 P2，发送 `cancel(taskId=P2)`；worker 在下一块边界停止；P0 排到队首。若引擎不支持细粒度取消，等当前 P2 段完成（有界）后切换，并记录等待指标。
3. P2 被抢占后不自动恢复；只有下一题仍有效且重新入队才继续，避免旧任务复活。
4. 取消必须带 `taskId`/`generation`；旧 generation 的 audio/done/error 全部丢弃，不得播放。
5. 不抢占当前题正在播放的音频；P0/P1 只影响合成顺序，不影响已入播放队列的当前题音频。
6. 会话关闭/错误：提升 generation，清空 P0–P3、播放队列、预合成缓存；调用 `interrupt`/`stop`；不等待未完成结果。
7. 预合成只允许“下一题”，且题干文本已最终确定；不得预生成后续多题。
8. P2 队列有上限（段数/字节，Plan 实测）；超出丢弃最旧 P2；P0 到达时优先丢弃 P2。
9. 当前题 TTS 失败：静默降级 + notice，不无限重试；P2 失败直接丢弃；P3 最多 1 次。

### 任务身份与生命周期

`taskId = hash(sessionId, turnId, questionNo, segmentSeq, generation)`；字段：`sessionId, turnId, questionNo, segmentSeq, generation, priority, text, status`。

| 状态 | 进入 | 退出 |
|---|---|---|
| created | 语义段确定 | 入队 |
| queued | 入队 | 开始合成/取消 |
| synthesizing | worker 取出 | 完成/取消/失败 |
| synthesized | 收到 done | 播放/丢弃 |
| playing | Renderer 开始播放 | 完成/取消 |
| done | 播放完成 | — |
| cancelled | 取消/抢占/失效 | — |
| failed | 引擎错误 | 降级/丢弃 |

- 同一 `taskId+generation` 只合成一次；重复入队幂等丢弃；`question:done` 后不再新增该题段。
- **R11-11**：保留单个 CosyVoice2 Worker；每个任务唯一 `taskId`；`taskId` 与现有 `seq` 建立明确映射；取消请求必须能定位对应任务；P2 尚未执行时 P0 到达直接从队列移除 P2；P2 正在执行时请求取消，Worker 在任务/音频块安全边界停止；不要求引擎级瞬时中断；已生成但过期音频用 generation token 丢弃；记录取消请求、任务停止、P0 开始处理的时间；不引入第二个 Worker；具体抢占延迟由 Plan 实测，不提前承诺固定上限。
- 下一题预合成只在 `question:done` 且窗口确认后允许；窗口变化立即取消。

### Sidecar 契约（提案，Plan 细化）

```json
{ "type": "synthesize", "taskId": "t1:q3:s2:g7", "seq": 12, "generation": 7,
  "text": "第二段题干", "priority": 1, "final": false, "head": true }
{ "type": "cancel", "taskId": "t9:q4:s1:g7", "generation": 7 }
{ "type": "audio", "taskId": "...", "seq": 12, "generation": 7, "pcm": "...", "sampleRate": 24000 }
{ "type": "done", "taskId": "...", "seq": 12, "generation": 7 }
{ "type": "error", "taskId": "...", "seq": 12, "generation": 7, "message": "..." }
```

- 需要把 `main.py` 的全局 `_cancel_seq` 改为按 task/seq 的取消集合；`interrupt` 保留为“取消全部”的会话级操作。
- `priority` 由 Main 决定；sidecar 只按队列/取消执行，不自行做语义抢占；`done` 必须在该 task 所有 audio 之后。

### 自适应缓冲与指标

- Renderer 维护每题 `bufferedSec`、块间空档、underrun；初始预缓冲保守值（如 1.2s），稳定后逐步降低，underrun 时提高；上下限/步长 Plan 实测。
- 目标：首声 1–3s；块间空档 <1s，最大 3s；不为低延迟牺牲连续播放；预缓冲按题重置；P2 音频不计入当前题缓冲。
- 开发期指标（不展示给用户、不记录回答文本）：首声延迟、块间空档 p50/p95/max、underrun、各优先级等待、抢占次数、丢弃 P2 数、RTF、取消延迟、失败率。

## 冲突清单

| 编号 | 冲突 | 影响 |
|---|---|---|
| C-TTS-1 | `WHOLE_UTTERANCE` 默认扣块 | 需改为流式默认/模式开关 |
| C-TTS-2 | `presynth` 在 `activeTurnId` 期间直接 return | 下一题后台预合成与当前播放冲突；需拆分 synthesis/playback 状态或串行化 |
| C-TTS-3 | `preparing`/`PREPARED` 等整题文本完成 | LLM/TTS 并行要求 `asking` 可在题面未完成时开始；需事件/状态调整 |
| C-TTS-4 | 现有音频块只有 seq/turnId，无 segment 序号 | 语义分段/有序/取消需 segment ID + generation token |
| C-TTS-5 | 固定预缓冲 1.1s/900ms | 自适应缓冲需动态算法与指标 |
| C-TTS-6 | CosyVoice2 CPU 首包 12–15s（代码注释） | 与 1–3s 目标冲突；Q11-6 实测确认首声 14–19s、块间 7–9s；已裁定保持 auto 顺序，不将 CosyVoice2 CPU 作为流式主引擎 |
| C-TTS-7 | `main.py` 全局 `_cancel_seq` 单 seq，无法同时保留 P0/P2 | 需按 task/seq 取消集合 |
| C-TTS-8 | `presynth` 在 `activeTurnId` 时直接 return | 下一题预合成被当前播放阻塞；需拆分 synthesis/playback 状态 |
| C-TTS-9 | `useVoicePlayer.push` 只接受 activeTurnId | P2 音频不能提前进入播放队列；需缓存/切题逻辑 |
| C-TTS-10 | `interrupt()` 清空全部 | 无法只取消 P2；需 selective cancel |
| C-TTS-11 | 固定预缓冲 1.1s/900ms | 需自适应算法与指标 |
| C-TTS-12 | 无 segment/taskId/generation | 需扩展 IPC/stdio 载荷 |

## 备选方案

| 方案 | 优点 | 缺点 | 未采用原因 |
|---|---|---|---|
| 保持整句（ADR-0005） | 稳定、连续 | 首声慢；不符合 Q10-1 | 人工裁定改流式 |
| 直接全流式（无缓冲） | 最低延迟 | 块间空档 1.8–2.4s，听感断续 | 需要自适应缓冲 |
| 仅 GPT-SoVITS 流式 | 本机 RTF 较低 | 音色/质量取舍 | 引擎选择待实测 |
| 仅 CosyVoice2 | 质量好 | CPU 首包 12–15s | Q11-6 实测 CPU 首声 14–19s、块间 7–9s、RTF 4.4–5.7，不满足流式目标 |

## 后果

- 正面：首声更快、LLM/TTS 并行、可取消；与分层规划配合可预合成下一题。
- 负面：TTS 主进程需拆分 synthesis/playback、增加 segment/token；渲染层自适应缓冲；引擎性能不达标时需回退。
- 需要同步修改：`src/main/voice/tts.ts`、`src/main/ipc/voice.ts`、`src/renderer/src/lib/useVoicePlayer.ts`、`resources/tts-local/main.py`（仅验证/必要时）。
- 未在 Plan 前实施。

## 关联

- 设计：`docs/records/2.1-target-workflow-design.md` §2.5、§2.9、§3.1a、§4.10、§5
- 差异：D-56
- Grilling：§0.9.16、§0.9.17
- 安全网：CT-03（stdio）、语音链路测试
