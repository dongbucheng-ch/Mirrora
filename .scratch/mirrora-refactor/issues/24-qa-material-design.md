# 24: 问答材料能力 Design 收口

**What to build:** 一份可执行的问答材料设计：定义归属、导入格式、解析规则、存储结构、检索方式、生成使用方式。**本票只产出设计，不写实现代码。**

**Blocked by:** None (can start immediately)

**Status:** done (2026-12-01) · Q1–Q4 已裁定，设计定稿并归档为 ADR-0033

- [x] 定义导入格式：「用户友好的 Markdown」具体结构（Q/A 如何标记、多题如何分隔、答案多段如何处理）
- [x] 定义解析规则：一题一条还是允许一题多答；解析失败如何报告到文件级
- [x] 定义存储：写入 `qa_items` 还是新表；与 `documents`/`chunks` 的关系；是否参与 FTS 检索
- [x] 定义检索与生成使用：出题时如何匹配问答材料（`matchQa` 的输入输出）；命中的问答如何进入 Prompt
- [x] 定义评分用途：问答材料是否作为证据校验的 `qaAnswer` 来源（当前 `matchQa` 未定义，`qaAnswer` 恒 null）
- [x] 明确归属：问答材料归属 Workspace，不引入 Profile 业务主线
- [x] 说明当前 `ingest/qa.py` 为空文件、`qa_count` 写死 0 的现状与目标的逐条差距
- [x] 设计文档用简体中文，标注 DRAFT，交用户审批后才另立实现票
- [x] **审批结论**：Q1 标题即问题 / Q2 不强制一题一文件 / Q3 同意零 Schema 变更 / Q4 `turns` 加 `qa_hit` 列

**SPEC:** U-UI-11、U-UI-16、DG-UI-10、DG-UI-13、ADR-0019、ADR-0025、ADR-0023 决策 4、ADR-0031、ADR-0033
**非目标:** 不写代码；不改 Schema；不设计前端页面细节；不引入新依赖；不建实现票
**验证:** 设计文档通过用户审阅；与 `backend/app/ingest/qa.py` 现状逐条对应
**回滚:** 无代码改动，无需回滚
**规模:** 0.5d，1 份设计文档

## 产出

| 文件 | 内容 |
|---|---|
| `docs/records/qa-material-design.md` | 设计正文（约 300 行），Q1–Q4 裁定已写入 |
| `docs/decisions/0033-qa-material-format-and-qa-hit.md` | 裁定归档 ADR |

## 评审期间用探针实测改写了票面前提

1. **「问答材料无可用链路」不准确。** `kind=qa` 能入库、能写入 FTS、`retrieval.search` 能命中并返回 `headingPath`、`kind` 已进出题 Prompt。断路只在消费侧。
2. **断的是四段**（B-1～B-4）：`matchQa: undefined` → `qaItemId` 恒空；`chunksByTurn` 丢 `kind` → `qaHit` 恒 false；`source=qa` 证据必被丢弃；`qaHit` 无人消费。外加 `computeCoverage` 本身无调用方（G-03，归 Ticket 33）。
3. **格式裁定有实测依据**：带标题时问题进 heading path、答案单独成片；不带标题时两问两答被塞进同一个 chunk（实测 chunk 数 1）。因此「标题即问题」不是风格偏好，是唯一能零 Schema 变更同时表达问与答的形态。

## 顺带登记的三个独立缺陷

- `docs/issues/0019`：两路检索是同一条路跑两遍，RRF 融合没有发生（违反 ADR-0025 决策 4）
- `docs/issues/0020`：`chunksByTurn` 丢掉 `kind`，`qaHit` 永远算不出来
- `docs/issues/0021`：`source=qa` 的证据必定被丢弃（违反 ADR-0023 决策 4、ADR-0025 决策 13）

## 裁定与实现票切分（设计 §九）

| 片 | 内容 | 依赖 |
|---|---|---|
| 24a 格式与解析 | `ingest/qa.py` 实现标题抽取、空答案/重复判定、导入告警；`qaCount` 一义两名收敛 | 无 |
| 24b 证据与评分接线 | 删 `matchQa`、`chunksByTurn` 保留 `kind`、`evidence.py` 改 qa chunks 校验、`scoreTurn` Prompt 渲染题库基准 | 无（与 24a 无共享文件） |
| 24c `qa_hit` 落库 | 迁移 `008_turn_qa_hit.sql`（可空列）、写入链路、`computeCoverage` 接线 | 24b；覆盖统计另需 Ticket 33 |

24b 修的是 issues 0020/0021。24a 与 24b 可并行。24c 的最后一步必须等 Ticket 33。

**裁定一处实现细节修正**：Q4 裁定「加列」方向不变，但列必须**可空**（`qa_hit INTEGER CHECK (qa_hit IN (0,1))`），否则 `NOT NULL DEFAULT 0` 会把历史会话误判为「未命中」，报告显示 0%，违反 ADR-0031 边界 7。理由写在 ADR-0033「备选方案」表末行。
