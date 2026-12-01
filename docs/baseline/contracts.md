# 当前契约基线

- 基线提交：`c08821d`（2026-12-01）
- 来源：`docs/records/0.3-behavior-baseline.md` §6–§7
- 用途：契约保护与重定义的事实参照

---

## 一、Electron IPC

main 侧 66 个唯一通道（`ipcMain.handle/on` 56 + 主进程主动 `send`/`broadcast` 10，无重叠），preload 暴露 64 个方法（invoke 50 / send 4 / on 10）；未暴露 `session:snapshot` 与 `voice:asrShutdown`。以上数字由 `tests/unit/ipc-channels.test.ts` 的「documented channel counts」断言与实现比对，漂移即失败。

### 1.1 调用通道

| 域 | 通道 → 输入 → 输出 |
|---|---|
| window | `window:fillScreen(on:boolean) → {ok,on}`；`window:getFillScreen() → {on}` |
| engine | `engine:ping() → Result<{pong}>`；`engine:migrate(dbPath) → Result<{userVersion,tables}>`；`engine:isAvailable() → boolean` |
| dialog | `dialog:pickFiles() → Result<{paths[]}>` |
| profile | `profile:list() → Result<ProfileSummary[]>`；`profile:create({name,targetRole?}) → Result<Profile>`；`profile:update({id,name?,targetRole?}) → Result<Profile>`；`profile:delete(profileId) → Result<{deleted}>` |
| workspace | `workspace:list() → Result<Workspace[]>`；`workspace:save({id?,name,scenarioId?}) → Result<Workspace>`；`workspace:delete({workspaceId,force?}) → Result<{deleted}>`；`workspace:createFromTemplate({workspaceId?,name,template}) → Result<{workspace,document}>`；`scenario:list() → Result<Scenario[]>`；`scenario:save({id?,name,version,config}) → Result<Scenario>`；`scenario:get(scenarioId) → Result<Scenario>`；`scenario:usage(scenarioId) → Result<ScenarioUsageEntry[]>`（只读，含 active 与 archived，带 status） |
| doc | `doc:list(workspaceId) → Result<DocumentMeta[]>`；`doc:ingest({workspaceId,kind,paths[]}) → Result<{items: DocIngestItem[]}>`（逐文件结果，部分成功不再整体报错）；`doc:delete(documentId) → Result<{deleted}>`；`doc:preview(documentId) → Result<{chars[],chunkCount}>` |
| retrieval | `retrieval:search({workspaceId,query,kinds?,topK?}) → Result<{chunks[]}>` |
| scoring | `scoring:validateEvidence({answer,dimensions,baseChunks?,qaAnswer?}) → Result<ValidateResult>` |
| session | `session:start({workspaceId,scenarioId,scoringEnabled,preset,followupLevel,withVoice}) → Result<{sessionId,effectiveConfig}>`（创建即固化场景快照与生效配置；前置失败返回 `NO_API_KEY`/`NO_JD`/`NO_RESUME`/`PARSE_FAILED`/`NOT_FOUND`/`BAD_STATE` 之一）；`session:answer({sessionId,text,source}) → Result<{accepted}>`；`session:skip({sessionId})`；`session:pttDown({sessionId}) → Result<{accepted,state}>`；`session:end({sessionId,reason}) → Result<{reportId,reportStatus,reportError}>`（结束后立即生成报告）；`session.markInterrupted(sessionId) → Result<{updated}>`（启动归一用，终态会话不受影响）；`report:retry(sessionId) → Result<{status,error}>`；`report:generatePartial(sessionId) → Result<{status,error}>`（部分报告，只分析已答题目）；`session:snapshot(sessionId)`（未暴露） |
| settings | `settings:getLlm() → Result<PublicLlmConfig>`；`settings:setLlm(patch) → Result<PublicLlmConfig>`；`settings:clearKey() → Result<{cleared}>`；`settings:testKey({baseUrl?,apiKey?}) → Result<{models[]}>` |
| voice | `voice:asrStart(locale?)`；`voice:asrStop()`；`voice:asrWarmup()`；`voice:asrIsReady()`；`voice:asrShutdown()`（未暴露）；`voice:ttsWarmup()`；`voice:ttsStatus()`；`voice:ttsSpeak({turnId,text})`；`voice:ttsInterrupt()` |

### 1.2 事件/单向通道

| 通道 | 方向 | 载荷 |
|---|---|---|
| `session:event` | M→R | 15 种 `SessionEventPayload`（含 `session:closed`、`session:interrupted`、`persist:failed`） |
| `doc:progress` | M→R | `{path,status,progress}` |
| `window:fillScreenChanged` | M→R | `boolean` |
| `voice:asrPhase` | M→R | `{phase,message?}` |
| `voice:asrTranscript` | M→R | `{text,isFinal}` |
| `voice:asrError` | M→R | `{message}` |
| `voice:ttsPhase` | M→R | `{phase,message?}` |
| `voice:ttsAudio` | M→R | `{seq,turnId,pcmBase64,sampleRate}` |
| `voice:ttsSynthDone` | M→R | `{turnId,seq}` |
| `voice:ttsError` | M→R | `{message}` |
| `debug:rendererLog` | R→M | `string` |
| `voice:asrChunk` | R→M | `{pcmBase64,sampleRate?}` |
| `voice:ttsPlaybackDone` | R→M | `{turnId}` |
| `voice:ttsDebug` | R→M | `string` |

### 1.3 结果信封

```ts
{ ok: true, data: T }
| { ok: false, code: ErrorCode | string, message: string }
```

- 17 个 IPC 错误码：`NO_API_KEY`、`AUTH_FAILED`、`RATE_LIMITED`、`NETWORK`、`PARSE_FAILED`、`NO_PROFILE`、`NO_JD`、`NO_RESUME`、`BAD_STATE`、`ASR_UNAVAILABLE`、`MODEL_OUTPUT_INVALID`、`BAD_PARAMS`、`UNKNOWN_METHOD`、`NOT_FOUND`、`DB_LOCKED`、`INTERNAL`、`UNKNOWN`。
- 无运行时 schema 校验；`code` 允许任意 string。

---

## 二、Node ↔ Python stdio

### 2.1 报文

| 类型 | 结构 |
|---|---|
| 请求 | `{ id: string, method: string, params?: object }` |
| 成功 | `{ id, ok: true, data }` |
| 失败 | `{ id, ok: false, error: { code, message } }` |
| 进度 | `{ id, event: "progress", progress }` |

- 逐行 JSON；stdout 只允许协议 JSON；`print` 被重定向到 stderr。
- 默认超时 30 s，长任务 300 s。
- 引擎退出时 pending 全部 `INTERNAL`；最多重启 3 次、间隔 200 ms。
- 方法名契约由 `ENGINE_METHODS` ↔ `@method` 双向校验。

### 2.2 19 个方法

`ping`、`engine.manifest`、`db.migrate`、`profile.save`、`profile.list`、`profile.delete`、`doc.ingest`、`doc.list`、`doc.preview`、`doc.delete`、`retrieval.search`、`text.postprocess`、`text.invalidateLexicon`、`evidence.validate`。

详细 params/result 见 `docs/records/0.3-behavior-baseline.md` §6.2。

### 2.3 引擎错误码

`BAD_PARAMS`、`UNKNOWN_METHOD`、`PARSE_FAILED`、`NOT_FOUND`、`DB_LOCKED`、`INTERNAL`。

- `EngineError` 原样返回；`ValueError`/`TypeError` → `BAD_PARAMS`；其他 → `INTERNAL` + traceback 到 stderr。

---

## 三、语音子进程协议

### 3.1 ASR

| 方向 | 消息 |
|---|---|
| N→A | `{type:"init",locale}`、`{type:"audio",pcm,sampleRate}`、`{type:"flush"}`、`{type:"stop"}` |
| A→N | `{type:"status",phase,message?}`、`{type:"ready",locale,format,sampleRate}`、`{type:"transcript",text,isFinal}`、`{type:"error",message}` |

- 初始化超时 90 s；单块 PCM ≤512 KB；flush 最长 2.5 s。
- 历史重放由 `sliceReplayedText` 在客户端切掉。

### 3.2 TTS

| 方向 | 消息 |
|---|---|
| N→T | `{type:"init",engine,voice}`、`{type:"synthesize",seq,text,speed,final?,head?}`、`{type:"synth_end",seq}`、`{type:"interrupt"}`、`{type:"stop"}` |
| T→N | `{type:"status",message?}`、`{type:"ready",engine,sampleRate,voice}`、`{type:"audio",seq,pcm,sampleRate}`、`{type:"done",seq}`、`{type:"interrupted",seq}`、`{type:"error",message,fatal?}` |

- engine 顺序：`sovits → cosyvoice2 → say`；初始化超时 120 s。
- 整句模式默认开；看门狗 4–120 s。

---

## 四、SQLite

### 4.1 9 张表

| 表 | 关键约束 | 应用读写 |
|---|---|---|
| `profiles` | id PK | 读写 |
| `documents` | kind CHECK(jd/resume/qa)；status CHECK 6 值；profile FK CASCADE | 读写 |
| `chunks` | document/profile FK CASCADE；`term_freqs` JSON | 读写 |
| `qa_items` | FK CASCADE | 仅 DDL |
| `sessions` | preset/followup CHECK；profile FK CASCADE | 仅 DDL |
| `turns` | UNIQUE(session_id,idx)；session FK CASCADE | 仅 DDL |
| `turn_scores` | dimension CHECK 4 值；turn FK CASCADE | 仅 DDL |
| `reports` | session_id UNIQUE；session FK CASCADE | 仅 DDL |
| `settings_kv` | key PK | 仅 DDL |

### 4.2 连接与事务

- 每请求独立 `connect()`/`close()`；`timeout=5s`、`isolation_level=None`、WAL、`busy_timeout=5000`、`foreign_keys=ON`。
- 入库：`BEGIN` → documents → chunks → ready → `COMMIT`；异常 `ROLLBACK`。
- 迁移：`^(\d{3})_.+\.sql$`；只跑 `> user_version`；单事务；`locked` → `DB_LOCKED`。

### 4.3 持久化矩阵

| 数据 | 是否持久化 |
|---|---|
| 档案 | 是 |
| 文档/切片 | 是 |
| 题库 qa_items | 否 |
| 面试会话 sessions | 否 |
| 轮次 turns | 否 |
| 评分 turn_scores | 否 |
| 报告 reports | 否 |
| settings_kv | 否 |

---

## 五、核心数据模型

| 模型 | 字段 |
|---|---|
| `SessionSnapshot` | sessionId、profileId、state、phase、preset、followupLevel、withVoice、plannedTurns、turns、currentTurnId、scores、phaseUsed、consecutiveFollowups、error?、terminationReason? |
| `Turn` | id、sessionId、idx、phase、question、questionSources[]、qaItemId?、answer?、answerDisplay?、answerSource、followupDepth、skipped |
| `TurnScore` | turnId、dimensions[]、keyPoints?、qaHit、scoringFailed? |
| `DimensionScore` | dimension、score 0–5、comment、evidence[]、invalid? |
| `Evidence` | quote、source(candidate/qa/jd/resume)、sourceRef |
| `DocumentMeta` | id、kind、filename、mime、bytes、charCount、chunkCount、status、error、createdAt |
| `ProfileSummary` | id、name、targetRole、createdAt、updatedAt、hasJd、resumeCount、qaCount |
| `PlannedQuestion` | question、sources[]、qaItemId?、focus?、insufficientContext |

维度枚举：`accuracy`、`structure`、`jd_fit`、`conciseness`。
文档状态枚举：`pending`、`parsing`、`chunking`、`indexing`、`ready`、`failed`。

---

## 六、Prompt

| 函数 | 调用方 | 输出 | 关键约束 |
|---|---|---|---|
| `systemInterviewer` | 出题/追问 | 文本 | 15 分钟；一次一问；≤60 字；只依据 ctx；不评价 |
| `planQuestion` | 出题 | JSON `{question,sources,qaItemId,focus}` | question ≤60 字；sources 只能来自 ctx |
| `planFollowup` | 追问 | JSON `{question,focus}` | ≤50 字；引用原话 |
| `scoreTurn` | 评分 | JSON `{dimensions,keyPoints,oneLine}` | 4 维权重 .40/.20/.25/.15；每维 ≥1 证据；quote ≥8 字 |
| `reportSummary` | 无调用者 | JSON `{topWeaknesses,nextSuggestion}` | 3 条建议 |
| `extractMeta` | 无调用者 | JSON `{role,level,keywords}` | JD 前 2000 字 |

已知不一致：Prompt 要求 quote ≥8 字，证据校验端放宽到 4 字；追问 system prompt 的 level 写死 `standard`。

---

## 七、兼容性约束

1. 改 `src/shared/engine.ts` 的方法表必须同步 `backend/app` 的 `@method`，否则 `check:engine-contract` 失败。
2. 改 SQLite 已发布迁移只能新增 `NNN_*.sql`，不能改 `001_init.sql`。
3. IPC 通道由 preload 白名单暴露；不得绕过 preload。
4. 事件形状改变必须同步 `src/shared/ipc.ts` 与 `sessionView`。
5. Prompt JSON 结构与 `scorer.normalize`、`questions.parseJson` 的字段名耦合。
