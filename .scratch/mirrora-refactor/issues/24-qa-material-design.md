# 24: 问答材料能力 Design 收口

**What to build:** 一份可执行的问答材料设计：定义归属、导入格式、解析规则、存储结构、检索方式、生成使用方式。**本票只产出设计，不写实现代码。**

**Blocked by:** None (can start immediately)

**Status:** done (2026-12-01) · 设计已交付，**待人工审批**（四个开放问题见设计 §八）

- [x] 定义导入格式：「用户友好的 Markdown」具体结构（Q/A 如何标记、多题如何分隔、答案多段如何处理）
- [x] 定义解析规则：一题一条还是允许一题多答；解析失败如何报告到文件级
- [x] 定义存储：写入 `qa_items` 还是新表；与 `documents`/`chunks` 的关系；是否参与 FTS 检索
- [x] 定义检索与生成使用：出题时如何匹配问答材料（`matchQa` 的输入输出）；命中的问答如何进入 Prompt
- [x] 定义评分用途：问答材料是否作为证据校验的 `qaAnswer` 来源（当前 `matchQa` 未定义，`qaAnswer` 恒 null）
- [x] 明确归属：问答材料归属 Workspace，不引入 Profile 业务主线
- [x] 说明当前 `ingest/qa.py` 为空文件、`qa_count` 写死 0 的现状与目标的逐条差距
- [x] 设计文档用简体中文，标注 DRAFT，交用户审批后才另立实现票

**SPEC:** U-UI-11、U-UI-16、DG-UI-10、DG-UI-13、ADR-0019、ADR-0025、ADR-0023 决策 4、ADR-0031
**非目标:** 不写代码；不改 Schema；不设计前端页面细节；不引入新依赖；不建实现票
**验证:** 设计文档通过用户审阅；与 `backend/app/ingest/qa.py` 现状逐条对应
**回滚:** 无代码改动，无需回滚
**规模:** 0.5d，1 份设计文档

## 产出

`docs/records/qa-material-design.md`（263 行，DRAFT 待批）。

评审期间用探针实测确认了三件事，均改写票面前提：

1. **「问答材料无可用链路」不准确。** `kind=qa` 能入库、能写入 FTS、`retrieval.search` 能命中并返回 `headingPath`、`kind` 已进出题 Prompt。断路只在消费侧。
2. **断的是四段**（B-1～B-4）：`matchQa: undefined` → `qaItemId` 恒空；`chunksByTurn` 丢 `kind` → `qaHit` 恒 false；`source=qa` 证据必被丢弃；`qaHit` 无人消费。外加 `computeCoverage` 本身无调用方（G-03，归 Ticket 33）。
3. **格式选择有实测依据**：带标题时问题进 heading path、答案单独成片；不带标题时多组问答被塞进同一 chunk。因此推荐「标题即问题」，不支持 `Q:/A:` 方言。

顺带发现并登记三个独立缺陷（不属本票范围）：

- `docs/issues/0019`：两路检索是同一条路跑两遍，RRF 融合没有发生（违反 ADR-0025 决策 4）
- `docs/issues/0020`：`chunksByTurn` 丢掉 `kind`，`qaHit` 永远算不出来
- `docs/issues/0021`：`source=qa` 的证据必定被丢弃（违反 ADR-0023 决策 4、ADR-0025 决策 13）

## 待裁定（设计 §八）

| # | 问题 | 建议 |
|---|---|---|
| Q1 | 导入格式是否用「标题即问题」，是否支持 `Q:/A:` | 标题即问题；不支持方言 |
| Q2 | 解析粒度是否按 §3.1（一个标题一题、只认最内层、空答案与重复计数） | 按 §3.1；不强制一题一文件 |
| Q3 | 是否同意本设计零 Schema 变更（不复活 `qa_items`、题目索引不落库） | 同意 |
| Q4 | `qaHit` 报告时重算，还是 `turns` 加 `qa_hit` 列走迁移 | 方案二（加列），与 ADR-0031 边界 8 一致 |

Q4 是唯一可能需要新迁移的一项；裁定前不写迁移。
