# ADR-0019 · 资料导入与题库匹配

- 状态：已裁定（2026-12-01 人工 O-04 D / T1–T5：Markdown + 本地 FTS5 RAG）
- 日期：2026-12-01
- 关联差异：D-01、D-02、D-03、D-04

> 方向已人工裁定（O-04/T1–T5）；解析/chunker 技术细节仍为 Agent 提案，Plan 前不得实施。

## 背景

0.2 / 0.3 确认：

- 引擎接受 `jd`/`resume`/`qa`（`backend/app/ingest/service.py:18`），但 UI 上传固定 `resume`（`RagPage.vue:85`），向导第 1 步要求 JD（`SetupWizard.vue:29-35`），主流程被阻断。
- `qa.py` 为 0 字节，`qa_count` 恒 0，`qa_items` 无写入（`service.py:96`）。
- `matchQa: undefined`，`source=qa` 证据不可达（`ipc/interview.ts:78`、`turn-builder.ts:134-140`）。

## 决策

1. 上传前选择 kind：`jd`/`resume`/`qa`；资料归属 Workspace；`doc:ingest` 以 `workspaceId` 替代 `profileId`（契约变更独立评审）。**Q12/Q49：新建 `workspaces`，`documents`/`qa_items` 回填 `workspace_id`；profiles 保留 legacy 只读但接受兼容 mirror；新文档同时写 `workspace_id` 与 `profile_id=workspace id`，新代码以 `workspace_id` 为唯一归属。**
2. QA 输入格式（O-04 D）：Markdown 文件/文件夹；不强制 `Q:`/`A:`；保留标题层级、段落、列表、代码块。
3. Markdown 解析为结构化文档与 chunks（heading path/content type/char offsets）；`qa_items` 为 legacy/可选，不再强制写入；`qaCount` 可为 0。
4. QA 检索通过统一 `retrieval.search`（FTS5 BM25 + jieba + 标题权重 + RRF）返回 qa chunks；`qa.match`/`qa_items` 为 legacy；`qa_items` 只读。
5. 题面/评分使用检索到的 qa chunks 与来源；`source=qa` 证据改为校验 qa chunks（或 baseChunks 中的 qa 片段），不再依赖 `qaAnswer`（T5 A）。
6. 就绪条件：JD ≥1 且 resume ≥1 且全部 ready；QA 可选。

## 理由

- 三类资料是产品承诺；只做 resume 会让向导与报告上下文缺失。
- QA 是评分与证据的基准，不做匹配则 `source=qa` 永远不可达。
- 复用现有文档导入流程比新增独立表单更一致。

## 备选方案

| 方案 | 优点 | 缺点 | 未采用原因 |
|---|---|---|---|
| 只在 UI 加 kind 选择，QA 暂不做 | 改动小 | P-003 仍只完成 2/3 | ED 要求题库链路可达 |
| QA 用独立表单（问题/答案两个输入） | 结构清晰 | 与文件导入流程割裂 | 保持文档导入统一 |
| QA 只在评分时匹配 | 少一次调用 | 题面无法引用题库上下文 | 生成后立即匹配 |
| 用向量匹配 QA | 语义更好 | 向量层未实现 | 本轮用 BM25/词重叠 |

## 后果

- 正面：三类资料可用；题库与 `source=qa` 证据可达；主流程解除阻断。
- 负面：新增解析分支、`qa.match` 方法、导入 UI；QA 格式需要用户学习。
- OPEN：QA 格式（O-04）。
- 需要同步修改的文档/契约：`backend/app/ingest/*`、`src/shared/engine.ts`、`src/renderer/src/pages/RagPage.vue`、`SetupWizard.vue`。

## 关联

- 设计：`docs/records/2.1-target-workflow-design.md` §2.3、§4.4–§4.6
- 差异：D-01~D-04
- 安全网：CT-01/03/05/06
- 既有 ADR：ADR-0010（入库解析）、ADR-0008（BM25 检索）、ADR-0025（本地 RAG）
