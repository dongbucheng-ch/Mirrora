# 问答材料能力 · Design 收口

- 状态：**Q1–Q4 已裁定（2026-12-01 人工）**，设计定稿；实现票见 §九 建议切分，待确认后另立
- 日期：2026-12-01
- 归属 Ticket：24（只产出设计）
- 裁定依据：U-UI-11（问答库保留为产品能力，先补 Design）、U-UI-16（Markdown 导入 + 内部结构化存储）、DG-UI-10、DG-UI-13
- 权威：ADR-0019（资料导入与题库匹配）、ADR-0025（本地关键词 RAG）、ADR-0023 决策 4（证据基准）、ADR-0031（QA coverage 口径）已裁定内容不重新讨论，本文件只做落地设计
- 裁定记录：Q1 标题即问题 / Q2 不强制一题一文件 / Q3 同意零 Schema 变更 / Q4 `turns` 加 `qa_hit` 列
- 裁定归档：**[ADR-0033](./../decisions/0033-qa-material-format-and-qa-hit.md)**（问答材料格式与 `qa_hit` 快照）

## 〇、一句话结论

**ADR 已经把方向裁定完了，缺的是实现，不是设计。** ADR-0019 决策 3/4/5 与 ADR-0025 决策 13 明确：QA 资料按 Markdown 导入、解析成 chunks、通过统一 `retrieval.search` 检索、`source=qa` 证据校验 qa chunks 而非 `qaAnswer`；`qa_items`/`qa.match` 为 legacy。而代码里 **qa chunks 的入库与检索已经能跑通**，断的是从检索结果到出题、评分、覆盖统计的三段接线。本设计的主要内容是「接线契约 + 格式规范」，加上四个需要人工裁定的开放问题。

## 一、现状：实测事实基线

以下每条都在本机跑过，不是读代码推断。

### 1.1 已经能工作的部分（比文档描述的更完整）

| 能力 | 实测结果 | 证据 |
|---|---|---|
| `doc.ingest` 接受 `kind=qa` | 成功，5 个 chunk 入库 | 探针：`chunks by kind: [{'kind': 'qa', 'COUNT(*)': 5}]` |
| qa chunks 写入 FTS | 5 行 | `chunks_fts` 计数 5 |
| `retrieval.search` 只查 qa | 命中 5 条，带 `headingPath` | 返回 `headingPath: ["Redis 题库", "问题一：缓存击穿怎么办？"]` |
| `kind` 进入出题 Prompt | 是 | `prompts.ts:70` 渲染 `[id] (kind) text` |

**结论**：文档与 Ticket 里说的「问答材料无可用链路」不准确。准确说法是**入库与检索链路可用，消费链路断路**。

### 1.2 断掉的四段

| # | 断点 | 证据 | 后果 |
|---|---|---|---|
| B-1 | `matchQa: undefined` 写死 | `ipc/interview.ts:68` | `turn-builder.ts:160` 的 `if (deps.matchQa)` 永不成立 → `turn.qaItemId` 恒 undefined → `qaByTurn` 恒空 |
| B-2 | `chunksByTurn` 丢掉 `kind` | `runner.ts:556`：`.map((c) => ({ id: c.id, text: c.text }))` | `scorer.ts:43` 的 `hasQaChunk` 读 `(c as {kind?}).kind`，**永远 undefined** → `qaHit` 恒 false，即使检索到 qa 片段 |
| B-3 | `source=qa` 证据走 `qaAnswer` 分支 | `evidence.py:114-119`：`if not norm_qa: return "本题未命中题库..."` | `qaAnswer` 恒 null → **任何 `source=qa` 证据必被丢弃**，即使 quote 就在 baseChunks 的 qa 片段里 |
| B-4 | `qaHit` 计算完没人用 | `grep qa_hit` 无 schema 列、无写入；`computeCoverage` 的 `QaStats` 无任何调用方 | `qaCoverage` 恒 null，ADR-0031 的 QA coverage 无法产出 |

> B-4 之上还有一层断点：`computeCoverage` 本身也没有任何调用方（`grep "computeCoverage(" src` 只有定义处）。这属于 G-03「Blueprint/Intent 不落库」，由 **Ticket 33** 承接，不在本票范围。也就是说即使修好 B-1～B-4，`qaCoverage` 仍要等 Ticket 33 的覆盖统计接线才能出现在报告里。

B-3 已探针复现：

```
source=qa + baseChunks 含该 quote、qaAnswer=null
  -> dropped: [{"quote": "布隆过滤器", "reason": "本题未命中题库，无法使用 source=qa 的证据"}]
同样内容改用 source=resume
  -> dropped: []
```

同一个 quote、同一份 baseChunks，只因 source 名不同，一个通过一个丢弃。这是 ADR-0025 决策 13 已裁定要改掉的行为（「`source=qa` 校验 `qaChunks`，不再用 `qaAnswer`」），实现未跟进。

### 1.3 四个已确认的缺陷（与问答材料直接相关）

**D-1 · 双路检索是同一条路跑两遍。** `retrieval/service.py:29-31`：

```python
route_a = fts_rank(conn, profile_id=profile_id, query=query, limit=top_k)
route_b = fts_rank(conn, profile_id=profile_id, query=query, limit=top_k)
fused = fuse([route_a, route_b])
```

实测 `route_a == route_b` 为 True，RRF 只是把同一份分数加了两遍。ADR-0025 决策 4 要求 Route A 走 title/heading、Route B 走 body/code，当前两者都是全文。**融合没有发生**。

**D-2 · 段落会被打包进同一个 chunk，一题不一定是一片。** `chunker.py:55-58`：非标题块按 `target_chars=420` 累积进同一个 buffer，只有超长或遇到标题才 flush。探针：

| 输入格式 | 产出 chunk 数 | 形态 |
|---|---|---|
| `# Redis` + `## 缓存击穿` + 正文 | 3 | 标题单独一片，正文单独一片 |
| `Q: ... / A: ...` 无标题，两问两答 | **1** | 四段被塞进同一个 chunk |
| `### 问题：...` + 列表 | 3 | 标题一片，列表各行各自一片 |

无标题时多组问答共处一片，检索命中后无法区分是哪一题。

**D-3 · 问题与答案分属两片。** 有标题时，「问题」是 heading chunk，「答案」是 paragraph chunk。答案片的 `headingPath` 携带问题原文（见 1.1 实测），因此**问题可从 heading path 还原**——这是零 Schema 变更的前提。

**D-4 · `qaCount` 一名两义。** `IngestResult.qa_count`（`service.py:116`，写死 0，语义是「解析出的问答对数量」）与 `service_profile.py:58` 的 `qaCount`（语义是「`kind=qa` 的文档数量」）在同一个契约里同名不同义。前端 `stores/sessions.ts:18` 把它映射成 `docs.extra`，含义是文档数。

### 1.4 `qa_items` 表是纯死表

全仓唯一读取方是我在 Ticket 23 加的 `dependent_counts`。**没有任何插入写入方**，`qa.py` 是 0 字节且无任何 import。ADR-0025 决策 13 已把它定为 legacy 只读。

## 二、导入格式（Q1 已裁定：标题即问题）

### 2.1 推荐格式：标题即问题

```markdown
# Redis 题库

## 缓存击穿怎么办？

用互斥锁，只让一个请求回源重建缓存，其余请求等待。

## 缓存穿透怎么办？

布隆过滤器拦截不存在的 key，同时把空结果缓存一小段时间。

## 怎么保证缓存与数据库一致？

- 先更新数据库，再删除缓存
- 延迟双删
- 订阅 binlog 异步失效
```

**Q1 裁定（2026-12-01 人工）**：采用「标题即问题」。**不支持** `Q:`/`A:` 行内方言。未检测到标题的文件不得静默入库，必须带告警。

**理由**（全部有实测支撑）：

1. 每个 `##` 会触发 `chunker.flush()`（`chunker.py:41-43`：遇到 heading 先 flush 再单独出片），问题与答案自然分片，不会多题混装——直接规避 D-2。
2. 答案片的 `headingPath` 携带问题原文，检索命中即可同时拿到「问」与「答」——无需新增字段，规避 D-3。
3. 列表、代码块原样保留（`content_type` 区分 `list`/`code`），技术答案里常有代码，不需要额外标记语法。
4. 用户在任意 Markdown 编辑器里写，不需要学 `Q:`/`A:` 方言。

**约束**：问题必须写在标题里，不能只写在正文首行。写在正文里时问题会变成答案的一部分，检索命中后无法与答案切分。

### 2.2 不推荐的形态与代价

| 形态 | 实测后果 | 是否支持 |
|---|---|---|
| `Q:` / `A:` 行内标记 | 无标题 → 多题共处一片（D-2），命中后无法定位到具体一题 | 建议**不支持**，导入时警告 |
| 正文首行写问题 | 问题混入答案片，难切分 | 不建议 |
| 一题一个文件 | 可用但不便维护，文件夹导入会产生大量碎片文档 | 可用，不推荐 |

### 2.3 解析失败的报告粒度

沿用现有 `doc.ingest` 的失败语义：**文档级**。文件解析成功但「一个标题都没有」时，不视为失败（chunks 仍可检索），但在导入结果里标记 `warnings: ["未检测到标题，问答可能混装在同一片段"]`，由 Ticket 26 的逐文件结果展示。

## 三、解析规则（Q2 已裁定）

### 3.1 建议规则

| 规则 | 内容 |
|---|---|
| 一题一条 or 一题多答 | **一个标题 = 一题**；同一标题下的多个段落、列表、代码块都是这道题的答案 |
| 问题的边界 | 取标题原文，去掉前导编号与冒号（`1. `、`问题：`、`Q: ` 前缀剥离） |
| 答案的边界 | 该标题之后、下一个同级或更高级标题之前的所有内容 |
| 空答案 | 标题下无内容 → 该题不入库为问答；仍保留标题片，但在导入结果里计入 `emptyAnswers` |
| 多级标题 | 只把**最内层标题**（其下无子标题）视为问题，上级标题视为分类 |
| 重复问题 | 归一化后（去空白、小写）相同视为重复，保留首个，其余计入 `duplicates` |

### 3.2 Q2 裁定（2026-12-01 人工）

- 采用 §3.1 的全部解析规则
- **不强制**「一题一文件」模式；文件夹导入产生的多题文件与单题文件等价对待
- 空答案与重复题只计数与告警，不阻断文档入库

### 3.3 与当前实现的差距

当前实现**不做**任何问答语义解析——它只是把 Markdown 切成通用 chunks。上面的规则是**新增的解析层**，落在 `ingest/qa.py`（当前 0 字节）。解析层不改变 chunks 的产出（chunks 仍由现有 chunker 生成），只额外产出一份「题目索引」，用于：

- 导入结果里的 `questionCount` / `emptyAnswers` / `duplicates`
- 检索命中后判断这条 chunk 是否属于某个完整问答

**关键取舍**：如果题目索引需要落库，就要改 Schema（新表或加列）。**建议不落库**——只在导入时计算并回报，运行时完全依赖 chunks 的 `headingPath`。这样本设计不需要任何 Schema 变更。

## 四、存储（Q3 已裁定：零 Schema 变更）

### 4.1 建议

| 对象 | 处置 |
|---|---|
| 正文与检索单元 | 沿用 `documents` + `chunks` + `chunks_fts`，`kind='qa'` |
| 归属 | `documents.workspace_id`（Ticket 26 改契约后写入）；当前只有 `profile_id` |
| `qa_items` | **保持 legacy 只读，不新增写入**。ADR-0025 决策 13 已定；本设计不复活它 |
| 题目索引 | 不落库（见 3.2） |
| 是否参与 FTS | **是**，与 JD/简历同一索引、同一检索入口 |

### 4.2 Q3 裁定（2026-12-01 人工）

同意本设计**零 Schema 变更**：不复活 `qa_items`，题目索引不落库，完全依赖 chunks 的 `headingPath`。

> 注意：Q4 已裁定要新增 `turns.qa_hit` 列，那是覆盖统计的快照需求，与本节的「问答材料存储」是两件事。本节的零变更仍然成立。

### 4.3 为什么不复活 `qa_items`

- ADR-0025 决策 13 已明确 `qa_items` 为 legacy、`qa.match` 不进入目标方法表。复活它需要推翻已批准 ADR。
- 落成结构化问答对需要「问题/答案」两列严格对应；而用户真实材料常有一题多段、含代码、含列表，强行两列会丢结构。
- chunks 方案已能同时承载「检索片段」与「heading path 里的问题」，没有非结构化不可的理由。

### 4.4 若未来需要结构性删除

`qa_items` 当前无写入方，删除它不影响任何数据。**建议单独一票做「死表清理」**，不在本设计内决定。

## 五、检索与生成使用（Q4 已裁定：`turns.qa_hit` 落库）

### 5.1 取消 `matchQa`，改判「是否命中题库」

ADR-0025 决策 13 已裁定 `qa.match` 不进入目标方法表。因此：

- 删除 `TurnBuilderDeps.matchQa` 与 `RunnerDeps.matchQa`（`turn-builder.ts:14`、`runner.ts:45`、`ipc/interview.ts:68`）
- 删除 `turn.qaItemId` 的赋值路径（`turn-builder.ts:176`），字段保留但恒空
- **`qaHit` 的新定义**（ADR-0031 已裁定）：该主问题的 `baseChunks` 中存在 `kind='qa'` 的检索片段

### 5.2 修复 B-2：保留 `kind`

`chunksByTurn` 必须保留 `kind`：

```ts
// runner.ts:556 当前
.map((c) => ({ id: c.id, text: c.text }))
// 应为
.map((c) => ({ id: c.id, kind: c.kind, text: c.text }))
```

这是 `qaHit` 能算对的前提，一处一行。

### 5.3 出题时如何使用题库

当前 `turn-builder.ts:58-63` 已把 `'qa'` 放进所有阶段的 `kinds`，Prompt 也已渲染 `(qa)` 标记。**不需要改检索策略**，只需在 Prompt 里补一句约束：

> 若 <ctx> 中出现 `(qa)` 标记的片段，说明候选人为这个知识点准备过标准答案。请优先围绕这些片段出题，并在 `sources` 里带上对应 chunk id。

理由：用户导入题库的目的就是「考我准备过的」，模型当前无法区分 qa 片段与其他片段的优先级。

### 5.4 评分时如何使用题库

**这是 B-3 的修复，也是最需要裁定的一项。**

ADR-0023 决策 4 与 ADR-0025 决策 13 已裁定：`source=qa` 的基准是 qa chunks，不是 `qaAnswer`。落地方式：

1. `evidence.py` 的 `source == "qa"` 分支改为：在 `base_chunks` 中筛出 `kind='qa'` 的片段，检查 quote 是否为其中之一的子串。
2. `base_chunks` 的入参契约从 `{id, text}` 扩为 `{id, kind, text}`（`engine.ts` 的 `evidence.validate` params）。
3. `prompts.ts:126` 的 `qaHit = !!args.baseline.qaAnswer` 改为「baseline 中存在 kind=qa 片段」，据此渲染 `<qa>` 基准段；`keyPoints` 分支随之失效（`qa_items` 无 keyPoints），需要删除或保留为空。

**副作用**：改完后 `source=qa` 从「永远失败」变成「可以成功」，这会**改变评分结果**——存量会话重算会得到不同分数。必须确认：只对新会话生效，不重算历史（与 ADR-0023 决策 5「旧行不换算」一致）。

### 5.5 覆盖统计如何使用（Q4 已裁定：加列落快照）

ADR-0031 已定：`qaCoverage = 有 qaHit 的主问题数 / 已完成主问题数`。当前 `QaStats` 无调用方。

**Q4 裁定（2026-12-01 人工）**：`turns` 表新增 `qa_hit` 列，评分时把判定结果落库，报告生成时**读快照**而不是重算。

理由（采纳裁定）：与 ADR-0031 边界 8「历史报告保存统计快照；后续 Scenario 变更不影响历史报告」一致。重算方案会在题库被删除或修改后让历史报告的覆盖数字变化，正是边界 8 要禁止的行为。

落地要点：

| 项 | 内容 |
|---|---|
| 新列 | `turns.qa_hit INTEGER CHECK (qa_hit IN (0,1))` —— **可空**，见下方取舍说明 |
| 写入时机 | 评分开始时按 `baseChunks` 是否存在 `kind='qa'` 判定，随 `session.save` 的 turn 一起写 |
| 未评分会话 | 不开评分时不写判定，`qa_hit` 保持 `NULL`；覆盖统计在「评分关闭」时按 N/A 处理，不把 `NULL` 当成「未命中」 |
| 追问如何计 | ADR-0031 口径是「主问题」，追问的 `qa_hit` 不参与分子分母；主问题判定沿用 `followup_depth = 0` |
| 迁移 | 新增 `008_turn_qa_hit.sql`，只加一列，不重建 `turns`，**不回填历史** |
| 兼容 | `NULL` = 无快照（历史会话、未评分会话）；`0` = 判定过、未命中题库；`1` = 判定过、命中题库。报告侧遇到 `NULL` 显示 N/A 而非 0% |

**为什么必须可空（与「加列」裁定不冲突，是实现细节）**：

如果写成 `NOT NULL DEFAULT 0`，历史会话全部变 0，与「答了但没命中题库」不可区分。那样报告会把历史会话的 `qaCoverage` 显示成 0%，直接违反 ADR-0031 边界 7「不得显示 0%」。可空列才能表达三态：无快照 / 未命中 / 命中。

**历史数据只读**：不回填、不重算、不改写已有会话。旧会话的 `qa_hit` 保持 `NULL`，报告覆盖字段显示 N/A。

**迁移的幂等与验证**（按 `/db-migration` 规范）：

```sql
ALTER TABLE turns ADD COLUMN qa_hit INTEGER CHECK (qa_hit IN (0,1));
```

- 只加一列，不重建表、不改已发布迁移
- 单文件单事务（`migrate.py` 已保证）
- 验证：历史 `turns` 行数不变、`qa_hit` 全为 `NULL`、`PRAGMA foreign_key_check` 无孤儿、`user_version` 递增到 8、重复执行幂等

## 六、归属

- 问答材料**归属 Workspace**，与 JD、简历同级；不引入 Profile 业务主线。
- 当前 `doc.ingest` 只写 `profile_id`，不写 `workspace_id`（Ticket 23 评审已发现并登记到 Ticket 26）。在 Ticket 26 改契约前，问答材料与资料一样只能靠 `profile_id` 归属。
- 本设计**不新增归属字段**，沿用 Ticket 26 的契约变更。

## 七、现状 → 目标 · 逐条差距表

| # | 项目 | 现状 | 目标 | 差距类型 | 归属 |
|---|---|---|---|---|---|
| 1 | `ingest/qa.py` | 0 字节，无 import | 抽取标题为问题、判定空答案/重复、产出导入告警 | 新增实现 | 24a |
| 2 | `IngestResult.qa_count` | 写死 0 | 改为 `questionCount`（解析出的题目数），或在契约中移除 | 契约变更 | 24a + Ticket 26 |
| 3 | `profile.qaCount` | 语义为 `kind=qa` 的**文档数** | 保留文档数语义，字段改名 `qaDocCount` 消除一义两名 | 契约变更 | Ticket 26 |
| 4 | `matchQa` | `undefined` 写死，接口仍存在 | 删除接口（ADR-0025 已定 `qa.match` 不入目标方法表） | 删除死接口 | 24b |
| 5 | `chunksByTurn` | 丢 `kind` | 保留 `kind` | 一行修复（issue 0020） | 24b |
| 6 | `hasQaChunk` / `qaHit` | 恒 false | 按 `kind='qa'` 正确判定 | 随 5 修复 | 24b |
| 7 | `source=qa` 证据 | 必被丢弃 | 按 qa chunks 校验（issue 0021） | 校验逻辑 + 契约扩 `kind` | 24b |
| 8 | `scoreTurn` Prompt | `<qa>` 分支不可达 | 命中 qa chunks 时渲染题库基准 | Prompt 变更 | 24b |
| 9 | `qa_hit` 列 | 不存在 | 迁移 `008` 加可空列，评分时写快照 | 新增迁移 + 写入链路 | 24c |
| 10 | `qaCoverage` | 恒 null，且 `computeCoverage` 无调用方 | 按 ADR-0031 口径产出 | 需 Ticket 33 接线 | 24c + 33 |
| 11 | 双路检索 | 同一条路跑两遍 | Route A=heading、Route B=body | 检索实现（issue 0019） | 单独票 |
| 12 | `qa_items` 表 | 无写入、仅 Ticket 23 读过 | legacy 只读 | 无需动 | — |
| 13 | 前端 qa 类型 | 置灰「尚未实现」 | 说明改为「尚未接入出题与评分」 | 前端 | Ticket 26 |

## 八、四项裁定（2026-12-01 人工，已定）

| # | 问题 | 裁定 |
|---|---|---|
| Q1 | 导入格式 | **标题即问题**；不支持 `Q:/A:` 行内方言；无标题文件必须告警 |
| Q2 | 解析粒度 | **一个标题 = 一题**，只认最内层标题；空答案与重复题计数告警、不阻断；**不强制**一题一文件 |
| Q3 | 存储 | **同意零 Schema 变更**：不复活 `qa_items`，题目索引不落库，依赖 chunks 的 `headingPath` |
| Q4 | `qaHit` 快照 | **`turns` 新增 `qa_hit` 列**，评分时落库，报告读快照；走 `/db-migration`，迁移 `008_turn_qa_hit.sql` |

## 九、由此产生的实现票切分（建议，待你确认后再建票）

裁定已归档为 ADR-0033。工作切成三片，**互不阻塞的部分可以并行**：

| 片 | 内容 | 依赖 | 规模 |
|---|---|---|---|
| 24a 格式与解析 | `ingest/qa.py` 实现标题抽取、空答案/重复判定、导入告警；`qaCount` 一义两名收敛 | 无 | 0.5d |
| 24b 证据与评分接线 | 删 `matchQa`、`chunksByTurn` 保留 `kind`、`evidence.py` 改 qa chunks 校验、`scoreTurn` Prompt 渲染题库基准 | 无（与 24a 无共享文件） | 1d |
| 24c `qa_hit` 落库与覆盖统计 | 迁移 `008_turn_qa_hit.sql`、写入链路、`computeCoverage` 接线 | 24b；覆盖统计部分另需 Ticket 33 | 1d |

24b 修的是 `docs/issues/0020` 与 `0021`；24c 依赖 24b 的判定结果。24a 与 24b 可并行。

> 提醒：Ticket 33（规划与覆盖落库）未完成前，`qaCoverage` 即使算对也不会出现在报告里——`computeCoverage` 至今没有调用方。24c 的最后一步必须等 33。

## 十、非目标

不写代码；不改 Schema（除非 Q4 选方案二，届时另立迁移票）；不设计前端页面细节（置灰说明文案由 Ticket 26 定）；不引入新依赖；不复活 `qa_items`；不重算历史会话评分；不修复双路检索（单独票）。
