# 32: 全局场景编辑与影响范围预览

**What to build:** 编辑一个被多个空间引用的场景前，用户能看到它会影响到哪些空间（包括已归档的），编辑后历史会话不变。

**Blocked by:** 25 Workspace 详情页；27 session:start 扩参与会话快照固化

**Status:** ready-for-agent

**Plan 前置（不是勾选项）:** 在动手前先完成 P-UI-02 的技术评估——`scenario.usage` 的实际查询方式、Workspace 与 Scenario 的预期数据规模、`scenario_id` 是否需要索引、`list_sessions` 是否真需要按场景过滤、索引的查询收益与写入迁移成本、最终是否确需 Schema 变更。评估结论为「不需要索引」时必须明确记录，不留悬案。若确需新增索引，走 `/db-migration` 规范另立迁移，不在本片直接改 Schema。

- [ ] 新增只读查询：给定场景 id，返回引用它的 Workspace 列表及必要信息
- [ ] 查询结果包含 `active` 与 `archived` 两类空间，且每条带状态
- [ ] 该查询只读，不得通过它修改 Workspace 或 Scenario
- [ ] 全局场景编辑入口与 Workspace 内联的「切换场景」明确区分，不让人误以为在工作区内改私有配置
- [ ] 进入编辑前展示影响范围：引用该场景的空间列表，按「使用中 / 已归档」标注，计数包含归档项
- [ ] 无任何引用时给出明确空态，而不是看起来像加载失败
- [ ] 编辑前需用户确认已知晓影响范围
- [ ] 编辑成功后版本递增，仅刷新使用情况，不自动修改任何 Workspace 的绑定
- [ ] 已创建会话的历史展示不受影响，仍读创建时快照
- [ ] 验收判据 A-1：构造 active + archived 各一个引用同一场景的 Workspace，查询返回 2 条
- [ ] 验收判据 A-2：每条结果含 `status` 字段，值为 `active` / `archived`
- [ ] 验收判据 A-3：归档 Workspace 不被过滤，也不出现在结果之外
- [ ] 验收判据 A-4：前端影响提示展示归档项并可见其状态
- [ ] 场景「难度偏向」不在本片实现，也不提供貌似生效的选项；相关能力留待 Design 明确语义（DG-UI-01 / G-14）

**SPEC:** U-UI-06、U-UI-13、P-UI-02、P-UI-03、G-14、DG-UI-01、DG-UI-14、ADR-0017 决策 2
**非目标:** 不做场景模板市场；不自动迁移历史会话；不修改已批准 ADR；不在本片决定索引
**验证:** `npm run typecheck`；`npm test`；`npm run check:engine-contract`；`cd backend && ../.venv/bin/python -m pytest -q`；手工：两个空间（一 active 一 archived）引用同一场景，影响列表显示 2 条并带状态
**回滚:** `git revert` 本片；场景与空间绑定关系不受影响
**规模:** 2d，约 8 文件
