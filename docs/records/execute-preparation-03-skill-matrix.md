# Execute Preparation · STEP 3 研发活动与 Skill 盘点

- 日期：2026-12-01
- 性质：**只盘点，不创建、不修改**。CREATE/UPDATE 项须经用户批准后才在第二阶段实施。
- 现有可用 Skill 来源：
  - 项目内：`.claude/skills/delete-comment/`（唯一项目级 Skill）
  - mattpocock 插件：`implement`、`implement-spec`、`tdd`、`code-review`、`to-tickets`、`triage`、`diagnosing-bugs`、`codebase-design`、`improve-codebase-architecture`、`writing-plans`、`pr`、`retro`
  - superpowers 插件：`test-driven-development`、`systematic-debugging`、`requesting-code-review`、`receiving-code-review`、`verification-before-completion`、`executing-plans`、`writing-plans`、`brainstorming`
  - 用户级：`grilling`、`domain-modeling`、`planning-with-files-zh`、`find-skills`、`skill-creator`

## 盘点结论

| # | 研发活动 | 现有 Skill | 归类 | 依据 |
|---|---|---|---|---|
| 1 | 新功能实现 | `implement` + `tdd`（mattpocock）；`superpowers:test-driven-development` | **REUSE** | 已覆盖「按 spec/ticket 实现 + 测试先行」；缺的是本项目验证命令清单 → 由 AGENTS.md 提供 |
| 2 | Bug 诊断与修复 | `diagnosing-bugs`（mattpocock）；`superpowers:systematic-debugging` | **REUSE** | 已含「先定位根因再修」纪律；与 CLAUDE.md「Debugging」一致 |
| 3 | 状态机设计与修改 | `domain-modeling`（用户级） | **UPDATE（项目级补充）** | 通用 Skill 不指导「纯函数 reducer + effects + 状态机测试」这一本项目范式（`machine.ts:35`、`tests/unit/machine.test.ts`） |
| 4 | IPC / Schema 契约变更 | `code-review` 的 Spec 轴可覆盖一半；无专门 Skill | **CREATE（项目级）** | ADR-0022 要求「契约变更单独成片 + 双向同步 + 契约测试」，通用 Skill 不知道通道命名、`toResult`、`check:engine-contract` |
| 5 | 数据库 Schema 变更 / 迁移 | 无 | **CREATE（项目级）** | `migrate.py:13` 的命名正则、只增不改、单事务、回填验证（Q38/Q39/Q53/Q57/Q59）无任何 Skill 承载 |
| 6 | 测试设计与补充 | `tdd` / `test-driven-development` | **REUSE** | 已覆盖测试设计原则；测试目录与 fixture 约定由 AGENTS.md + 本轮 Q40/Q41 承载 |
| 7 | 代码审查 | `code-review`（mattpocock，Standards + Spec 双轴） | **REUSE** | 与 playbook「自审 diff → 评审」匹配；需在调用时显式给出 Standards 来源（AGENTS.md + 本轮 standards 文档） |
| 8 | 重构切片执行 | `implement-spec` / `executing-plans` | **REUSE** | 切片图 + 阻塞边与 Plan 输出契合；单片 <400 行/<15 文件限制由 plan 提供 |
| 9 | 发布前验证 | `verification-before-completion`；`pr` | **REUSE + UPDATE（补命令清单）** | 通用 Skill 要求「新鲜验证证据」，但不含本项目 `npm run verify` / pytest / 契约检查的具体集合与已知缺口（见 Q-Audit-2） |
| 10 | 注释审计与清理 | `delete-comment`（项目级） | **REUSE** | 已完全对齐 ADR-0003 与 ratchet |
| 11 | 规格压力测试 | `grilling`（用户级） | **REUSE** | 本会话已在用 |
| 12 | 架构深化候选 | `improve-codebase-architecture` | **DEFER** | 本轮不做大规模架构重构；仅在 Design 之外按需 |
| 13 | 文档重生成（AGENTS.md 末期） | 无 | **DEFER** | playbook 明确「末期重生成」，本轮不做 |
| 14 | 发布/打包/签名 | 无 | **DEFER** | 本轮不涉及 Ship 细节 |

## 详细判断

### 3.1 状态机修改（UPDATE）

- 现状：`reduce(snapshot, action) → {next, effects}` 纯函数（`src/main/interview/machine.ts:35`），非法转换返回 `ignore()`；测试 `tests/unit/machine.test.ts` 31 用例。
- 通用 `domain-modeling` 只教术语与 ADR，不教这个范式。
- 建议：**不新建 Skill**，在 `AGENTS.md` 可选的「Skills 索引」下补一行「状态机改动：先读 `machine.ts` + `machine.test.ts`，按 reduce/effects 范式改，新增转换必须有测试」——属于文档修订而非 Skill 新建。归类仍记为 UPDATE（作用于文档，不新建 skill 文件）。

### 3.2 契约变更（CREATE）

- 需要承载的硬约束：
  - IPC 通道 `域:动作`；新增/删除必须同步 `preload` 白名单。
  - stdio 方法必须在 `src/shared/engine.ts` 的 `EngineMethods` + `ENGINE_METHODS` + Python `@method` 三处同步。
  - 错误码只从 `src/shared/ipc.ts` / `core/errors.py` 取。
  - 变更必须单独成片（ADR-0022），不得混普通重构。
  - 验证：`npm run check:engine-contract` + 契约测试。
- 建议新建 `.claude/skills/contract-change/SKILL.md`。

### 3.3 数据库迁移（CREATE）

- 需要承载的硬约束：文件名 `^\d{3}_.+\.sql$`、只新增、单文件单事务、先建表→加列→回填→索引→提交前验证、`PRAGMA foreign_key_check`、回填幂等、不重建旧表。
- 建议新建 `.claude/skills/db-migration/SKILL.md`。

### 3.4 发布前验证（UPDATE 文档，不新建 skill）

- 通用 `verification-before-completion` 已覆盖纪律；缺的是本项目命令集合。
- 建议在 `AGENTS.md`「提交前必检」补上 `npm run lint:comments` 与 `npm run test:py:cov`，并注明 `npm run verify` 的已知缺口（或修 `verify`）。这是文档/脚本修订，待裁定。

## 权限与越界检查

| 检查 | 结论 |
|---|---|
| 是否存在执行权限越界（自行 merge/push/发布） | 现有 Skill 均未授权自动 merge/push；`pr` 只生成描述 |
| 是否存在职责重叠 | `implement` 与 `implement-spec` 重叠；本轮统一用 `implement-spec`（有切片图）或 `implement`（单片），不两者并用 |
| 是否引用正确规范 | 现有 Skill 引用的是通用工程原则；**没有引用 Mirrora AGENTS.md / ADR**，这是两个 CREATE 项存在的原因 |
| 是否需要项目级 Skill | 是：契约变更、数据库迁移两项确实缺失 |

## 结论

- 必需 Skill：2 个 CREATE（`contract-change`、`db-migration`）；其余 REUSE。
- UPDATE 项：`AGENTS.md` 补状态机范式与验证命令（文档修订，不新建 skill）。
- DEFER：架构深化、文档重生成、发布打包。
- 不为了数量创建 Skill；不复制 AGENTS.md 内容进 Skill，只引用。
