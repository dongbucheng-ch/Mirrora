# Execute Preparation · STEP 4/5 自动化验证映射

- 日期：2026-12-01
- 性质：**映射表**。只使用现有工具；新工具候选单独列出并标「待裁定」。
- 证据：本轮实际运行结果见 `execute-preparation-01-audit.md` §七。

## 一、现有规范 → 现有工具

| 规范 | 执行工具 | 命令 | 现状 |
|---|---|---|---|
| TS 类型约束（Main/preload/shared） | tsc | `npm run typecheck:node` | ✅ 通过 |
| TS 类型约束（Renderer） | vue-tsc | `npm run typecheck:web` | ✅ 通过 |
| 测试文件类型约束 | tsc | `npm run typecheck:test` | ✅ 通过 |
| TS/Vue 代码质量 + 注释禁令 | ESLint + `mirora/no-comments` | `npm run lint:ci` | ✅ 0 error / 7 warning（预算已满） |
| 代码格式 | Prettier | `npm run format`（写入）/ lint 内联检查 | ✅ 有效 |
| Python 注释禁令 | `check_py.py` ratchet | `npm run lint:comments` | ✅ 0 条 |
| 前端单测 | vitest | `npm test` | ✅ 49 用例 |
| Python 单测 | pytest | `npm run test:py` | ✅ 191 用例 |
| Python 覆盖率 ratchet | pytest-cov | `npm run test:py:cov` | ✅ 76.57%（门槛 76.55%） |
| 引擎方法名契约 | `check-engine-contract.mjs` | `npm run check:engine-contract` | ✅ 14 方法一致 |
| 构建正确性 | electron-vite | `npm run build` | ✅ 通过（1 条提示性 warning） |
| 注释清理流程 | `delete-comment` Skill + 脚本 | 见 SKILL.md | ✅ 有效 |
| 架构边界（文字） | AGENTS.md 禁止事项 | 人工评审 | ⚠️ 无自动验证 |
| 状态机转换正确性 | vitest | `npm test`（machine.test.ts） | ✅ 31 用例 |
| 契约变更双侧同步（方法名） | `check-engine-contract` | 同上 | ✅ 覆盖名字，❌ 不覆盖形状 |

## 二、规范 → 缺口（无自动验证）

| 规范 | 缺口 | 最小补充方案（待裁定） |
|---|---|---|
| X-03 IPC 结果信封一致性 | 5 份 `toResult` 副本，无测试 | 抽 `ipc/result.ts` + `tests/unit/ipc-result.test.ts` |
| X-04 stdio 消息形状 | 只测方法名 | `backend/tests/test_protocol.py` 已有基础；补 `tests/unit/engine-shape.test.ts`（用 fake stdio） |
| IPC 通道清单 | 无静态断言 | `tests/unit/ipc-channels.test.ts`（比对 main 注册集合与 preload 白名单） |
| X-10 运行时校验 | 无校验器 | Q21 已裁定手写校验器；新增代码优先使用 |
| P-05 Python lint/类型 | 无工具 | 候选：ruff（lint+format）、mypy/pyright（类型） |
| F-05 renderer 禁 Node 模块 | 无 lint 规则 | ESLint `no-restricted-imports` |
| M-01 main 禁依赖 renderer | 无 lint 规则 | ESLint 路径限制或评审 |
| P-01 handlers 无 SQL | 仅文档 grep | 脚本 `scripts/check-no-sql-in-handlers.mjs`（待裁定） |
| M-05 TTS 退出清理 | 无自动验证 | 退出路径单测（需注入子进程 fake） |

## 三、现有工具是否够用

| 能力 | 现有 | 结论 |
|---|---|---|
| TS 类型 | tsc / vue-tsc | 足够 |
| TS lint/格式 | ESLint + Prettier | 足够；7 warning 预算已被占满，需要一个「清掉 scripts 格式问题」的小动作释放预算（待裁定是否本轮做） |
| Python 测试/覆盖率 | pytest + pytest-cov | 足够 |
| Python lint/类型 | 无 | **缺口** |
| 契约测试 | 只有方法名 | **缺口** |
| 构建 | electron-vite | 足够 |
| CI | 双 job | 足够；建议把 `lint:comments`、覆盖率门禁也纳入 `npm run verify`（脚本修订，待裁定） |

## 四、最小工具补充建议（全部待裁定）

| 候选 | 目的 | 依赖影响 | 替代方案 |
|---|---|---|---|
| ruff | Python lint + format | 新增 1 个 dev 依赖 | 保持现状，仅人工评审 |
| mypy 或 pyright | Python 类型检查 | 新增 1 个 dev 依赖 | 不引入，依赖测试 + 评审 |
| ESLint `no-restricted-imports` | renderer 禁 Node 模块 | 无新依赖（内置规则） | 人工评审 |
| ESLint 路径限制规则 | main 禁依赖 renderer | 可能需要插件 | 人工评审 |
| `scripts/check-no-sql-in-handlers.mjs` | P-01 门禁 | 无新依赖（标准库 Node） | 保持文档 grep |
| `tests/unit/ipc-channels.test.ts` | 通道清单契约 | 无新依赖 | 无 |
| `tests/unit/engine-shape.test.ts` | stdio 形状契约 | 无新依赖（fake child） | 无 |

## 五、CI 映射

| CI step | 命令 | 覆盖规范 |
|---|---|---|
| Node · Typecheck | `npm run typecheck` | TS 三份配置 |
| Node · Frontend unit tests | `npm test` | F-07、X-08 |
| Node · Engine contract check | `npm run check:engine-contract` | P-06、X-05（方法名） |
| Node · Lint | `npm run lint:ci` | 代码质量 + 注释 ratchet |
| Node · Build | `npm run build` | 构建正确性 |
| Python · pytest + cov | pytest --cov --cov-fail-under=76.55 | P-08、P-09 |
| Python · Comment ratchet | `check_py.py` | 注释禁令 |

**缺口**：CI 未跑 `npm run lint:comments` 之外的 Python 静态检查；Node job 未跑 `npm run lint:comments`（Python job 跑了 check_py.py，等价）。CI 无契约形状测试、无 IPC 通道测试。

## 六、结论

- 现有工具足以覆盖 70% 的规范；缺口集中在 **Python 静态质量** 与 **契约形状/通道**。
- 所有补充均可「零新依赖」实现，除 P-05 的 ruff/mypy（待裁定）。
- 不提出工具链迁移；不更换测试框架。
