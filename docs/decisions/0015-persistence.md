# ADR-0015 · 持久化：SQLite 归属、迁移与连接模式

- 状态：已采纳
- 日期：2026-11-30
- 代码：`backend/app/store/{connection,migrate,__init__}.py`、`backend/app/store/schema/`

## 决策

### D1 SQLite 只由 Python 读写

Node 不引入 `better-sqlite3` 之类写入方案。每个请求独立 `connect()` / `close()`，
事务显式 `BEGIN` / `COMMIT`（`isolation_level=None` 即自动提交模式，便于迁移精确包住
「整个文件 + 更新 `user_version`」）。

### D2 迁移文件名正则 `^(\d{3})_.+\.sql$`

文件名不合规或版本号重复直接报错，不静默跳过——避免「加了迁移却没生效」。

### D3 不能用 `executescript()`

它会先隐式 COMMIT 当前事务，出错时 ROLLBACK 报 "no transaction is active"，库停在半迁移
状态。改为手动拆语句，全程同一事务。

### D4 `user_version` 只能拼接

`PRAGMA user_version` 不接受参数绑定；版本号来自文件名正则，安全。

### D5 锁冲突交给上层重试

`database is locked` → `DbLocked`（可重试）。重试节奏 50 / 150 / 400 ms，Node 侧保持一致。

### D6 `store/` 是门面包

原先集中在 `app/db.py` 的三类职责现拆为 `connection` / `migrate` / `introspect`，
`__init__` re-export 常用符号，外部一律 `from app.store import ...`。**不存在 `app.db`**，
不要再建同名转发层。

### D7 时间戳

全项目统一 ISO8601 带本地时区（`2026-11-26T16:03:32+08:00`），肉眼可读且跨时区无歧义。

## 后果

- 迁移文件只能新增，已发布文件禁止修改。
- 见 `docs/issues/0009`（`MIGRATIONS_DIR` 兼容别名无移除计划）。
