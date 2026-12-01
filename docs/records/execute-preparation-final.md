# Execute Preparation · 汇总报告（第一阶段）

- 日期：2026-12-01
- 基线：`c08821d` / 分支 `chore/safety-net`
- 阶段定位：G3 后的 Execute Preparation。**不是新生命周期阶段、不新增 Gate、不改 v3。**
- 状态：**第二阶段已完成并回退 E-02**（E-01/E-04～E-08 + 两项 Skill；E-02 已回退，E-03 留在 Execute）。详见 `execute-preparation-implementation.md`。

## 一、交付物

| 文件 | 内容 |
|---|---|
| `execute-preparation-01-audit.md` | 现状盘点：配置、工具、冲突、缺口、命令证据 |
| `execute-preparation-02-standards.md` | 前端/Main/Python/跨进程 4 类规范候选（F/M/P/X 共 35 项） |
| `execute-preparation-03-skill-matrix.md` | 14 项研发活动的 REUSE/UPDATE/CREATE/DEFER 盘点 |
| `execute-preparation-04-validation.md` | 规范 → 工具映射、缺口、CI 映射、最小补充建议 |
| 本文件 | 汇总与准备度判断 |

## 二、已确认可用的工程约束（无需新增裁定，直接执行）

1. **提交前必检**（AGENTS.md:243-249）：typecheck、lint、test、build、pytest、engine-contract。
2. **契约变更单独成片**（ADR-0022）：IPC、stdio、SQLite、Prompt 不混普通重构。
3. **注释禁令 + ratchet**（ADR-0003）：TS `mirora/no-comments`，Python `check_py.py`，只降不升。
4. **分层边界**（AGENTS.md:84-90）：Renderer 只画、Main 只调度、Python 只算；Python 唯一 SQL 读写方。
5. **状态机纯函数 + effects**（`machine.ts:35`，31 用例）。
6. **引擎方法名双侧同步**：`check:engine-contract` 必须通过。
7. **迁移只增不改**、文件名 `^\d{3}_.+\.sql$`（`migrate.py:13`）。
8. **具体执行策略**：R11-01～12、Q1–Q60 已裁定，写入设计 §4.12 与 `2.1-plan-decisions.md`。

## 三、已有 Skills 的复用情况

| 活动 | Skill | 归类 |
|---|---|---|
| 新功能实现 | `implement` / `superpowers:test-driven-development` | REUSE |
| Bug 诊断 | `diagnosing-bugs` / `systematic-debugging` | REUSE |
| 测试设计 | `tdd` / `test-driven-development` | REUSE |
| 代码审查 | `code-review`（双轴） | REUSE |
| 切片执行 | `implement-spec` / `executing-plans` | REUSE |
| 发布前验证 | `verification-before-completion` | REUSE（+ 文档补命令） |
| 注释清理 | `delete-comment` | REUSE |
| 规格压测 | `grilling` | REUSE |

## 四、建议新增/修订（**未实施，待批准**）

| 项 | 类型 | 内容 | 风险 |
|---|---|---|---|
| `contract-change` | CREATE | 契约变更执行清单：IPC/stdio/Schema/Prompt 双侧同步、通道命名、错误码、契约测试、单独成片 | 低；纯文档 |
| `db-migration` | CREATE | 迁移执行清单：命名、单事务、先建表→加列→回填→索引、提交前验证、幂等、不重建旧表 | 低；纯文档 |
| AGENTS.md 修订 | UPDATE | 补状态机范式、验证命令、`lib/` vs `composables/` 口径、`toResult` 单点要求 | 中；需保持与 ADR 一致 |

## 五、自动化验证映射（摘要）

已覆盖：TS 类型、ESLint、注释 ratchet、vitest、pytest、覆盖率门禁、方法名契约、构建。

缺口：Python lint/类型、IPC 通道清单、stdio 形状、运行时校验器、TTS 退出清理验证。

## 六、决策与落地状态

| 编号 | 裁定 | 状态 |
|---|---|---|
| E-01 | 只加 ruff | ✅ 已实施（pyproject + requirements + CI + `lint:py`） |
| E-02 | 收敛 `toResult` | ↩️ **已回退**（用户裁定保留业务代码原状） |
| E-03 | TTS 退出清理并入 Execute | ⏸ 未实施（按 Q3=B 推迟） |
| E-04 | 加 `no-restricted-imports` | ✅ 已实施（renderer 导入禁令） |
| E-05 | 契约形状测试 + 增量校验器 | ✅ 已实施（`ipc-channels` + `engine-shape` 测试） |
| E-06 | 只修事实性数字 | ✅ 已实施（contracts.md / README / AGENTS 流程版本） |
| E-07 | 补齐 `verify` | ✅ 已实施（含 lint:comments / 覆盖率 / ruff） |
| E-08 | 清 scripts 格式并收紧预算 | ✅ 已实施（预算 7 → 0） |
| Skill | 新建两项 | ✅ 已创建 `contract-change`、`db-migration` |

**E-02 已回退**：`src/main/ipc/**` 与 `src/main/ipc/result.ts` 均恢复原状；业务代码目录零改动。

## 六之二、验证证据

`npm run verify` 退出 0：typecheck / lint:ci（0 warning）/ lint:comments（0）/ vitest 60 / engine-contract 14 / build / pytest 199 & 77.95%（门槛 77.90）/ ruff 通过。

## 七、延后建设的治理事项

- 完整的企业级工程治理体系（不纳入本轮）。
- 架构深化（`improve-codebase-architecture` 的候选落地）。
- AGENTS.md 末期重生成。
- 发布/打包/签名流程标准化。
- 多环境（CI/本地/打包）Python 解释器统一。

## 八、准备度判断

| 条件 | 结论 |
|---|---|
| 规范是否明确 | ✅ 35 项候选（F7/M9/P9/X10）；21 项为既有规范或已冻结 ADR 的引用，14 项标注需用户裁定，归并为 8 个决策点（E-01～E-08） |
| 架构边界是否无歧义 | ✅ AGENTS.md + ADR 已有明文，未发现冲突 |
| 测试与验证标准是否明确 | ✅ Python 静态质量（ruff）与契约形状（IPC/信封）已补齐 |
| 必需 Skills 是否可用 | ✅ `contract-change`、`db-migration` 已创建；其余 REUSE |
| 自动化验证是否明确 | ✅ 映射表完成 |
| 是否需要人工裁定 | ✅ 8 项已裁定；仅剩 Q2 去重是否保留待确认 |
| 是否修改 G3 内容 | ❌ 未修改 |
| 是否改业务代码 | ❌ 未修改（E-02 已回退） |

**结论：Execute Preparation 已闭环，8 项决策全部落地或按裁定延后（E-03）。当前门禁强度高于准备前：lint 预算归零、Python 有 ruff、verify 与 CI 等价、IPC 通道与信封形状有契约测试。可以进入 Execute。**

## 九、下一步

- Execute Preparation 进入最终验收。
- 返回 Design/Plan 收口，提交 G3 审批。
- Execute **暂不开始**；不自行开始安全网重建。
