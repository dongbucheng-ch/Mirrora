# 当前流程基线

- 基线提交：`c08821d`（2026-12-01）
- 来源：`docs/records/0.3-behavior-baseline.md` §2–§4、§8–§9
- 用途：后续 Design / Plan 的事实参照，不是目标流程

---

## 一、核心状态定义（SM-01 面试会话）

| 状态 | 含义 | 初始 | 终止 |
|---|---|---|---|
| `created` | 快照已创建，未开始 | 是 | 否 |
| `preparing` | 正在生成首题 | 否 | 否 |
| `asking` | 题目已发出/播报中 | 否 | 否 |
| `listening` | 麦克风已解锁 | 否 | 否 |
| `transcribing` | 等待 ASR 最终文本 | 否 | 否 |
| `scoring` | 追问判定命中或 SKIP 后 | 否 | 否 |
| `finished` | 正常结束 | 否 | 是 |
| `aborted` | 中止（无派发点） | 否 | 是 |
| `error` | 出错 | 否 | 否 |

## 二、状态转换关系

| 当前 | action | 守卫 | 下一状态 | effects |
|---|---|---|---|---|
| created | START | 仅 created | preparing | — |
| preparing | PREPARED | 仅 preparing | asking | askQuestion、speak |
| asking | TTS_DONE | turnId=current | listening | listen（withVoice） |
| asking | PTT_DOWN | — | listening | stopSpeak |
| listening | PTT_DOWN | — | listening | — |
| listening | PTT_UP | — | transcribing | transcribe |
| transcribing | ASR_FINAL | 文本空 | listening | notice、listen |
| transcribing | ASR_FINAL | 文本非空 | finished/asking/scoring | commitAnswer、可选 scoreAsync、finish/nextTurn/followupByRule |
| asking/listening | TYPE_ANSWER | 文本非空 | 同上 | 同上 |
| scoring/asking | FOLLOWUP | turn 存在 | asking | askQuestion、speak |
| 任意非终止 | NEXT_TURN | **无** | asking | askQuestion、speak |
| asking/listening | SKIP | turn 存在 | scoring | stopListen |
| 任意非终止 | FINISH | **无** | finished | stopListen、finish |
| 任意非终止 | ABORT | **无** | aborted | stopListen、abort（无派发点） |
| 任意非终止 | ERROR | **无** | error | stopListen |
| finished/aborted | ERROR | — | error | stopListen |
| finished/aborted | 其他 | — | 原状态 | notice(warn) |

```mermaid
stateDiagram-v2
    [*] --> created
    created --> preparing: START
    preparing --> asking: PREPARED
    preparing --> error: PREPARE_FAILED
    asking --> listening: TTS_DONE
    asking --> listening: PTT_DOWN 抢话
    listening --> transcribing: PTT_UP
    transcribing --> listening: ASR_FINAL 空
    transcribing --> asking: ASR_FINAL 非空 且 nextTurn
    transcribing --> scoring: ASR_FINAL 非空 且 followupByRule
    transcribing --> finished: ASR_FINAL 非空 且 配额满
    asking --> asking: TYPE_ANSWER 且 nextTurn
    asking --> scoring: TYPE_ANSWER 且 followupByRule
    scoring --> asking: FOLLOWUP
    scoring --> asking: NEXT_TURN 回退
    asking --> scoring: SKIP
    scoring --> scoring: 无自动出口
    asking --> error: ERROR
    created --> finished: FINISH
    asking --> finished: FINISH
    listening --> finished: FINISH
    transcribing --> finished: FINISH
    scoring --> finished: FINISH
    error --> finished: FINISH
    finished --> [*]
```

## 三、关键执行时序

### 3.1 单轮问答

```
session:start
  → startSession / START(created→preparing)
  → retrieval.search (BM25)
  → chatStream(planQuestion)
  → tts.presynth / speak
  → session:ready / PREPARED(preparing→asking)
  → question:start + tts:started
  → voice:ttsAudio → 渲染层播放 → voice:ttsPlaybackDone
  → TTS_DONE(asking→listening)
  → PTT down → 录音 → voice:asrChunk
  → PTT up / asrStop → transcript
  → session:answer → text.postprocess
  → PTT_UP(listening→transcribing) → ASR_FINAL
  → commitAnswer / 决策
      ├─ 配额满 → finished
      ├─ 未开追问 → asking + nextTurn
      └─ 追问命中 → scoring + followupByRule → FOLLOWUP → asking
```

### 3.2 资料入库

```
doc:ingest
  → 逐 path 串行 → doc.ingest(timeout 300s)
  → connect → profile_exists
  → parse_file → chunk_text
  → BEGIN → INSERT documents(indexing) → INSERT chunks → mark_ready
  → COMMIT → 返回 documentId/chunkCount/qaCount=0/charCount
  → doc:progress 事件 → 渲染层刷新列表
```

### 3.3 结束

```
session:end
  → FINISH → stopListen + finish
  → session:finished { reportId: "report-<sessionId>" }
  → endSession: 删除 runner + tts.interrupt()
  → 返回同一个模板 reportId
  → 无报告生成/保存/读取
```

## 四、失败与卡死路径

| 路径 | 实际行为 | 结果 |
|---|---|---|
| SKIP | 进入 `scoring`，唯一 effect `stopListen` 是空实现 | 永久停住，只能 FINISH |
| transcribing | 只接受 `ASR_FINAL` | ASR 不回调则停住 |
| preparing | `prepareFirstTurn`/`prepareNextTurn` 无超时/try-catch | 未捕获异常则永不派发 PREPARED/NEXT_TURN |
| asking + TTS 退出 | `speak` 已返回 `spoken:true`，`done` 不再到达，watchdog 未 arm | 无 TTS_DONE，停住 |
| error | 只接受 ERROR/FINISH | 无重试通道 |
| 出题失败 | `session:error` code PREPARE_FAILED/PLAN_FAILED | 需重开面试 |
| ASR 空文本 | 回到 listening + notice | 用户重说 |
| TTS 不可用 | 返回 `spoken:false`，600 ms 后强制 TTS_DONE | 无声继续 |
| 引擎崩溃 | pending 全部 INTERNAL；最多重启 3 次 | 当前请求失败 |
| 会话中断 | 无持久化/恢复 | 退出即丢 |

## 五、关键常量（流程相关）

| 常量 | 值 | 位置 |
|---|---|---|
| quick 配额 | 1/3/2/1/1 = 8 | `src/main/interview/planner.ts:4` |
| standard 配额 | 1/5/5/3/1 = 15 | `planner.ts:5` |
| 追问深度 | gentle 0 / standard 1 / pressure 3 | `planner.ts:16-18` |
| 回答过短阈值 | <40 字 | `planner.ts:118` |
| 低分追问阈值 | 0 < avg < 2.5（不可达） | `planner.ts:126` |
| 跳过追问阈值 | 3.5 / 5.0（不可达） | `planner.ts:17-18` |
| TTS 兜底推进 | 600 ms | `src/main/interview/runner.ts:190` |
| 评分重试 | 证据全作废时 1 次 | `src/main/interview/scorer.ts:87-102` |
| 检索 topK | 6 | `src/main/retrieval/index.ts:6` |
| 每题评分基准片段 | 前 6 个 | `runner.ts:327-330` |
| 检索 query 长度 | 上一答案前 80 字 | `turn-builder.ts:61` |
| 评分开关 | `MIRRORA_INTERVIEW_SCORE=1` | `src/main/interview/flags.ts:1` |
| 追问开关 | `MIRRORA_INTERVIEW_FOLLOWUP=1` | `flags.ts:3` |

## 六、状态机完整性说明

- SM-01 是唯一完整的正式状态机：纯 reducer、13 action、13 effect、31 个单测。
- SM-02 渲染层视图是派生状态机，`transcribing` 不可达。
- SM-03 文档状态枚举 6 个，数据库实际只写 `indexing`/`ready`/`failed`。
- 引擎与语音子进程没有正式状态枚举，靠布尔与事件表达。
