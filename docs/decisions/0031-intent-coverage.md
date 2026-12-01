# ADR-0031 · Intent coverage 与 QA coverage 统计口径

- 状态：**R11-08/R11-10 已人工裁定（2026-12-01）；R11-07 的 asked 禁令与证据规则、R11-02 的不得批量 skip 一并适用**；公式/边界按裁定定稿
- 日期：2026-12-01
- 关联差异：D-64
- 关联 ADR：ADR-0029（分层规划）、ADR-0025（本地 RAG）、ADR-0018（报告）

## 背景

现有 `reports.coverage` 注释“题库命中率 0-1”（`001_init.sql:138`）；`TurnScore.qaHit`（`types.ts:42`）由 `scorer.ts:72/108` 的 `!!qaAnswer` 计算，而 `matchQa` 未接、`qaAnswer` 恒 null；报告未实现。Q11-5 要求新增 `intentCoverage`，保留 QA coverage，两者独立。

## 定义

### Intent coverage（考察目标）

- `planned`：本轮会话正式接受的规划意图数（Blueprint + 正式纳入的机会题）；不含 LLM 临时提出但未接受的候选。
- `effectivePlanned = planned - skipped - invalidated`。
- `intentCoverage = effectivePlanned > 0 ? (completed + covered_by_answer) / effectivePlanned : null`（N/A）。
- `completionRate = effectivePlanned > 0 ? completed / effectivePlanned : null`（N/A）。
- `skipped` / `invalidated` 不计入分子/分母，必须单列数量与原因。
- pending/window/asked 在面试结束时仍计入分母（未完成），不计分子。
- 一个 Intent 无论关联多少 Turn，只统计一次。
- 机会题只有正式纳入规划后才计入 planned。
- `covered_by_answer` 必须有可追溯证据：`covered_by_turn_id` + `evidence_quote`；Gate 校验 Turn 属于当前 Session、存在有效回答、quote 是回答中的真实连续原文；LLM 声明本身不构成事实。
- **`asked` 不得转入 `covered_by_answer`**：问题已正式发出，必须依据真实作答进入 `completed` 或其他合法处理状态。
- **多证据只计一次**：同一 Intent 只能进入一次 `covered_by_answer`；首个有效证据按**Turn 序号最早且通过 Gate** 确定，异步 LLM 返回顺序不影响归属；后续证据不改变终态、不重复计数；首期只保存首个有效证据，不引入多证据列表结构。

### 状态统计矩阵

| 状态 | 分子 | 分母 | 说明 |
|---|---|---|---|
| completed | 是 | 是 | 真正完成考察 |
| covered_by_answer | 是 | 是 | 被其他回答有效覆盖，需证据 |
| pending | 否 | 是 | 结束时未完成 |
| window | 否 | 是 | 结束时未完成 |
| asked | 否 | 是 | 结束时未完成；**不得转 covered_by_answer** |
| skipped | 否 | 否 | 主动跳过，单列 |
| invalidated | 否 | 否 | 规划失效，单列；必须有原因，不得用于规避未完成 |

### QA coverage（题库资料使用）

- `qaHit` 改为：该主问题的 `baseChunks` 中存在 `kind='qa'` 的检索片段；不再使用 `qaAnswer`。
- `qaCoverage = 有 qaHit 的主问题数 / 已完成主问题数`；无已完成主问题时为 N/A。
- QA coverage 与 Intent coverage 独立展示；不得互相替代。

## 边界规则

1. 正常结束：pending/window/asked 计入未完成；skipped/invalidated 单列。
2. interrupted 部分报告：允许手动生成；标记 `partial=true`；只分析已完成问答；未完成 Intent 计入分母，skipped/invalidated 单列；不自动生成。
3. 会话创建时评分关闭：不生成分数，但仍可生成 intentCoverage/QA coverage（若报告被允许）；Q4 B 下评分关闭默认不生成报告，此条只在用户手动生成部分报告时适用。
4. 一个回答覆盖多个 Intent：每个 Intent 独立记录 covered_by_answer，各自需要证据；不按 Turn 数量重复计数。
5. 一个 Intent 被多个回答覆盖：只取首个有效证据，计一次。
6. 多 Turn 关联同一 Intent：只统计一次；主问题与追问由 `turns.followup_depth`/`parent_turn_id` 区分。
7. `effectivePlanned=0`：intentCoverage/completionRate 返回 `null`/N/A，不得显示 0% 或 100%。
8. 历史报告保存统计快照：`intent_coverage`、`completion_rate`、`skipped`/`invalidated` 计数、`blueprint_version`；后续 Scenario 变更不影响历史报告。
9. 机会题：只有通过 Gate 并正式写入 `question_intents` 后计入 `planned`；未接受临时候选不计；被替换的 Intent 记 skipped，原因 `replaced_by_opportunity`，不突破快照 `question_count`。
10. `invalidated` 必须有原因；报告展示 invalidated 数量与原因摘要；Gate 审核，不得作为隐藏未完成的工具。
11. 未完成 Intent（pending/window/asked）必须计入分母；报告单独展示未完成数量；`session_end` 不得批量改为 skipped。
12. `interrupted` 和用户提前 `closed` 的部分报告必须保留未完成项；skipped/invalidated 分别统计。

## 计算示例

- 10 planned：completed 4、covered 2、skipped 1、invalidated 1、pending/window/asked 2。
  - effectivePlanned = 10 - 1 - 1 = 8。
  - intentCoverage = (4+2)/8 = 75%。
  - completionRate = 4/8 = 50%。
  - skipped=1、invalidated=1、未完成=2。
- Intent A 关联主问题 + 2 追问：只计 1 个 Intent；完成判定看主问题/追问结束与业务规则，不计 3 个 Turn。
- 回答 R 覆盖 Intent B、C：B/C 各记 covered_by_answer，各自带 R 的 quote；intentCoverage 分子 +2，Turn 不重复计数。

## 理由

- 意图覆盖反映“考察目标是否完成”，QA coverage 反映“题库资料是否被用上”；两者不能混。
- 排除 skipped/invalidated 可避免把主动跳过/规划失效算成失败，但必须单列防止掩盖未完成。
- covered_by_answer 需要证据，避免 LLM 一句话造假。

## 备选方案

| 方案 | 优点 | 缺点 | 未采用原因 |
|---|---|---|---|
| 分母含 skipped/invalidated | 简单、严格 | 主动跳过会压低覆盖，语义不清 | 用户要求 skipped 不计 |
| 分母只含 completed/covered | 覆盖好看 | 隐藏未完成 | 失真 |
| 用 Turn 数作分母 | 简单 | 一 Intent 多 Turn 会重复 | 用户明确禁止 |
| QA coverage 替代 intentCoverage | 少指标 | 语义不同 | 用户要求独立 |

## 后果

- 正面：两个指标语义清晰；证据可追溯；跳过/失效透明。
- 负面：需要 Intent 状态持久化、证据校验、报告字段/展示；历史报告需快照。
- 需要同步修改：`reports`/payload、report UI、`question_intents`、`turns`、scorer/evidence。
- 未在 Plan 前实施。

## 关联

- 设计：`docs/records/2.1-target-workflow-design.md` §2.7、§4.9、§4.11
- 差异：D-64
- Grilling：§0.9.19
- 安全网：CT-05/06
