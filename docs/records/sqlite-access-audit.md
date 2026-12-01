# SQLite 数据访问现状审计

- 日期：2026-12-01
- 性质：**只读审计**。未修改任何代码、Schema、依赖或 Ticket。
- 依据：当前仓库代码、依赖清单、Schema 文件、实际调用链；不沿用历史判断。
- 运行环境：Node `^24`（CI）／Electron `^44.7.2`；Python 3.11.15；SQLite 3.50.4（`sqlite3` 模块 2.6.0）。

## 一、技术栈识别

### 1.1 依赖

| 类别 | 事实 | 证据 |
|---|---|---|
| ORM | **不存在** | `package.json` 无 Prisma/TypeORM/Sequelize/Drizzle；`backend/pyproject.toml` 无 SQLAlchemy/Peewee/Tortoise |
| Query Builder | **不存在** | 同上；`node_modules` 依赖里无 knex/kysely/drizzle |
| SQLite 驱动（Python） | **标准库 `sqlite3`** | `backend/app/store/connection.py:4` `import sqlite3`；无 aiosqlite/pysqlite3 等替代 |
| SQLite 驱动（Node） | **不存在** | `src/**` 全仓无 `sqlite`/`better-sqlite3`/`Database(` 引用（grep 结果为空） |
| 迁移工具 | **自研** | `backend/app/store/migrate.py`，正则 `^(\d{3})_.+\.sql$`，`PRAGMA user_version` 记账 |
| Repository / DAO | **存在（Python 侧，命名 `repository_*.py`）** | 5 个文件：intent/profile/report/session/workspace，加上 `ingest/repository.py`、`retrieval/repository.py` |

> 结论：本项目是**单语言（Python）原生 SQLite 访问**，Node 侧完全不碰数据库。Repository 是手写的薄封装，不是 ORM，也不具备 ORM 的映射/关联/惰性加载能力。

### 1.2 版本与能力

- SQLite 3.50.4，`PRAGMA compile_options` 支持 FTS5（ticket 14 拟用）。
- 连接由 `sqlite3.connect(path, timeout=5.0, isolation_level=None)` 创建，显式 `BEGIN`/`COMMIT`。
- 三个 PRAGMA 固定开启：`foreign_keys=ON`、`journal_mode=WAL`、`busy_timeout=5000`。

## 二、数据库访问全景

| 模块 | 数据库文件 | 驱动 | 访问方式 | 主要操作 | 事务方式 |
|---|---|---|---|---|---|
| `backend/app/store/*` | `userData/mirora.db` | `sqlite3` | repository → service → handler | profile/workspace/scenario/session/intent/report 的 CRUD | service 层显式 `BEGIN`/`COMMIT`，失败 `ROLLBACK` |
| `backend/app/ingest/*` | 同上 | `sqlite3` | repository → service → handler | documents/chunks 写入、切片、分词统计 | `ingest/service.py:131-151` 显式事务 |
| `backend/app/retrieval/*` | 同上 | `sqlite3` | repository → service → handler | chunks 读取、BM25 打分 | 只读，无事务 |
| `backend/app/store/migrate.py` | 同上 | `sqlite3` | 直接执行 SQL 文件 | 建表、加列、回填 | 每迁移文件一个事务 |
| `backend/app/store/introspect.py` | 同上 | `sqlite3` | 直接 `sqlite_master` 查询 | 表名/索引名/完整性检查 | 无返回值，无事务 |
| **Node / Electron Main** | — | — | **不访问** | — | — |
| `resources/tts-local/main.py` | — | — | **不访问** | — | — |
| `resources/asr-local` | — | — | **不访问** | — | — |

### 2.1 调用链（实际追踪）

```
Renderer → window.api → IPC (src/main/ipc/*.ts) → engine.call('xxx.yyy', {dbPath, ...})
  → stdio → backend/app/__main__.py:47-58 单线程 for line in sys.stdin → dispatch()
  → protocol.py:81-133 → @method 注册的 handler → service → repository → sqlite3
```

关键事实：**引擎是单线程顺序处理**（`__main__.py:47` 是一个同步 `for` 循环，无线程池），因此同一时刻只有一个请求在写库。`ingest` 的长任务通过 `emit_progress` 推事件，但仍然在同一个循环里阻塞执行。

## 三、Main / Python 数据访问边界

| 问题 | 结论 | 证据 |
|---|---|---|
| Main 是否直接访问 SQLite | **否** | `src/**` 无任何 SQLite 依赖或 SQL |
| Python 是否直接访问 SQLite | **是，且是唯一访问方** | 20 个 Python 文件引用 `sqlite3`/`connect(` |
| 是否访问同一个数据库文件 | **是** | `src/main/engine/paths.ts` 生成 `userData/mirora.db`，每次调用以 `dbPath` 参数传入 |
| 是否存在跨进程并发读写 | **否** | 只有 Python 一个进程写库；Node 从不持有连接 |
| 是否存在多个连接实例 | **是** | 每个请求独立 `connect()`/`close()`，无连接池 |
| 是否有统一入口 | **部分** | 连接统一走 `store/connection.py:connect()`；但 SQL 执行点分散在 7 个 repository 与 3 个越界位置 |
| 业务模块是否直接拼 SQL | **有，3 处越界** | 见 §五 P-01 |
| 是否存在重复 CRUD/映射 | **是** | 见 §五 P-02、P-03 |
| 是否越模块边界 | **有** | `retrieval/handlers_text.py` 在 handler 里直接查库（违反 README 分层约定） |

## 四、Schema 与迁移

### 4.1 规模

| 迁移 | 表数 | CHECK | 外键 | UNIQUE |
|---|---|---|---|---|
| `001_init.sql` | 9 | 6 | 9 | 2 |
| `002_workspace_scenario.sql` | 2 新表 + 2 加列 | 1 | 3 | 1 |
| `003_session_planning.sql` | 2 新表 + 15 加列 | 6 | 7 | 2 |
| `005_report_projection.sql` | 6 加列 | 2 | 0 | 0 |

（`004_rag_fts.sql` 尚未创建，属 ticket 14。）

### 4.2 依赖的 SQLite 特性

- **WAL 模式**：并发读不阻塞写（`connection.py:27`）。
- **`PRAGMA user_version`**：迁移版本记账（`migrate.py:27-29,86`）。
- **CHECK 约束**：枚举合法性，共 15 处。
- **外键级联**：`ON DELETE CASCADE` / `SET NULL`，共 19 处。
- **JSON 存储于 TEXT**：`term_freqs`、`tags`、`question_sources`、`evidence`、`dims`、`config_json`、`constraints_json`、`payload` —— 共 8 类字段，读写时由 Python `json.dumps/loads` 手动转换。
- **FTS5 虚表**（计划中，ticket 14）：ORM 通常不支持虚表 DDL。
- **`INSERT ... ON CONFLICT ... DO UPDATE`**：`repository_session.py`、`repository_report.py`、`repository_intent.py` 均使用 upsert。

### 4.3 迁移机制

- 文件名正则 `^(\d{3})_.+\.sql$`，版本号唯一且递增（`migrate.py:13,34-38`）。
- 每个迁移文件一个事务，失败 `ROLLBACK`（`migrate.py:80-100`）。
- 只增不改：已发布迁移不可修改。
- **无 down migration**：回滚依赖 `git revert` + 数据库保留新列。

## 五、现有问题（带证据）

| 编号 | 问题 | 证据 | 影响 |
|---|---|---|---|
| **P-01** | SQL 越出 repository | `service_workspace.py:68`（`INSERT OR IGNORE INTO profiles`）、`service_report.py:22`（`SELECT id FROM sessions`）、`retrieval/handlers_text.py:25,50`（handler 内查库） | 分层约定失效；修改表结构需跨层查找调用点 |
| **P-02** | 行→字典映射重复 | 7 个 `_dict`/`_row` 函数分散在 4 个 service 文件 | 加字段要改多处；命名风格（camelCase↔snake_case）无统一规则 |
| **P-03** | 事务样板重复 | 4 处 `BEGIN/COMMIT/ROLLBACK` 手写，`service_session.py:100` 与 `service_intent.py:65` 的 ROLLBACK **无 `in_tx` 守卫**（我已在 `service_report.py` 修过同类问题） | 异常路径可能再次抛 `cannot rollback - no transaction is active` |
| **P-04** | 无类型标注的查询结果 | 全部 `sqlite3.Row` 直接 `.fetchall()`，无 TypedDict/dataclass | 字段名拼错在运行时才暴露；IDE 无补全 |
| **P-05** | 双路径 upsert 写法不一 | `ON CONFLICT DO UPDATE`（session/report/intent）与 `INSERT OR IGNORE`（workspace 镜像）并存 | 语义差异（覆盖 vs 忽略）无文档说明 |
| **P-06** | 迁移无 down | `migrate.py` 只做 apply | 回滚靠 git，数据库新列不可逆 |
| **P-07** | 连接无池 | 每请求 `connect()`/`close()` | 当前单线程下无问题；若未来并发化需重评 |
| **P-08** | 无 schema 类型生成 | TS 侧类型手写（`src/shared/engine.ts`），与 Python 表结构无自动校验 | 双侧可漂移，只靠测试与 code review |

## 六、测试现状

- 10 个测试文件触及数据库，统一用 `tmp_path` 建临时库（84 处引用）。
- 模式：`connect(tmp_path/…)` → `migrate(conn)` → 直接 `conn.execute` 造数据 → `dispatch()` 走真实 handler。
- **测试直接写 SQL 造数据**，不走 repository —— 这是当前唯一绕过分层的允许场景。
- 无 fixture 复用的 db 工厂；每个测试文件自己写 `@pytest.fixture def db`。
