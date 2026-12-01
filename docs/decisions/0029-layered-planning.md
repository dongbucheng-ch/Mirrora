# ADR-0029 · 分层规划与滚动窗口

- 状态：**R11-01/02/03/06/07/09、Q10 已人工裁定（2026-12-01）**；Gate 时序/Intent 状态机/窗口算法按裁定定稿；**Q10：优先 JSON Object 模式，不假定 JSON Schema，所有输出过 Gate**；具体 Schema/迁移待 Plan
- 日期：2026-12-01
- 关联差异：D-57、D-58、D-59
- 关联 ADR：ADR-0007（状态机/阶段配额）、ADR-0024（配置解析）、ADR-0023（评分）、ADR-0028（TTS 流式）

## 背景

当前逐题生成（`buildTurn` 每题检索+LLM），无大纲。Q10-2 人工裁定采用**分层规划 + 滚动窗口**：

1. 整场生成 Interview Blueprint，只定义考察意图，不生成固定题干。
2. 每次向前规划 2–3 个 QuestionIntent。
3. Intent 含考察维度、目标、优先级、难度、约束。
4. 每题回答后重新评估窗口。
5. 支持难度纠偏、机会题插入、已覆盖意图跳过、窗口补充。
6. 追问保持动态，不受预设大纲限制。
7. 机会题/窗口调整遵守剩余题数、时间预算、场景考察目标。

## 决策

1. **Blueprint**：Session 开始时生成，只含 `QuestionIntent`（phase/dimension/objective/priority/difficulty/constraints/status），不含固定题干。
2. **滚动窗口**：维护 2–3 个 `QuestionIntent`；每次回答后重新评估，必要时补充/跳过/调整/插入机会题。
3. **题干生成**：当前题由选中 Intent 生成具体题干；题干是 Blueprint 的实例化，不是固定大纲文本。
4. **追问**：保持动态；不受 Blueprint 约束；Q9-3 A 代码规则决定。
5. **约束**：窗口调整必须检查剩余题数（`plannedTurns`/effective config）、剩余时间（`duration_minutes`）和场景 objectives。
6. **持久化**：Session 保存 Blueprint、Intent 状态、当前窗口、题干草稿；`turns.intent_id` 关联。
7. **与 TTS 协作**：当前题文本确定后立即合成；下一题 Intent 确定并生成文本后可预合成；后续题只保留 Intent，不提前生成音频；Gate 失效取消预合成；未确认下一题不得播放。
8. **失败回退**：Blueprint/窗口规划失败时，回退到逐题生成，记录 notice，不阻塞面试。

## 数据模型草案

| 对象 | 关键字段 |
|---|---|
| `sessions.blueprint` | JSON：phase/intents/objectives/version/created_at |
| `question_intents` | id、session_id、phase、dimension、objective、priority、difficulty、constraints、status（pending/window/asked/completed/covered_by_answer/skipped/invalidated）、order、source、status_reason、covered_by_turn_id、covered_evidence |
| `turns.intent_id` | 关联 intent |
| `sessions.current_window` | JSON：intent ids/positions |
| `question_drafts`（或 session JSON） | intent_id、turn_id、text、status（intent/draft/final）、tts_status（none/presynth/playing/done/cancelled） |

## 数据职责与生命周期（Q11-2 A）

| 对象 | 职责 | 生命周期 |
|---|---|---|
| `sessions.blueprint` | 整场意图集合（JSON，版本化）；只含 Intent，不含固定题干 | 开场生成一次；不可变；机会题追加到 Intents |
| `sessions.current_window` | 当前滚动窗口（2–3 Intent id/顺序） | 开场初始化；每题回答后复核/调整 |
| `question_intents` 表 | 单个 Intent：phase/dimension/objective/priority/difficulty/constraints/status/order/source | pending → window → asked → completed / skipped / invalidated；pending/window 可被其他回答覆盖为 covered_by_answer；asked 不得转 covered_by_answer |
| `turns.intent_id` | 该 Turn 对应 Intent；**一个 Intent 可对应多轮追问 Turn** | 每题生成时写入；追问沿用同一 intent_id |
| `question_drafts`/session 草稿 | 题干文本状态、TTS 状态（none/presynth/playing/done/cancelled） | Intent 确定题干后创建；Gate 失效取消 |

### Cadence 与 Gate（Q11-3 A/R11-01～R11-03 已裁定）

| 时机 | 调用 | 次数 | 可跳过条件 | 失败回退 |
|---|---|---|---|---|
| 会话开始 | Blueprint LLM | 1 次/会话 | 不可 | 确定性 Blueprint（5 阶段 + `question_count` 分配）或旧逐题生成 |
| Blueprint 后 | 初始窗口选择 | 0 次（确定性） | — | 按 phase/priority/objective 选 2–3 |
| 每次回答提交后 | Window 复核 LLM | **1 次/有效回答（含追问）** | 仅“无下一题/时间耗尽/全部 Intent 终态”时无窗口可规划；**不得因窗口合理而跳过，不允许 debounce 合并已确定的调用** | 保留窗口、移除终态、按 priority 回填 |
| 每个主问题 | 题干生成 LLM | 1 次/主问题 | 不可 | 重试 1 次；仍失败用 Intent objective 模板题 |
| 每次追问 | 追问题干生成 LLM | 1 次/追问 | 按规则需要时 | 同主问题回退 |

- Gate 只做确定性约束，不做语义选择：Pre-Gate 过滤候选、判断预算/阶段/`allow_follow_up`；Post-Gate 校验 JSON、Intent id、窗口容量、终态不可重开、skip/invalidated 原因、机会题预算、难度边界、证据。
- LLM 不能覆盖：`allow_follow_up=false`、`question_count`、剩余时间、阶段顺序、终态、证据校验。
- Window 复核与题干生成分离：复核只输出窗口/Intent 决策，不输出题干；题干由 Question 调用生成，避免一次调用同时规划与写作。
- 追问分支：`decideFollowup` 规则先决定是否追问；追问题干可立即生成；Window 复核异步执行，只作用于追问链之后的未来窗口，不把当前 Intent 提前标为 completed。
- `planningVersion` 在**每次复核触发时**递增；结果带该次版本；只有最新有效版本可更新未来 Window；过期结果直接丢弃并记录日志；复核不得中断正在执行的主问题/追问，不得替换已进入 `asked` 的 Intent；窗口变化时未播报草稿丢弃重建。
- **R11-01**：主问题回答、追问回答都属于有效回答，均触发复核；追问后的复核异步执行，不阻塞当前追问链；不允许 debounce 合并已经确定的复核调用。
- **R11-02**：正常结束、`interrupted`、用户提前 `closed` 均不额外调用 Window 复核；Coverage 由持久化 Intent 状态确定性计算；不为追求全部终态而批量修改未完成 Intent。
- **R11-03**：Window 复核初始超时 30s（Design 初始值，Plan 用 P50/P95/P99 校准）；追问后的复核只影响未来；只有下一道主问题需要最新 Window 时才等待，等待不超过该次剩余超时预算；超时保留当前 Window，不足则按确定性 priority 回填；超时/降级/回填记录 notice；超时后旧版本结果丢弃。

### Intent 状态机（R11-06/R11-07 已裁定）

| 状态 | 含义 | 终态 | 分母 |
|---|---|---|---|
| pending | 已规划、未进入窗口 | 否 | 是 |
| window | 在当前 2–3 窗口 | 否 | 是 |
| asked | 题面已开始展示/播报，可能伴随追问 | 否 | 是 |
| completed | 考察完成且有回答证据 | 是 | 是（分子） |
| covered_by_answer | 被其他回答有效覆盖且有 quote 证据 | 是 | 是（分子） |
| skipped | 主动跳过，有原因 | 是 | 否（单列） |
| invalidated | 规划失效，有原因 | 是 | 否（单列） |

| From | 事件 | To | 守卫 |
|---|---|---|---|
| pending | 初始/复核选入 | window | 窗口空位、阶段合法 |
| window | 复核移出 | pending | 非当前出题 |
| window | 题干接受并开始展示/播报 | asked | 草稿有效、epoch 匹配 |
| asked | 主问题评估完成、追问链结束 | completed | 有答案、评估完成 |
| pending/window | 其他回答覆盖且证据通过 | covered_by_answer | quote 可在 `turns.answer` 原文定位；**`asked` 不得转入** |
| pending/window/asked | Gate 接受 skip | skipped | 原因 ∈ {redundant, out_of_budget, scenario_objective_removed, replaced_by_opportunity} |
| pending/window/asked | 规划失效 | invalidated | 原因必填 |
| asked | 题干取消且未展示 | window | 未发出 streamStart/start |
| 任意非终态 | 会话结束 | 保持 | 不自动 completed/skipped |

- 一 Intent 可对应多 Turn：主问题 `followup_depth=0`，追问 `followup_depth>0` 且 `parent_turn_id` 指向主问题；共用 `intent_id`，coverage 只计一次。
- 一 Turn 可覆盖多 Intent：每个 Intent 独立 `covered_by_answer`，各自 quote；不按 Turn 重复计数。
- **禁止 `asked → covered_by_answer`**：`asked` 表示问题已正式发出，必须依据真实作答进入 `completed` 或其他合法处理状态。
- `covered_by_answer` 证据必须包含 `covered_by_turn_id` + `evidence_quote`；Gate 校验 Turn 属于当前 Session、存在有效回答、quote 是回答中的真实连续原文，不接受 LLM 改写/拼接。

### 滚动窗口算法（R11-09 已裁定）

```
windowTarget = min(3, pendingEligibleCount, remainingQuestionSlots)
init: candidates = blueprint.intents(status=pending)
      sort(phase, priority desc, order)
      window = take(candidates, windowTarget); mark window

afterAnswer(answer, evaluation):
  updateIntentOutcomes(evaluation, followUpRule)
  window = window - terminal
  if no remaining base questions or time exhausted or no non-terminal intent: finish
  pre = gatePre(context); if hardStop: finish(pre.reason)
  proposal = await reviewWindowLLM(context, pre.candidates)
  accepted = gatePost(proposal, context)
  if !accepted.ok: accepted = deterministicRefill(context)
  persist(window, intents, planningVersion+1)
```

- 初始窗口不调用 LLM，减少开场等待。
- **R11-09**：窗口默认 3，公式 `min(3, pendingEligibleCount, remainingQuestionSlots)`；剩余不足自动收缩；不增加用户配置/场景字段/快照字段；当前活动 Intent 不计入未来 Window；终态不得进入 Window；只包含符合场景约束的候选。
- 回填顺序：同阶段、priority 高、objective 未覆盖、dimension 多样性（软排序）。
- 机会题：仅 `newIntents` 提议；必须占用现有主问题预算，只能替换符合条件的低优先级 `pending` Intent（被替换者 skipped，原因 `replaced_by_opportunity`）；**不得替换 `window` 中受有效规划保护的 Intent（除非先按正式规则退出 Window 并重新成为 pending）、不得替换 `asked`/当前活动 Intent**；无替换则拒绝；不得突破快照 `question_count`；只有通过 Gate 后才计入 `planned`。
- 跳过/失效必须原因；会话结束不自动跳过未完成 Intent；invalidated 不得用于隐藏未完成。
- 难度建议必须在场景允许集合内；Gate 拒绝越界，不做自由数值插值。
- 提前结束：所有有效 Intent 终态但未到 `question_count` → 正常 finished；题数/时间耗尽 → finished，未完成计分母。

### 覆盖（Q11-5 A 细化）

有效规划意图 = planned - skipped - invalidated；`intentCoverage = 有效规划意图 > 0 ? (completed + covered_by_answer) / 有效规划意图 : null`（N/A）；`completionRate = 有效规划意图 > 0 ? completed / 有效规划意图 : null`；skipped/invalidated 单列。QA coverage 独立（baseChunks 含 `kind='qa'` 的主问题比例），不参与 intentCoverage。详见 ADR-0031。

## 冲突清单

| 编号 | 冲突 | 影响 |
|---|---|---|
| C-PLAN-1 | 现有 `buildTurn` 逐题生成，无 Blueprint/Intent | 出题流程/数据模型/Prompt 需改 |
| C-PLAN-2 | `plannedTurns`/阶段配额是固定题数；机会题/跳过需预算 | 需定义配额与窗口调整规则 |
| C-PLAN-3 | `sessions`/`turns` 无 blueprint/intent 字段 | Schema/`session.save` 契约变更 |
| C-PLAN-4 | `preparing` 只准备一题；窗口规划/复核无位置 | 需在 `preparing`/`evaluating` 内加 planning step 或新状态 |
| C-PLAN-5 | 报告 coverage 是 QA chunk 命中；Blueprint 需要意图覆盖 | 报告 payload/coverage 口径调整 |
| C-PLAN-6 | 单 TTS 引擎无法在当前播放时预合成下一题 | 见 ADR-0028 C-TTS-2 |
| C-PLAN-7 | 无 `question:delta` 事件；题面流式/部分上屏 | IPC 事件契约需扩展 |

## 备选方案

| 方案 | 优点 | 缺点 | 未采用原因 |
|---|---|---|---|
| 逐题生成（现状） | 最适应、无新表 | 覆盖不均/重复；无结构 | 人工裁定分层规划 |
| 整场固定题干大纲 | 简单、可预合成 | 不灵活，回答偏离时僵化 | Q10-2 明确只定义意图 |
| 分层规划+滚动窗口 | 兼顾结构与适应 | 数据/状态/LLM 调用复杂 | **人工裁定采纳** |
| 大纲+逐题改写 | 最灵活 | 两次 LLM/题，成本最高 | 首期不做 |

## 后果

- 正面：覆盖可控、结构清晰、可预合成；追问仍动态。
- 负面：新增 Blueprint/Intent/Draft 数据与契约；LLM 调用增加（Blueprint、窗口复核、题干）；状态机/报告/UI 需调整；TTS 预合成并发限制。
- 需要同步修改：`src/main/interview/*`、`src/shared/engine.ts`、`backend/app/store/schema`、Prompt、报告、IPC。
- 未在 Plan 前实施；数据模型/cadence 待 Round 11。

## 关联

- 设计：`docs/records/2.1-target-workflow-design.md` §2.4、§2.6、§3.1a、§4.9、§5
- 差异：D-57、D-58、D-59
- Grilling：§0.9.16、§0.9.17
- 安全网：CT-01/03/05/06
