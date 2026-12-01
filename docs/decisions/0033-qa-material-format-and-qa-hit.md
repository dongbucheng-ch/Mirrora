# ADR-0033 · 问答材料格式与 `qa_hit` 快照

- 状态：**已裁定（2026-12-01 人工 Q1–Q4）**；实现待另立票
- 日期：2026-12-01
- 关联差异：DG-UI-10、DG-UI-13
- 关联 ADR：ADR-0019（资料导入与题库匹配）、ADR-0025（本地关键词 RAG，决策 13）、ADR-0023（场景化评分，决策 4/5）、ADR-0031（QA coverage 口径）
- 设计记录：`docs/records/qa-material-design.md`

## 背景

ADR-0019 决策 3/4/5 与 ADR-0025 决策 13 已裁定问答材料的技术方向（Markdown 导入 → chunks → 统一检索 → 证据校验 qa chunks、`qa_items` 为 legacy）。但四件事从未裁定，实现因此停在半路：

- 导入格式到底长什么样（`Q:/A:` 方言还是标题结构）
- 解析粒度是否强制一题一文件
- 存储是否要复活 `qa_items`、是否需要新表
- `qaHit` 在报告生成时重算还是读快照

Ticket 24 实测后提交设计（`qa-material-design.md`），四项裁定于 2026-12-01 由人工给出。

## 决策

1. **导入格式：标题即问题。** 一个问题写在标题里，答案写在标题之后、下一个同级或更高级标题之前。**不支持** `Q:`/`A:` 行内方言。未检测到标题的文件允许入库（chunks 仍可检索），但必须在导入结果里带告警。
2. **解析：一个标题 = 一题。** 只把最内层标题（其下无子标题）视为问题；上级标题视为分类。空答案与重复问题在导入结果里计数与告警，不阻断文档入库。**不强制**一题一文件，文件夹导入产生的多题文件与单题文件等价对待。
3. **存储：零 Schema 变更。** 不复活 `qa_items`，题目索引不落库，运行时完全依赖 `chunks.heading_path`。问答材料与 JD/简历共用 `documents`/`chunks`/`chunks_fts`，`kind='qa'`。
4. **`qa_hit` 快照：`turns` 新增可空列 `qa_hit INTEGER CHECK (qa_hit IN (0,1))`。** 评分开始时按该题 `baseChunks` 中是否存在 `kind='qa'` 片段判定并落库；报告生成时读快照，不重算。迁移 `008_turn_qa_hit.sql`，只加一列、不回填、不重建表。

## 理由

**为什么标题即问题**（本机实测，非推断）：

| 输入形态 | 产出 chunk 数 | 后果 |
|---|---|---|
| `## 问题` + 正文 | 3 | 问题进 heading path，答案单独成片，检索命中即拿到问与答 |
| `Q: ... / A: ...` 无标题，两问两答 | **1** | 四段塞进同一 chunk，命中后无法定位到具体一题 |

`chunker.py:41-43` 遇到 heading 必先 flush 再单独出片，标题天然是 chunk 边界。答案片的 `heading_path` 携带问题原文，因此**不需要任何新字段就能同时表达问与答**——这是决策 3 能做到零 Schema 变更的前提。

**为什么不复活 `qa_items`**：ADR-0025 决策 13 已定其为 legacy；且它要求「问题/答案」两列严格对应，而真实材料常有一题多段、含代码、含列表，强行两列会丢结构。

**为什么 `qa_hit` 要落库而不是重算**：ADR-0031 边界 8 要求历史报告保存统计快照、后续变更不影响历史报告。重算方案会在题库被删除或修改后让历史报告的覆盖数字变化，正是该边界要禁止的行为。

**为什么 `qa_hit` 必须可空而不是 `NOT NULL DEFAULT 0`**：`NOT NULL DEFAULT 0` 会把历史会话一律标成「未命中」，报告随即显示 0%，违反 ADR-0031 边界 7「`effectivePlanned=0` 不得显示 0% 或 100%」。可空列才能区分三态：`NULL` = 无快照 / `0` = 判定过未命中 / `1` = 判定过命中。

## 备选方案

| 方案 | 优点 | 缺点 | 未采用原因 |
|---|---|---|---|
| 支持 `Q:`/`A:` 行内方言 | 用户熟悉问答对写法 | 无标题 → 多题混装一片，命中后无法定位单题 | 实测证据不支持，且两种格式并存会让解析规则歧义 |
| 强制一题一文件 | 解析最简单 | 用户维护成本高，文件夹导入产生大量碎片文档 | 人工裁定 Q2：不强制 |
| 复活 `qa_items` 存结构化问答对 | 查询直观、可做 `qa.match` | 推翻 ADR-0025 决策 13；一题多段/代码/列表会被压平 | 人工裁定 Q3：不复活 |
| 题目索引落库 | 导入结果可复查 | 需要新表或加列 | 人工裁定 Q3：零 Schema 变更 |
| `qa_hit` 报告时重算 | 无 Schema 变更 | 题库变更会让历史报告数字漂移 | 违反 ADR-0031 边界 8 |
| `qa_hit NOT NULL DEFAULT 0` | 列定义简单 | 历史会话被误判为「未命中」，报告显示 0% | 违反 ADR-0031 边界 7，故改为可空 |

## 后果

- 正面：问答材料链路有了可实现的完整规格；格式规则有实测依据；零 Schema 变更（除 `qa_hit` 一列）；历史报告不受题库变更影响。
- 负面：新增解析层（`ingest/qa.py` 当前为 0 字节）、证据校验改断言源、一条新迁移；`source=qa` 由「永远失败」变为可用，会**改变新会话的评分结果**。
- 历史数据只读：不重算旧会话评分（延续 ADR-0023 决策 5），不回填 `qa_hit`。
- 需要同步修改的文档/契约：`backend/app/ingest/`、`backend/app/scoring/evidence.py`、`src/shared/engine.ts`（`evidence.validate` 的 `baseChunks` 扩 `kind`）、`src/main/interview/turn-builder.ts`（删 `matchQa`）、`src/main/interview/runner.ts`（保留 `kind`）、`src/main/llm/prompts.ts`、`backend/app/store/schema/008_turn_qa_hit.sql`。
- 未在 Plan 前实施。

## 关联

- 设计：`docs/records/qa-material-design.md`
- 缺陷：`docs/issues/0020`（`chunksByTurn` 丢 `kind`）、`docs/issues/0021`（`source=qa` 证据必丢）
- 票：Ticket 24（设计）、Ticket 26（`doc` 契约改 `workspaceId`）、Ticket 33（覆盖统计接线）
- 既有 ADR：ADR-0019、ADR-0023、ADR-0025、ADR-0031
