# 前端业务重建 · Plan 阶段裁定记录

- 日期：2026-12-01
- 状态：**P-UI-03 / P-UI-04 已人工批准，作为 Task 验收标准；P-UI-02 保留为 Plan 技术评估任务**
- 关联：[`frontend-business-reconstruction.md`](./frontend-business-reconstruction.md)、[`frontend-target-flow.md`](./frontend-target-flow.md)
- 性质：Plan 落地约束。本轮未修改代码、Schema、IPC 契约
- 说明：本记录只固定「如何落地」的约束。**P-UI-02 不预先固化索引方案**；P-UI-03 / P-UI-04 已确认，不再回到产品层讨论

## 一、裁定表

| 编号 | 事项 | 裁定 | 落地约束 |
|---|---|---|---|
| P-UI-01 | 系统无 `draft` 状态 | 维持事实口径 | FSM 初始态 `created`，`startSession` 立即 `preparing`。U-UI-17 的「draft 或尚未开始」按「创建即固化」落地，不新增状态 |
| P-UI-02 | `scenario_id` 索引与 `list_sessions` 过滤 | **延后至 Plan 评估，不提前决定增加 Schema** | 见 §二 评估任务；未评估前不得写迁移、不得改 Schema |
| P-UI-03 | `scenario.usage` 是否含 archived Workspace | **批准：包含** | 见 §三 |
| P-UI-04 | 模板表单全空能否创建 | **批准：允许创建，不生成简历资料** | 见 §四 |

## 二、P-UI-02 · 保留的技术评估任务

**约束**：本轮 Design 不预设结论，不写索引，不改 Schema。Plan 阶段完成下列评估后再定。

### 2.1 评估项

| # | 必须回答的问题 | 判据 |
|---|---|---|
| E-1 | `scenario.usage` 的实际查询方式 | 是单表 `SELECT ... WHERE scenario_id = ?`，还是需要 JOIN `workspaces` 取名称/状态；是否分页 |
| E-2 | 预期数据规模 | Workspaces 与 Scenarios 的典型量级与上界（本地单用户应用，需给出估计依据而非拍脑袋） |
| E-3 | `workspaces.scenario_id` 是否需要索引 | 基于 E-1/E-2 的执行计划（`EXPLAIN QUERY PLAN`）实测 |
| E-4 | `list_sessions` 是否需要 `scenario_id` 过滤 | 先确认**真实调用场景**：哪些页面/流程需要按场景筛会话；无真实需求则不加 |
| E-5 | 索引的查询收益 vs 写入与迁移成本 | 写入放大（`workspace.save` 频率）、迁移时长、`foreign_key_check` 影响 |
| E-6 | 是否确需 Schema 变更 | 若 E-3/E-4 结论为否，则**明确记录「不新增索引」**，不留悬案 |

### 2.2 若决定增加索引

必须满足全部条件：

1. 走 `/db-migration` Skill，遵守 `db-migration` 规范
2. 只新增迁移文件，不改已发布迁移；文件名匹配 `^\d{3}_.+\.sql$`
3. 单文件单事务，提交前验证
4. 提供：迁移 SQL、回滚方案、验证 SQL（进自动化测试）
5. 说明为何不能复用现有索引

### 2.3 当前事实基线（Plan 起点）

| 事实 | 证据 |
|---|---|
| `scenario_id` 无任何索引 | `grep -rn "idx_.*scenario" backend/app/store/schema/*.sql` 为空 |
| `list_sessions` 支持 `workspace_id` 过滤，不支持 `scenario_id` | `repository_session.py:95-107` |
| 已有 `idx_sessions_workspace` | `003_session_planning.sql:76` |
| Workspaces 表规模受本地单用户约束 | 无分页设计；`list_workspaces` 一次全量 |

## 三、P-UI-03 · `scenario.usage` 包含 archived（已批准）

### 3.1 规则

1. `scenario.usage` **必须返回所有引用该 Scenario 的 Workspace**，包括 `active` 与 `archived`
2. 结果**必须携带 Workspace 状态**，供前端区分展示
3. **归档不改变 Scenario 引用关系**：不得因 Workspace 已归档而从全局影响范围中遗漏

### 3.2 理由

「影响范围」问的是「谁会因为这次改动而变化」。归档的 Workspace 仍持有 `scenario_id` 引用；其历史 Session 虽读快照，但在归档 Workspace 被重新启用或继续使用时，新会话会读取新配置。遗漏归档项会让影响提示失真。

### 3.3 前端展示要求（纳入 Task 验收）

- 影响列表按状态分区或标注：`使用中` / `已归档`
- 计数文案必须包含归档项，不得只数 `active`
- 空态与全归档态可区分

### 3.4 验收判据

| # | 判据 |
|---|---|
| A-1 | 构造 active + archived 各一个引用同一 Scenario 的 Workspace，`scenario.usage` 返回 2 条 |
| A-2 | 每条结果含 `status` 字段，值为 `active` / `archived` |
| A-3 | 归档 Workspace 不出现在结果外，也不被过滤 |
| A-4 | 前端影响提示展示归档项并可见其状态 |

## 四、P-UI-04 · 模板表单全空（已批准）

### 4.1 规则

1. 用户可以通过内置简历模板入口创建 Workspace
2. 模板表单**全空时仍允许创建 Workspace**
3. 全空表单**不得生成空白 Resume / Document**
4. 存在有效内容时才创建简历资料
5. 创建 Workspace 后，用户可在 Workspace 详情中继续补充资料

### 4.2 「有效内容」判定

至少一项字段非空且去空白后非空：个人经历、教育背景、项目经历、技能。
仅填写姓名/标题不算有效内容（不构成可检索的简历）。

### 4.3 验收判据

| # | 判据 |
|---|---|
| B-1 | 全空表单提交 → Workspace 创建成功，`documents` 无新增行 |
| B-2 | 仅一项字段有内容 → Workspace 创建成功，`documents` 新增 1 条 `kind=resume` |
| B-3 | 所有字段仅含空白字符 → 视同全空，不生成资料 |
| B-4 | 全空创建后，Workspace 详情资料区显示「暂无简历」，提供导入/模板补充入口 |
| B-5 | 失败时（Workspace 已建、资料生成失败）明确提示，不回滚 Workspace，提供重试 |

## 五、这三项在 Task 中的落点

| 裁定 | 归属 Ticket | 写入位置 |
|---|---|---|
| P-UI-02 | Ticket 32 的前置评估（或独立 Plan 任务） | Ticket 的「Plan 前置」段，不作为勾选项 |
| P-UI-03 | Ticket 32（`scenario.usage` + 影响提示） | Ticket 验收标准，判据 A-1～A-4 |
| P-UI-04 | Ticket 25（新建空间 + 模板表单） | Ticket 验收标准，判据 B-1～B-5 |

## 六、不在本记录内

- 索引是否新增的结论（P-UI-02 待 Plan 实测）
- `scenario.usage` 的 IPC 名称、引擎方法签名、返回 JSON 具体形状
- 模板表单的字段级 UI 布局与校验文案
- 任何代码、Schema、IPC 契约修改
- Ticket 文件本身（属于下一步 Plan 补票）
