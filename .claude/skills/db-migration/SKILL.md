---
name: db-migration
description: 在 Mirrora 里新增一个 SQLite 迁移。强制只新增文件、单文件单事务、先建表→加列→回填→索引→提交前验证、不重建旧表。当用户要求新增表、加列、建索引、回填历史数据时使用。
---

# /db-migration

SQLite 只由 Python 读写（`AGENTS.md:156`）。迁移文件只新增、不改已发布文件（`backend/app/store/migrate.py:13` 的正则）。

权威来源：`docs/decisions/` > `AGENTS.md`。执行策略见 `docs/records/2.1-plan-decisions.md` Q38/Q39/Q53/Q57。

## 输入

- 迁移目的与目标规格条目
- 涉及的表/列/索引清单
- 回滚方式（只增迁移时通常是「删新增文件 + 回滚版本号」）

## 步骤

### 1. 确认迁移编号与命名

- 文件名必须匹配 `^\d{3}_.+\.sql$`，编号接现有最大值（当前 `001_init.sql`）。
- 一个迁移只做一件事域（workspace/scenario、planning、rag、report 等）。

### 2. 语句顺序（固定）

1. `CREATE TABLE` / `CREATE VIRTUAL TABLE`（新表先建，供外键引用）
2. `ALTER TABLE ... ADD COLUMN`（可空增量列）
3. 回填：`UPDATE ... WHERE 新列 IS NULL`，只处理空值，不覆盖已有值
4. `CREATE INDEX` / `UNIQUE`
5. 验证

### 3. 硬约束

- 每个迁移文件单事务；任一步失败整体回滚（`migrate.py` 已用 BEGIN/COMMIT）。
- 不重建旧表；SQLite 无法安全 ALTER 时先报告最小替代方案。
- 外键行为按 Q44：级联只用于显式 force 删除，默认删除由应用层返回 `CONFLICT`。
- 历史数据只读兼容：不得改写旧值（如旧评分、旧 `aborted`）。

### 4. 提交前验证（写进测试）

- 源/目标记录数量一致
- 目标列无意外空值
- 无孤儿外键 + `PRAGMA foreign_key_check`
- `PRAGMA user_version` 递增
- 重复执行幂等

验证 SQL 放 `backend/tests/`，不依赖人工执行。

### 5. 验证命令

```bash
cd backend && ../.venv/bin/python -m pytest -q
npm run test:py:cov
npm run lint:py
npm run lint:comments
```

### 6. 失败处理

- 迁移失败：修 SQL 后重跑；不得跳过验证。
- 需要改已发布迁移：停止，报告并等裁定。
- 回填冲突：先查明同 ID 数据差异，不得用 `INSERT OR IGNORE` 掩盖。

## 输出

- 迁移文件名、语句摘要、回填范围、验证结果。
- 不改业务查询代码（那是另一片）。
- 不自行 commit / push / merge。
