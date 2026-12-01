# 23: Workspace 后端修正：部分更新语义与删除依赖检查

**What to build:** 改工作区名称不会顺手清空它绑定的场景；删除一个已经有面试记录的工作区会被正确拦下，并告诉用户会连带删除什么。

**Blocked by:** None (can start immediately)

**Status:** done (2026-12-01)

- [x] `workspace.save` 区分「未提供 scenarioId」与「显式传 null」：前者不改变现有绑定，后者才解绑
- [x] 改名时同事务同步 mirror profile 的名称，避免两份名称不一致
- [x] 删除工作区的依赖检查覆盖 Session 与 Report，不只是资料与题库
- [x] 存在任何 Session（不区分 `created`/`preparing`/`asking`/`listening`/`transcribing`/`evaluating`/`finished`/`closed`/`interrupted`/`failed`）或任何 Report 时，默认删除返回 `CONFLICT`
- [x] `CONFLICT` 的 message 包含资料、会话、报告、评分的关联计数
- [x] `force=true` 时仍由后端独立执行级联，不依赖前端保证
- [x] 改名后场景绑定保留、mirror 名称一致，均有测试
- [x] 无关联时的正常删除行为不变
- [x] **评审补充**：归属判定同时接受 `workspace_id` 与历史数据的 `profile_id`（`sessions`/`documents` 在 `workspace_id` 为空时按 mirror profile 归属），否则旧数据会在删除时被静默级联
- [x] **评审补充**：`turn_scores`（v1 历史评分）与 `turn_scores_v2` 都计入评分依赖，不只新版

**SPEC:** G-18、G-24、U-UI-18、ADR-0017 决策 1、ADR-0017 Q49
**非目标:** 不改 Schema；不加索引；不改前端页面；不动 Session/Report 的级联外键
**验证:** `cd backend && ../.venv/bin/python -m pytest -q tests/test_workspace_handlers.py`；`npm run check:engine-contract`；`npm run typecheck`
**回滚:** `git revert` 本片；无 Schema 变更，回退无数据风险
**规模:** 1d，约 5 文件

## 完成记录（2026-12-01）

`npm run verify` 退出 0（typecheck / lint / 注释 ratchet / vitest 283 / 契约 29 方法 / build / pytest 覆盖率 85.90% / ruff）。

评审阶段发现并修掉两个原票未列的事实缺口，均已在上面补为勾选项：

1. **旧数据归属**：`003_session_planning.sql` 加了 `sessions.workspace_id`，但迁移只把 `documents`/`qa_items` 按 `profile_id` 回填，`sessions` 从未回填。只按 `workspace_id` 判定依赖时，历史会话在工作区删除时会被静默级联。现按 `workspace_id = ? OR (workspace_id IS NULL AND profile_id = ?)` 判定。
2. **历史评分**：只统计 `turn_scores_v2` 会让存量 v1 评分在提示里消失。现在两者相加。

**遗留（不属本票，记录备查）**：`doc.ingest` 从不写 `documents.workspace_id`（只写 `profile_id`），当前所有新导入资料都是 `workspace_id IS NULL`。本票的归属回退保证了删除检查仍然正确，但正向归属要在 Ticket 26 改 `doc` 契约时一并解决。
