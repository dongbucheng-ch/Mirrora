# 36: `qa_hit` 快照：落库与覆盖统计

**What to build:** 一场面试结束后，报告里的「题库命中率」是这场面试当时的真实数字；题库文件之后被删或改，这份历史报告的数字不变。

**Blocked by:** 35 题库证据接线

**Status:** ready-for-agent

**Plan 前置（不是勾选项）:** 按裁决执行 `/db-migration`。列必须是**可空**的 `qa_hit INTEGER CHECK (qa_hit IN (0,1))`，不得用 `NOT NULL DEFAULT 0`——否则历史会话被一律标成「未命中」，报告显示 0%，违反 ADR-0031 边界 7。三态语义：`NULL`=无快照 / `0`=判定过未命中 / `1`=判定过命中。

- [ ] 新增迁移 `008_turn_qa_hit.sql`：只加一列，可空，带 CHECK；不重建 `turns`，不改已发布迁移
- [ ] 迁移不回填历史行：`turns` 行数不变、`qa_hit` 全为 `NULL`、`PRAGMA foreign_key_check` 无孤儿、`user_version` 递增、重复执行幂等
- [ ] 评分产生 `qaHit` 判定时，随 `session.save` 的 turn 一起写库，`0`/`1` 明确写入而非留空
- [ ] 未开评分的会话不写判定，`qa_hit` 保持 `NULL`；覆盖统计不得把 `NULL` 当作「未命中」
- [ ] 覆盖统计按主问题计：只统计 `followup_depth = 0` 的题，追问不参与分子分母
- [ ] 报告生成时读库中的 `qa_hit` 快照，不重新检索、不重算
- [ ] `NULL` 快照的会话在报告里显示 N/A 而不是 0%，与 ADR-0031 边界 7 一致
- [ ] 迁移验证用例进 `backend/tests/`，不依赖人工执行
- [ ] 与 Ticket 33 的覆盖统计接线对齐：本片提供数据，33 负责让它出现在报告里

**SPEC:** ADR-0033 决策 4、ADR-0031 边界 7/8、`docs/records/qa-material-design.md` §5.5
**非目标:** 不回填历史数据；不重算旧会话评分；不改 `turn_scores_v2` 结构；不改报告页布局（payload 结构与渲染留给 29/31）；不修双路检索
**验证:** `cd backend && ../.venv/bin/python -m pytest -q tests/test_migrate_008.py tests/test_session_store.py`；`npm test -- coverage`；`npm run check:engine-contract`；`npm run typecheck`；手工：跑一场命中题库的面试，查库确认 `qa_hit=1`；再跑一场未命中，确认 `qa_hit=0`
**回滚:** `git revert` 本片 + 保留迁移文件不回滚列（SQLite 删列需重建表）；回退后读取路径忽略该列，报告回到 N/A
**规模:** 1d，约 6 文件
