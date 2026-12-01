# ADR-0026 · 语音交互：半双工、禁止抢话与作答提交

- 状态：**已裁定（Q9-4 A/A/A/A、Q9-5 A/A/B）；Q10-1 TTS 播报模式待裁定**
- 日期：2026-12-01
- 关联差异：D-54、D-55
- 关联 ADR：ADR-0005（TTS）、ADR-0006（录音）、ADR-0007 D5（抢话，被本 ADR 取代）、ADR-0021（恢复/清理）

## 背景

现有实现允许在 TTS 播报时按 PTT 抢话：`asking → listening`，`stopSpeak` 打断播报（ADR-0007 D5）。Q9-5 人工裁定改为**禁止抢话**；Q9-4 同时裁定作答交互：不设最大时长、松手直接提交、不编辑/不重录、只存文本、ASR 空/失败回 listening + notice。

## 决策

1. **半双工锁**：TTS 播报期间（`asking`）PTT 锁定，不接受 `PTT_DOWN`；必须等 `TTS_DONE` 或 TTS 失败降级后才进入 `listening`。
2. **禁止抢话**：删除用户路径的 `stopSpeak`/`ttsInterrupt`；`stopSpeak` 只保留给会话关闭/错误/退出清理。
3. **作答提交（Q9-4 A/A/A/A）**：
   - 不设最大作答时长。
   - 松手直接提交，不允许编辑转写、不允许重录（ASR 空/失败除外）。
   - 只保存文本（`answer`/`answerDisplay`），不保存原始音频。
   - ASR 空/超时/错误 → 回到 `listening` + notice，不提交 turn。
4. **TTS 设置与失败（Q9-5 A/A）**：
   - 不暴露语音/语速/音量设置；使用默认音色/参数。
   - TTS 失败/不可用 → 静默降级 + notice；流程继续，不阻塞会话。
5. **UI 锁定**：渲染层 `locked` 包含 `thinking` 与 `speaking`；播报中 PTT 不可用，提示等待。
6. **状态机**：`asking` 只通过 `TTS_DONE`（或失败降级）进入 `listening`；不再有 `asking --PTT_DOWN--> listening`。

## 理由

- 人工裁定优先于旧 ADR-0007 D5；禁止抢话可避免 TTS/ASR 互相打断与回声问题。
- 只存文本降低隐私/存储风险；不做重录/编辑简化状态机与 UI。
- 静默降级保证 TTS 故障时面试仍可继续。

## 备选方案

| 方案 | 优点 | 缺点 | 未采用原因 |
|---|---|---|---|
| 保留抢话（ADR-0007 D5） | 用户可打断 | 与 Q9-5 B 冲突；TTS/ASR 竞态 | 人工裁定禁止 |
| 允许重录/编辑转写 | 用户可修正 | 状态机/UI/数据复杂 | Q9-4 A 不采用 |
| 保存原始音频 | 可回放 | 隐私/存储/清理成本 | Q9-4 A 只存文本 |
| 暴露 TTS 语音/语速/音量 | 个性化 | 设置/引擎/测试面扩大 | Q9-5 A 不暴露 |

## 后果

- 正面：语音链路更确定；无抢话竞态；隐私/存储更轻；TTS 故障可降级。
- 负面：用户在播报中不能打断，长题需等待；`Composer` 锁定逻辑需改；ADR-0007 D5 被取代。
- 需要同步修改的文档/契约：`src/renderer/src/pages/InterviewPage.vue`、`src/renderer/src/components/Composer.vue`、`src/main/interview/machine.ts`、`src/main/voice/tts.ts`、`docs/baseline/flow-current.md`。

## 关联

- 设计：`docs/records/2.1-target-workflow-design.md` §2.5、§2.9、§3.1a
- 差异：D-54、D-55
- Grilling：§0.9.14
