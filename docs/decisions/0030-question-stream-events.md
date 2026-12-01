# ADR-0030 · 题面流式事件与旧契约兼容

- 状态：**R11-05、Q11 已人工裁定（2026-12-01）**；事件顺序/载荷按裁定定稿；Q11：扩展 `SessionEventPayload` union，继续走 `session:event`
- 日期：2026-12-01
- 关联差异：D-62
- 关联 ADR：ADR-0028（TTS 流式）、ADR-0029（规划）、ADR-0012（渲染层架构）

## 背景

现有 `question:start` 携带完整题面并紧接着 `question:done`（`runner.ts:174-183`）；`sessionView.ts:65-80` 直接用完整 text 追加 interviewer 消息；`shared/ipc.ts:27-34` 只有 start/done。Q10-1/Q10-2 要求 LLM/TTS 并行、题面可在完成前上屏/播报。Q11-4 A 最初倾向把 `question:start.text` 改为首段；本轮要求**保留旧事件语义，新增流式事件**。

## 推荐设计（待裁定）

| 事件 | 语义 | 触发时机 | 消费者 |
|---|---|---|---|
| `question:start` | **完整题干，保持旧契约** | 完整题干生成完成后 | 旧 Renderer；新 Renderer 忽略（已用流式事件） |
| `question:streamStart` | 流式题干开始（turnId/idx/phase/generation） | 流式生成启动 | 新 Renderer |
| `question:delta` | 增量文本（turnId/generation/seq/text） | 每次收到新文本 | 新 Renderer |
| `question:done` | 最终完整题干（旧字段 `turnId`；新增可选 `generation`/`text`/`status`） | 文本生成完成/失败/取消 | 新 Renderer 校准；报告/持久化 |

**事件顺序（成功）**：`question:streamStart` → `question:delta`* → `question:start`（完整题干，旧消费者）→ `question:done`（最终状态/校准）。

> 选择 start 在 done 之前，是为了保持旧 Renderer 的既有顺序（现状就是 start 后 done，且 `sessionView` 不处理 done）。新 Renderer 以 done 为最终校准，不依赖 start；若人工希望 done 先于 start，也可调整，但会改变旧消费者观察到的顺序。
- 旧 Renderer：只监听 `question:start`，获得完整题干；不理解 streamStart/delta。
- 新 Renderer：监听 streamStart/delta 累加；收到 done 校准；收到 start 时按 turnId/generation 去重，不重复追加。
- TTS：使用主进程独立文本分块输入，不依赖 Renderer UI 事件；`question:*` 与 `tts:*` 解耦。
- **语义独立（R11-05）**：文本生成完成（`question:done`）与 TTS 合成完成（`voice:ttsSynthDone`）、TTS 播放完成（`voice:ttsPlaybackDone`）是独立事实；不新增展示确认/播放开始确认事件。

**失败/取消**：
- `question:done` 携带 `status: 'complete' | 'cancelled' | 'failed'`；`text` 为最终可用文本（可能为空/部分）。
- 失败/取消时不发 `question:start`（旧 Renderer 不会追加半截题）；发 `session:error`/`notice`。
- `generation` 单调递增；旧 generation 的 delta/done 丢弃。`turnId` 在当前契约中即题目的唯一标识；不新增重复语义的 `questionId`，除非未来契约迁移同时替换 `turnId`。

**序列与去重**：
- `turnId` 关联 Turn；`generation` 关联会话/题目世代；`seq` 为 delta 序号。
- 新 Renderer 按 `(turnId,generation,seq)` 去重/排序；`question:start` 与新流式事件按 `(turnId,generation)` 去重。

**兼容成本**：
- 当前本地 Electron 主/渲染同包升级；不存在长期并存旧 Renderer 的外部客户端。保留 `question:start` 旧语义可避免旧窗口/旧测试破坏；若确认无旧 Renderer 需求，可后续单独提案单版本契约，但本 ADR 不删除旧契约。
- 旧事件 `question:start` 仍保留完整 text；新事件纯增量，不重复追加。

## 消费者与测试影响

| 消费者 | 现状 | 目标 |
|---|---|---|
| `runner.ts` | 发 start 全文 + done | 发 streamStart/delta/done + start 全文（成功后） |
| `preload` | 转发 `session:event` | 通道不变，载荷扩展 |
| `sessionView` | start 追加全文 | 新流式累加 + start 去重；旧测试更新 |
| `InterviewPage` | 显示 messages | 无结构改动，依赖 sessionView |
| TTS | 独立文本/音频 | 不依赖 question:* UI 事件 |
| 测试 | `sessionView.test.ts:54-87` | 新增 streamStart/delta/失败/去重用例 |

## 备选方案

| 方案 | 优点 | 缺点 | 结论 |
|---|---|---|---|
| 保留旧 start，新增 streamStart/delta | 兼容旧消费者；语义清晰 | 双事件维护；需去重 | **推荐（待裁定）** |
| start 改首段 + delta | 事件少 | 改变旧字段语义，旧 Renderer 只显示首段 | 需确认无旧 Renderer；当前不推荐 |
| start 全文 + delta | 兼容 | 新消费者重复追加风险 | 不推荐 |

## 后果

- 正面：旧契约不破坏；新 Renderer 可流式；TTS 与 UI 解耦。
- 负面：新增 3 个事件与 generation/seq 字段；消费者需去重/排序；测试面扩大。
- 需要同步修改：`src/shared/ipc.ts`、`src/main/interview/runner.ts`、`src/renderer/src/lib/sessionView.ts`、`tests/unit/sessionView.test.ts`、`docs/baseline/contracts.md`。
- 未在 Plan 前实施。

## 关联

- 设计：`docs/records/2.1-target-workflow-design.md` §2.4、§2.5、§4.3、§4.11
- 差异：D-62
- Grilling：§0.9.19
- 安全网：CT-01/03
