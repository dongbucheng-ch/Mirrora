# 36: `qa_hit` 快照：落库与覆盖统计

**What to build:** 一场面试结束后，报告里的「题库命中率」是这场面试当时的真实数字；题库文件之后被删或改，这份历史报告的数字不变。

**Blocked by:** 35 题库证据接线

**Status:** done (2026-12-02)

**Plan 前置（不是勾选项）:** 按裁决执行 `/db-migration`。列必须是**可空**的 `qa_hit INTEGER CHECK (qa_hit IN (0,1))`，不得用 `NOT NULL DEFAULT 0`——否则历史会话被一律标成「未命中」，报告显示 0%，违反 ADR-0031 边界 7。三态语义：`NULL`=无快照 / `0`=判定过未命中 / `1`=判定过命中。

- [x] 新增迁移 `008_turn_qa_hit.sql`：只加一列，可空，带 CHECK；不重建 `turns`，不改已发布迁移
- [x] 迁移不回填历史行：`turns` 行数不变、`qa_hit` 全为 `NULL`、`PRAGMA foreign_key_check` 无孤儿、`user_version` 递增、重复执行幂等
- [x] 评分产生 `qaHit` 判定时，随 `session.save` 的 turn 一起写库，`0`/`1` 明确写入而非留空
- [x] 未开评分的会话不写判定，`qa_hit` 保持 `NULL`；覆盖统计不得把 `NULL` 当作「未命中」
- [x] 覆盖统计按主问题计：只统计 `followup_depth = 0` 的题，追问不参与分子分母
- [x] 报告生成时读库中的 `qa_hit` 快照，不重新检索、不重算
- [x] `NULL` 快照的会话在报告里显示 N/A 而不是 0%，与 ADR-0031 边界 7 一致
- [x] 迁移验证用例进 `backend/tests/`，不依赖人工执行
- [x] 与 Ticket 33 的覆盖统计接线对齐：本片提供数据，33 负责让它出现在报告里

**SPEC:** ADR-0033 决策 4、ADR-0031 边界 7/8、`docs/records/qa-material-design.md` §5.5
**非目标:** 不回填历史数据；不重算旧会话评分；不改 `turn_scores_v2` 结构；不改报告页布局（payload 结构与渲染留给 29/31）；不修双路检索
**验证:** `cd backend && ../.venv/bin/python -m pytest -q tests/test_migrate_008.py tests/test_session_store.py`；`npm test -- coverage`；`npm run check:engine-contract`；`npm run typecheck`；手工：跑一场命中题库的面试，查库确认 `qa_hit=1`；再跑一场未命中，确认 `qa_hit=0`
**回滚:** `git revert` 本片 + 保留迁移文件不回滚列（SQLite 删列需重建表）；回退后读取路径忽略该列，报告回到 N/A
**规模:** 1d，约 6 文件

## 完成记录（2026-12-02）

`npm run verify` 退出 0（typecheck / lint / 注释 ratchet / vitest 392 / 契约 30 方法 / build / pytest 覆盖率 86.49% / ruff）。

### 迁移（按 `/db-migration`）

```sql
ALTER TABLE turns ADD COLUMN qa_hit INTEGER CHECK (qa_hit IN (0,1));
```

`008_turn_qa_hit.sql`：只加一列、可空、带 CHECK、不重建表、不回填。`user_version` 7 → 8。

**列可空是刻意的**，不是随手写的。`NOT NULL DEFAULT 0` 会把历史会话一律标成「未命中」，报告随即显示 0%，违反 ADR-0031 边界 7。可空才有三态。

### 三态探针

```
db rows: t1 qa_hit=1 | t2 qa_hit=0 | t3(followup_depth=1) qa_hit=1 | t4 qa_hit=NULL
main=3 judged=2 hits=1 -> qaCoverage=0.50
```

- `1` = 判定过、命中题库
- `0` = 判定过、未命中
- `NULL` = 没判定过（未开评分，或历史会话）
- 追问（`followup_depth=1`）虽然有 `qa_hit`，但**不参与分子分母**

### 写入与读取

| 环节 | 行为 |
|---|---|
| 评分完成，落 `TurnScore.qaHit` | 内存里已有 |
| `session.save` | `snapshotQaHit()` 从 `snap.scores` 取，随 turn 一起写；未评分返回 `null` |
| 报告生成 | `session.get` 读回 `turns[].qaHit`，交给 `qaStatsFromPersisted()` |
| 覆盖统计 | `computeCoverage(intents, qaStats)` 按主问题算 |

报告侧**不重新检索、不重算**——题库文件之后被删或改，历史报告的数字不变。

### 新增测试

| 文件 | 项数 |
|---|---|
| `backend/tests/test_migrate_008.py` | 6（版本、列存在且可空、CHECK 拒绝 2、历史行为 NULL、幂等、无孤儿外键） |
| `backend/tests/test_session_store.py` | +2（`1`/`0` 往返、`null` 保持） |
| `tests/unit/qa-hit-snapshot.test.ts` | 5（只算主问题、忽略追问、缺失不算未命中、无判定返回 null、比例正确） |

### 顺带

schema 版本从 7 升到 8，5 个测试文件里的硬编码断言同步更新（`test_db.py` 的 `SCHEMA_VERSION`、`test_migrate_002/003/005/006`、`test_smoke_flow.py`）。

