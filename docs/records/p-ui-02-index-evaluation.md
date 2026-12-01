# P-UI-02 · `scenario_id` 索引技术评估结论

- 日期：2026-12-02
- 归属：Ticket 32 的「Plan 前置」段（不是勾选项）
- 状态：**评估完成，结论：不新增索引**
- 依据：ADR-0017 决策 2、frontend-plan-decisions.md §二

## 结论

**不新增 `workspaces.scenario_id` 索引，`list_sessions` 不增加按场景过滤。** 本片不改 Schema。

## 逐项回答（对应 frontend-plan-decisions §2.1 的 E-1～E-6）

### E-1 实际查询方式

单表 `SELECT`，**无 JOIN**：`workspaces` 表本身就有 `name` 与 `status`，影响提示需要的字段全在同一行里。不分页——本地单用户场景下一次返回全部引用者即可。

### E-2 数据规模

按本地单用户应用的上界估计：**场景 200 个、空间 500 个**。这是刻意放宽的量级（真实使用通常两位数），用来验证最坏情况。

### E-3 是否需要索引（实测）

构造 200 场景 / 500 空间后跑 `EXPLAIN QUERY PLAN` 与 1000 次计时：

| 情形 | 执行计划 | 1000 次平均 |
|---|---|---|
| 无索引 | `SCAN workspaces` | 0.022 ms/次 |
| 有索引 | `SEARCH workspaces USING INDEX (scenario_id=?)` | 0.004 ms/次 |

**收益 0.017 ms/次。** 这是一次打开对话框的点击，人眼无法感知。

### E-4 `list_sessions` 是否真需要按场景过滤

**不需要。** 全仓没有任何「按场景筛会话」的调用场景：记录页按 `workspaceId` 过滤（Ticket 26），报告按 `sessionId` 取。没有真实需求就不加参数——加了会变成一个没人用但必须维护、必须测试、必须同步的契约面。

### E-5 收益 vs 写入与迁移成本

- **收益**：0.017 ms/次，且只在打开场景编辑对话框时触发
- **成本**：一次 Schema 迁移 + 每次 `workspace.save` 的写入放大 + 迁移时长 + 长期维护一个没有对应查询模式的索引

**成本明显高于收益。**

### E-6 是否确需 Schema 变更

**否。** 本片不改 Schema，不新增迁移文件。

## 什么情况下这个结论会翻转

1. 空间数量进入数千级（远超本地单用户）
2. 出现真实的「按场景筛会话/空间」的界面需求
3. `scenario.usage` 从「打开编辑对话框前调用一次」变成列表页每行的常驻查询

任一条成立时，重跑本评估，走 `/db-migration` 单独加索引。

## 关联

- 实现：Ticket 32（`scenario.usage` 只读查询）
- 记录：`docs/records/frontend-plan-decisions.md` §二
