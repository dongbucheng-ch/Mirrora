# SQLite 数据访问方案比较与裁定建议

- 日期：2026-12-01
- 性质：**已裁定并部分实施（2026-12-01）**。用户裁定：不引入 ORM；采纳 B+D-1；P-01～P-04、P-08 已修复。
- 事实依据：`docs/records/sqlite-access-audit.md`

## 一、方案比较

### A：继续使用原生 SQL（现状）

| 维度 | 评价 |
|---|---|
| 优点 | 零依赖；SQLite 全部特有能力（FTS5 虚表、`ON CONFLICT`、`PRAGMA user_version`）直接可用；性能可预期；与现有迁移体系天然契合 |
| 缺点 | 分层靠自觉（已出现 P-01 三处越界）；映射与事务样板重复（P-02/P-03）；查询结果无类型（P-04） |
| 维护成本 | 低（依赖）／中（一致性） |
| 测试难度 | 低：临时库 + 真实 handler，已跑通 194 用例 |
| 事务管理 | 手写，样板重复，已有 2 处缺守卫（P-03） |
| 规模适配 | 9 张表、约 2200 行 Python，**原生 SQL 完全够用** |

### B：原生 SQL + Repository / DAO（现状的规范化版本）

| 维度 | 评价 |
|---|---|
| 优点 | 保留 A 的全部能力；把 SQL 收敛到单一层；映射与事务可抽成公共小工具；可加类型标注提升可读性 |
| 缺点 | 多一层间接；若抽象过度会变成「手写 ORM」 |
| SQL 位置 | repository 层，一个领域一个文件 |
| 映射归属 | repository 返回 `sqlite3.Row`；service 负责 Row→领域 dict（现状已如此，只是分散） |
| 事务归属 | service 层持有连接与事务；repository 只收 `conn` 参数，不开事务 |
| Unit of Work | **不需要**。单请求单连接、单线程处理，事务边界就是「一次 handler 调用」 |
| 统一接口 | **不需要**跨语言接口，但需要**单语言内的最小约定**（见 §三） |
| 过度抽象风险 | 若引入泛型 `BaseRepository[T]`、自动映射、关系加载，就会重造成 ORM —— 明确禁止 |
| TS/Python 是否分别建 | **只有 Python 需要**。Node 侧零数据库访问，建 TS Repository 是无对象的抽象 |

### C：引入 ORM

| 维度 | 评价 |
|---|---|
| 候选（Python） | SQLAlchemy / Peewee / Tortoise-ORM |
| 支持 SQLite | 都支持 |
| 支持 FTS5 虚表 | **弱**。SQLAlchemy 需手写 `text()` DDL 或自定义构造器；Peewee 需裸 SQL；等于把最关键的检索能力置于 ORM 之外 |
| 支持现有 upsert | SQLAlchemy 的 `on_conflict_do_update` 可用但引入方言依赖；Peewee 需 `on_conflict` 扩展 |
| 影响现有迁移 | **需要重写**。现有 4 个迁移是手写 SQL，ORM 的 metadata 无法表达「加列 + 回填 + CHECK」这类历史迁移 |
| 增量迁移 | Alembic 可行，但与 `PRAGMA user_version` 体系冲突，需整体替换 |
| 依赖成本 | SQLAlchemy ≈ 7MB + 编译期开销；Peewee ≈ 1MB |
| 双语言架构 | Node 侧无 ORM 需求；强行统一只会得到「Python 一套 ORM + Node 零 ORM」的不对称 |
| 是否减少 SQL 代码量 | 会减少约 40 行，但增加 ORM 配置、模型定义、迁移适配，净增代码 |
| 是否适合本项目 | **不适合**。核心能力（FTS5、jieba 预分词、证据校验纯函数、JSON 字段）都在 ORM 的舒适区之外 |

### D：其他必要方案

**D-1：Repository + 轻量查询工具（推荐组合）**

在 B 的基础上，只加两件「不做抽象」的小工具：

1. `store/db.py` 的 `transaction(conn)` 上下文管理器 —— 消除 4 处手写 `BEGIN/COMMIT/ROLLBACK` 与 P-03 的守卫缺失。
2. `store/rows.py` 的 `to_camel(row)` —— 统一 Row→camelCase dict 的转换，消除 P-02 的 7 份重复。

这两件都是**函数级**工具，不引入基类、不做自动映射、不接管连接。

**D-2：类型标注（可选，低优先）**

给 repository 的返回值加 `TypedDict`，让 `row["session_id"]` 在类型检查时可见。成本低，收益中等，可延后。

## 二、方案对比结论

| 方案 | 解决 P-01 | 解决 P-02 | 解决 P-03 | 保留 FTS5 | 保留迁移体系 | 引入依赖 | 净代码量 |
|---|---|---|---|---|---|---|---|
| A 现状 | ✗ | ✗ | ✗ | ✓ | ✓ | 无 | 0 |
| **B+D-1（推荐）** | ✓ | ✓ | ✓ | ✓ | ✓ | 无 | −约 60 行 |
| C ORM | 部分 | ✓ | ✓ | ✗（需裸 SQL 绕过） | ✗（需替换 Alembic） | +1 大依赖 | +约 200 行 |

## 三、DB-01 ～ DB-12 裁定建议（全部 PROPOSED）

| 编号 | 裁定问题 | 建议 | 理由 | 不采用其他方案的理由 | 边界 | 对现有代码影响 | 对 Ticket 影响 |
|---|---|---|---|---|---|---|---|
| **DB-01** | 是否引入 ORM | **不引入** | 核心依赖 FTS5 虚表、JSON 字段、手写迁移，均在 ORM 舒适区外；9 张表规模不需要 | SQLAlchemy 需裸 SQL 绕过 FTS5，并替换迁移体系，净增复杂度 | 若未来表数 >30 或出现多对多关系密集的领域，再评估 | 无 | 无 |
| **DB-02** | 是否统一 Repository | **统一，但只限 Python** | 现状已有 7 个 repository 文件，只是不彻底 | 不统一则 P-01 会继续扩散 | 每个领域一个 `repository_<domain>.py` | 需把 4 处越界 SQL 移入 repository | 无新增片，可在 13/14 实施时顺带 |
| **DB-03** | TS/Python 是否分别建 | **只建 Python** | Node 侧零数据库访问，建 TS 层是没有消费者的抽象 | 建 TS 层会诱导未来在 Node 写 SQL，违反架构红线 | Node 永远只通过 `engine.call` 间接访问 | 无 | 无 |
| **DB-04** | SQL 放哪里 | **`repository_*.py`；`migrate.py` 与 `introspect.py` 例外** | 迁移与自检本质是 schema 操作，不属于领域 CRUD | 强行把迁移 SQL 塞进 repository 会让领域文件承载非领域逻辑 | handler/service **零 SQL** | P-01 三处需迁移 | 13/14 新增代码须遵守 |
| **DB-05** | 事务谁负责 | **service 层，用 `transaction(conn)` 上下文管理器** | 现状 service 已持有连接与事务，只是手写且缺守卫 | 让 repository 开事务会让跨表事务拆碎 | repository 只接收 `conn`，不 `BEGIN` | 4 处样板收敛为 `with transaction(conn):` | 11 已落，13/14 沿用 |
| **DB-06** | 连接生命周期 | **每请求 `connect()`/`close()`，不加连接池** | 引擎单线程顺序处理（`__main__.py:47`），无并发争用 | 连接池在单线程下无收益，且引入跨请求状态泄漏风险 | 若引擎未来多线程化，需重评 | 无 | 无 |
| **DB-07** | 业务模块能否直接 SQL | **不能**（handler/service 零 SQL） | 现状已违反 3 处，分层约定失效 | 允许直连会让表结构变更不可追踪 | 测试造数据例外，见 DB-10 | 需修 P-01 | 新增代码须遵守 |
| **DB-08** | 数据映射 | **repository 返回 `sqlite3.Row`；service 用 `to_camel(row)` 转 dict；不做自动映射** | 7 份重复的 `_dict` 可收敛为一个函数 | 自动映射（反射列名）在 SQLite 下易受别名/join 影响 | 复杂 join 可显式别名后再转 | 减少约 40 行 | 无 |
| **DB-09** | 迁移规范 | **沿用现状**：`NNN_slug.sql`、只增不改、单文件单事务、提交前验证 | 现有 4 个迁移已验证可行 | 引入 Alembic 会推翻已跑通的机制 | 无 down migration，回滚靠 git | 无 | 13/14 新增迁移须遵守 |
| **DB-10** | 测试规范 | **沿用现状**：`tmp_path` 临时库 + `migrate()` + 真实 handler；测试可直接写 SQL 造数据 | 194 用例已验证此模式 | 引入 fixture 工厂会隐藏表结构变化 | 生产代码不得效仿测试的直连 | 无 | 无 |
| **DB-11** | Main/Python 并发读写 | **现状无并发**：只有 Python 写；引擎单线程顺序处理；WAL 提供读不阻塞写 | 架构上 Node 从不持有连接 | 若未来引入后台写线程，需加 `busy_timeout` 重试 | 写操作仍须在服务层事务内 | 无 | 无 |
| **DB-12** | Schema 变更安全 | **迁移只增不改 + 提交前验证（数量/空值/孤儿/`foreign_key_check`/`user_version`）+ 覆盖率门禁** | 现有 4 个迁移均按此执行 | 无 | Plan 中新迁移必须自带验证测试 | 无 | 13/14 沿用 |

## 四、推荐的数据访问架构

```
IPC handler (src/main/ipc/*)  ← 无 SQL，只转发
        │ stdio
        ▼
Python @method handler        ← 参数校验 + 组装 camelCase 响应，零 SQL
        ▼
service                       ← 编排 + 事务（with transaction(conn)）+ Row→dict
        ▼
repository_<domain>           ← 唯一 SQL 出口，只收 conn，不开事务
        ▼
sqlite3（connection.py 统一 PRAGMA）
```

迁移与自检单独成路：`migrate.py` / `introspect.py` 直接执行 schema SQL，不属于领域 CRUD。

## 五、规范草案（12 条）

1. **分层**：handler（校验）→ service（编排+事务）→ repository（SQL）。handler 与 service 中不得出现 `SELECT/INSERT/UPDATE/DELETE`。
2. **Repository 职责**：一个领域一个文件；只暴露语义方法（`upsert_session`、`list_intents`），不暴露「执行任意 SQL」。
3. **SQL 组织**：多行 SQL 用三引号常量；动态拼接只允许「占位符个数」这类结构拼接，不允许拼值。
4. **参数绑定**：一律 `?` 占位符 + 元组/字典传参。禁止 f-string 拼值。现有 `repository_session.py:113` 的 `IN ({marks})` 属「结构拼接」，可保留但需注释说明。**（当前代码注释被禁用，故改为在 ADR 中记录）**
5. **事务**：service 用 `with transaction(conn):`；异常自动 `ROLLBACK`；只为 `in_tx` 时回滚。
6. **连接生命周期**：每请求 `connect()` → `try/finally: close()`；不缓存连接；不建池。
7. **错误处理**：repository 不抛业务异常，按 `rowcount` 返回值由 service 判断并抛 `NotFound`/`Conflict`/`BadParams`。
8. **数据映射**：repository 返回 `sqlite3.Row`；service 用 `to_camel(row)`；JSON 字段在 service 层 `json.loads`，不让 repository 感知 JSON 语义。
9. **迁移**：`NNN_slug.sql`；只增不改；单文件单事务；每个迁移配一个 `test_migrate_NNN.py`，覆盖数量/空值/孤儿/FK/版本。
10. **测试**：`tmp_path` 临时库；`migrate()` 后直接造数据；断言走真实 handler；不 mock sqlite。
11. **并发**：当前单写者单线程；保留 WAL；若未来多线程，写路径必须带 `busy_timeout` 重试并在 service 层串行化。
12. **历史兼容**：新列可空；历史行不因迁移被改写；旧评分表、旧 `aborted` 状态保持原值。

## 六、Ticket 影响分析

| Ticket | 状态 | 影响 | 说明 |
|---|---|---|---|
| 02 Workspace/Scenario | 已完成 | **无** | 建表符合 DB-09；唯一越界是 `service_workspace.py:68` 的 profiles 镜像 INSERT（P-01），建议后续收敛 |
| 04 会话持久化 | 已完成 | **无** | 事务样板可改为 `transaction()`，属优化非必须 |
| 05 会话列表 | 未开始 | **需遵守** | 查询走 `session.list`，不要新增直连 SQL |
| 06 生命周期 | 已完成 | 无 | 不涉及 SQL |
| 09 意图状态机 | 已完成 | 无 | repository 分层正确 |
| 10 场景化评分 | 已完成 | 无 | 不涉及 SQL |
| 11 报告存储 | 已完成 | **一处可优化** | `service_report.py:22` 的 `SELECT id FROM sessions` 属越界，建议移入 repository |
| 13 Markdown 解析 | 未开始 | **需遵守** | 新增 chunk 写入必须在 `ingest/repository.py` |
| 14 FTS5 | 未开始 | **强约束** | 虚表 DDL 只能写在迁移；查询必须在 `rag/` 或 `retrieval/repository.py`；这正是不引入 ORM 的核心理由 |
| 19 历史兼容 | 未开始 | **需遵守** | 只读兼容路径不得引入 UPDATE |

**结论：无 Ticket 需要修改文件边界。** 仅 11 已完成的一片有一处越界可择机收敛；13/14 尚未开始，遵守规范无额外成本。

## 七、实施顺序建议（若获批准）

1. **P0（0.5d）**：新增 `store/transaction.py` 与 `store/rows.py`；把 4 处手写事务改为上下文管理器；把 7 个 `_dict` 收敛为 `to_camel`。
2. **P1（0.5d）**：把 3 处越界 SQL 移入对应 repository（`service_workspace.py:68`、`service_report.py:22`、`retrieval/handlers_text.py:25,50`）。
3. **P2（可选）**：给 repository 返回值加 `TypedDict`。
4. 顺序理由：P0 是纯机械替换，无行为变化，可先跑通；P1 才动调用链。

## 八、尚未解决的问题

| 编号 | 问题 | 需要谁定 |
|---|---|---|
| Q-1 | 是否采纳 B+D-1 而非 A（维持现状） | 用户 |
| Q-2 | P0/P1 是否作为独立切片插入 13 之前，还是并入 13/14 | 用户 |
| Q-3 | `IN (?,?,…)` 这类结构拼接是否允许（需在 ADR 记录而非代码注释） | 用户 |
| Q-4 | 是否引入 `TypedDict`（P2） | 用户 |
| Q-5 | `retrieval/handlers_text.py` 的直连是否并入 14（因为该文件本就属检索域） | 用户 |

## 九、裁定结果与实施记录（2026-12-01）

| 编号 | 裁定 |
|---|---|
| DB-01 | **不引入 ORM**（用户裁定；理由：FTS5 虚表、ALTER+回填迁移、PyInstaller 体积、单线程无 Session 收益） |
| DB-02～DB-12 | 按 §三 采纳 |

### 已实施

| 问题 | 处理 | 证据 |
|---|---|---|
| P-01 SQL 越层 4 处 | 3 处移入 repository（`service_workspace.py`→`repo.mirror_profile`、`service_report.py`→`repo.session_exists`、`handlers_text.py`→`repo.profile_exists`/`load_texts_by_profile`） | `grep -c SELECT backend/app/retrieval/handlers_text.py` = 0 |
| P-02 映射重复 7 份 | 新增 `store/rows.py` 的 `pick(row, mapping)`；4 个 service 的 `_dict` 改为声明式列映射 | `service_workspace.py` / `service_session.py` / `service_intent.py` |
| P-03 事务样板 + 2 处缺守卫 | 新增 `store/transaction.py` 的 `transaction(conn)` 上下文管理器；4 处手写 BEGIN/COMMIT/ROLLBACK 全部替换 | `service_session.py`、`service_intent.py`、`service_report.py` |
| P-04 查询结果无类型 | 新增 `store/types/rows.py` 的 5 个 `TypedDict`；`backend/tests/test_row_contract.py` 断言每个字段都存在于真实表 | 6 个用例 |
| P-08 TS/Python 类型无校验 | `tests/unit/engine-types.test.ts` 用 Python 读出 TypedDict 键集与 `PRAGMA table_info`，两侧比对 | 2 个用例；变异验证可捕获字段漂移 |

### 验证

```text
npm run verify → 0（196 用例 / 27 方法 / pytest 83.44%）
覆盖率门槛 82.20 → 83.40
```

### 未实施

- Q-3（`IN (?,?,…)` 结构拼接是否允许）：现状保留，理由写入本文件。
- Q-4（TypedDict）已完成，超出原提议范围。
- 其余无遗���。
