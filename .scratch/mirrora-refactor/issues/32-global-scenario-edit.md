# 32: 全局场景编辑与影响范围预览

**What to build:** 编辑一个被多个空间引用的场景前，用户能看到它会影响到哪些空间（包括已归档的），编辑后历史会话不变。

**Blocked by:** 25 Workspace 详情页；27 session:start 扩参与会话快照固化

**Status:** done (2026-12-02)

**Plan 前置（不是勾选项）:** 在动手前先完成 P-UI-02 的技术评估——`scenario.usage` 的实际查询方式、Workspace 与 Scenario 的预期数据规模、`scenario_id` 是否需要索引、`list_sessions` 是否真需要按场景过滤、索引的查询收益与写入迁移成本、最终是否确需 Schema 变更。评估结论为「不需要索引」时必须明确记录，不留悬案。若确需新增索引，走 `/db-migration` 规范另立迁移，不在本片直接改 Schema。

- [x] 新增只读查询：给定场景 id，返回引用它的 Workspace 列表及必要信息
- [x] 查询结果包含 `active` 与 `archived` 两类空间，且每条带状态
- [x] 该查询只读，不得通过它修改 Workspace 或 Scenario
- [x] 全局场景编辑入口与 Workspace 内联的「切换场景」明确区分，不让人误以为在工作区内改私有配置
- [x] 进入编辑前展示影响范围：引用该场景的空间列表，按「使用中 / 已归档」标注，计数包含归档项
- [x] 无任何引用时给出明确空态，而不是看起来像加载失败
- [x] 编辑前需用户确认已知晓影响范围
- [x] 编辑成功后版本递增，仅刷新使用情况，不自动修改任何 Workspace 的绑定
- [x] 已创建会话的历史展示不受影响，仍读创建时快照
- [x] 验收判据 A-1：构造 active + archived 各一个引用同一场景的 Workspace，查询返回 2 条
- [x] 验收判据 A-2：每条结果含 `status` 字段，值为 `active` / `archived`
- [x] 验收判据 A-3：归档 Workspace 不被过滤，也不出现在结果之外
- [x] 验收判据 A-4：前端影响提示展示归档项并可见其状态
- [x] 场景「难度偏向」不在本片实现，也不提供貌似生效的选项；相关能力留待 Design 明确语义（DG-UI-01 / G-14）

**SPEC:** U-UI-06、U-UI-13、P-UI-02、P-UI-03、G-14、DG-UI-01、DG-UI-14、ADR-0017 决策 2
**非目标:** 不做场景模板市场；不自动迁移历史会话；不修改已批准 ADR；不在本片决定索引
**验证:** `npm run typecheck`；`npm test`；`npm run check:engine-contract`；`cd backend && ../.venv/bin/python -m pytest -q`；手工：两个空间（一 active 一 archived）引用同一场景，影响列表显示 2 条并带状态
**回滚:** `git revert` 本片；场景与空间绑定关系不受影响
**规模:** 2d，约 8 文件

## 完成记录（2026-12-02）

`npm run verify` 退出 0（typecheck / lint / 注释 ratchet / vitest 405 / 契约 31 方法 / build / pytest 覆盖率 86.57% / ruff）。

### Plan 前置：P-UI-02 技术评估（已完成，结论不新增索引）

完整记录见 `docs/records/p-ui-02-index-evaluation.md`。六项逐条回答：

| # | 结论 |
|---|---|
| E-1 查询方式 | 单表 `SELECT`，无 JOIN，无分页 |
| E-2 规模 | 实测取上界 200 场景 / 500 空间 |
| E-3 是否需要索引 | **不需要**：无索引 0.022 ms/次，有索引 0.004 ms/次，差 0.017 ms |
| E-4 `list_sessions` 按场景过滤 | **不需要**：全仓无调用场景 |
| E-5 收益 vs 成本 | 收益低于成本，成本含迁移 + 写入放大 + 长期维护 |
| E-6 Schema 变更 | **否**，本片无迁移文件 |

### 只读查询

`scenario.usage(scenarioId)` → `{ workspaces: [{id, name, status}] }`，按 `status, name` 排序。只读，无写入路径。

### 验收判据实测

```
A-1 返回条数: 2 (期望 2)
A-2 状态字段: [('在用空间','active'), ('归档空间','archived')]
A-3 归档未被过滤: True
只读校验: 绑定未变 = True
```

### 影响范围前置展示

`ScenarioEditDialog` 打开即调 `scenario:usage`，展示：

- 计数行「N 个空间（使用中 X · 已归档 Y）」——归档项计入
- 逐行列出空间名与状态，归档项标灰
- 两条说明：归档空间重新启用会读新配置；历史面试读创建时快照不受影响
- **必须勾选「我已了解上述影响范围」才能保存**

### 与 Workspace 内联「切换场景」的区分

空间详情里两个按钮文案不同：

| 按钮 | 文案 | 作用 |
|---|---|---|
| 切换场景 | 「切换场景」 | 只改这个空间绑定哪个场景 |
| 编辑场景 | 「编辑场景（影响全部空间）」 | 打开全局对话框，改动影响所有引用者 |

对话框首行还有一句加粗提示「这是在编辑**全局场景**，不是某个空间自己的配置」。

### 难度偏向（DG-UI-01 / G-14）

本轮不实现，对话框里也没有任何难度选项——不提供貌似生效的开关。

### 新增测试

| 文件 | 项数 |
|---|---|
| `backend/tests/test_workspace_handlers.py` | +5（A-1 两类都返回、只含本场景、空态、不存在报 NOT_FOUND、只读不改绑定） |
| `tests/unit/scenario-usage.test.ts` | 6（A-1～A-4 + 状态文案 + 空列表） |

