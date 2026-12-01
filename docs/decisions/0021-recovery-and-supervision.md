# ADR-0021 · 中断、恢复、进程监督与清理

- 状态：方向已裁定（Q6/Q7-a/Q7-b、Q9-4/Q9-5、无续面、清理）；超时/epoch 技术细节待 G3/Plan
- 日期：2026-12-01
- 关联差异：D-13、D-14、D-15、D-16、D-17、D-19

> 方向已人工裁定；超时/epoch 技术细节仍为 Agent 提案，G3/Plan 前不得实施。
>
> Q7 已确认不支持断点续面、退出需二次确认、重新进入从头开始；本 ADR 的 paused/resume 设计已被该规则否定，待 Q5 裁定后修订。

## 背景

0.3 确认：

- 会话无持久化，退出即丢；无恢复（`runner.ts:78`）。
- `transcribing` 只接受 `ASR_FINAL`；`preparing` 无超时；TTS 退出后 `asking` 无 `TTS_DONE`；`error` 只能 FINISH。
- 退出只关闭 ASR 与引擎，TTS 未显式关闭（`src/main/index.ts:282-294`）。
- 引擎 `start()` 在 spawn 后固定 150ms resolve，无 readiness 握手（`engine/client.ts:148`）。

## 决策

1. **不支持续面**：删除 `paused`/resume；退出确认弹窗先暂停 TTS/录音；确认 → `closed`，取消 → 恢复原状态；意外中断 → `interrupted`；从历史重新进入只能查看或「重新开始」，重新开始创建新 Session（Q7-a A）。
2. **崩溃归一**：启动时把非终态 Session 归一为 `interrupted`（终态，不可恢复）；以最后一次 `session.save` 为准；不自动生成报告（O-03）。
3. **超时与重试**：出题 60s/重试 1；ASR flush 2.5s；评分 60s；报告 60s/重试 1；持久化重试 3 次（50/150/400ms）。异步结果带 epoch，过期结果丢弃。
4. **进程监督**：引擎 spawn 后 `ping` 握手（5s）再 ready；崩溃最多重启 3 次；写请求不静默重放。ASR/TTS 失败置 failed，下次使用时重启。
5. **退出清理**：`before-quit` 把活动 Session 保存为 `interrupted`，等待持久化队列 flush（最多 2s），依次 `tts.shutdown()`、`asr.shutdown()`、`engine.stop()`，清理定时器/监听。

## 理由

- Q7 已确认不支持断点续面；保留历史数据但重启从头开始。
- 子进程异常必须有明确状态与清理，不能靠“等它自己好”。
- 不重放写请求是 ADR-0011 的既有约束。

## 备选方案

| 方案 | 优点 | 缺点 | 未采用原因 |
|---|---|---|---|
| 不做恢复 | 简单 | 中断即丢，报告不完整 | 任务明确要求中断/恢复 |
| 自动恢复不询问 | 无感 | 用户可能已不想继续 | 从列表手动恢复更可控 |
| 引擎崩溃后自动重放写请求 | 用户无感 | 可能重复写 | ADR-0011 已禁止静默重放 |
| 保留 150ms 无握手 | 启动快 | 可能向未就绪进程写请求 | 加 ping 握手更可靠 |

## 后果

- 正面：中断可恢复；进程异常有明确状态；退出无残留。
- 负面：Main 生命周期与 DB 状态更复杂；恢复需要重播/补评分逻辑。
- 需要同步修改的文档/契约：`src/main/index.ts`、`engine/client.ts`、`voice/tts.ts`、`interview/machine.ts`、IPC。

## 关联

- 设计：`docs/records/2.1-target-workflow-design.md` §2.8–§2.9、§3.1、§3.4、§五
- 差异：D-13~D-19
- 安全网：CT-03（stdio）、CT-09（deepseek 重试）如涉及
- 既有 ADR：ADR-0004（ASR）、ADR-0005（TTS）、ADR-0006（录音）、ADR-0014（桌面壳）、ADR-0026（语音交互）
