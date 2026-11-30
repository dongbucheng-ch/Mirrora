# 0004 · 题库（`qa`）解析未实现

- 严重度：中
- 状态：待修
- 证据：`backend/app/ingest/qa.py`（仅模块 docstring，无函数）；`src/main/ipc/interview.ts:113`
  `matchQa: undefined`；`src/main/renderer/src/pages/RagPage.vue` 统一按 `resume` 入库

## 现象

`qa` 是 `documents` 表 `CHECK` 允许的三种 kind 之一，但：

1. `backend/app/ingest/qa.py` 只有一段说明，没有任何实现，也未被 `registry` 导入；
2. `matchQa` 在 `ipc/interview.ts` 固定传 `undefined`，题库命中永远不发生；
3. 前端无法选择 kind（见 0010），实际不可能产生 `qa` 文档。

后果：`evidence.py` 的 `source=qa` 分支与 ADR-0009 D3 的规则 3 在真实链路中不可达。
`qa_items` 表若已建，则为空表。

## 修复方向

明确 `qa` 文档输入形态（Markdown `Q:`/`A:` 标记或其他），实现解析与写库，接通 `matchQa`，
并在前端提供 kind 选择（与 0010 合并处理）。
