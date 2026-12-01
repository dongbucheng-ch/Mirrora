# Execute Preparation · STEP 1 现状盘点

- 日期：2026-12-01
- 基线提交：`c08821d`（分支 `chore/safety-net`）
- 性质：**只读调查**。本文件不含任何修改建议的落地，建议见 `execute-preparation-02-standards.md` 与本轮 Grilling。
- 核查方式：读取配置文件 + 实际运行命令（结果见文末「命令证据」）。

## 一、总览

| 类别 | 结论 |
|---|---|
| 已存在且有效 | TS 三段 typecheck、ESLint + 注释 ratchet、Prettier/EditorConfig、vitest、pytest、CI 双 job、引擎方法名契约检查、AGENTS.md 架构红线、playbook v3、`/delete-comment` |
| 已存在但不完整 | Python 无 lint / 无类型检查；跨进程无运行时 schema 校验；IPC 契约测试缺失；`npm run verify` 未含 Python 注释 ratchet 与覆盖率门禁 |
| 已存在但与当前实现冲突 | `docs/baseline/contracts.md` 的通道计数与实测不符；`README.md` 的测试数/流程描述过期；`docs/README.md` 状态看板停留在 0.x |
| 尚未建立 | IPC/preload 白名单静态契约测试；契约「形状」测试（仅覆盖方法名）；迁移测试模板（新迁移尚未存在） |
| 与本轮重构无关 | `GPT_SoVITS/`、`tree.txt`、`_bmad/`、`.dev-app/`、`out/`、`dist/` |

## 二、工程配置（已存在）

| 项 | 文件 | 状态 | 证据 |
|---|---|---|---|
| ESLint flat config | `eslint.config.mjs:1-53` | 有效 | `npm run lint:ci` 退出 0，0 error / 7 warning |
| 自定义注释禁令 | `eslint-rules/no-comments.js:1-77` | 有效 | 规则 `mirora/no-comments`，带 baseline |
| 注释 ratchet 基线 | `eslint-comments-baseline.json` | 有效（空） | 内容 `{}`；Python 侧 0 条 |
| Prettier | `.prettierrc.yaml:1-4` | 有效 | 单引号 / 无分号 / 100 列 / 无尾逗号 |
| EditorConfig | `.editorconfig:1-8` | 有效 | UTF-8 / LF / 2 空格 / 末行空行 |
| tsconfig 三份 | `tsconfig.node.json`、`tsconfig.web.json`、`tsconfig.test.json` | 有效 | `npm run typecheck` 退出 0 |
| vitest | `vitest.config.ts:1-9` | 有效 | include `tests/**/*.test.ts`，environment=node |
| pytest | `backend/pyproject.toml:29-32` | 有效 | testpaths=tests，pythonpath=. |
| CI | `.github/workflows/ci.yml:16-75` | 有效 | Node job：typecheck/test/contract/lint/build；Python job：pytest+cov / comment ratchet |
| 引擎契约检查 | `scripts/check-engine-contract.mjs:1-62` | 有效 | 实测 `OK（14 个方法一致）` |
| 注释审计工具 | `scripts/comment-audit/`（check_py / verify / strip / collapse） | 有效 | `npm run lint:comments` → `python comments: 0 (budget 0)` |

## 三、已存在但不完整

### 3.1 Python 只有 pytest，没有 lint 与类型检查

- `backend/requirements.txt` 只有运行时依赖 + `pytest`/`pytest-cov`（第 1–20 行），无 ruff / mypy / pyright。
- `backend/pyproject.toml` 无 `[tool.ruff]` / `[tool.mypy]` / `[tool.pyright]` 配置。
- 后果：Python 命名、未使用导入、明显类型错误只能靠人工与测试发现；`app/ingest/qa.py` 0 字节仍无人拦截（第 0 行）。
- 与 `AGENTS.md:137-142`「Python 规范」只有文字约定，无自动验证。

### 3.2 跨进程只有方法名契约，没有形状与运行时校验

- `scripts/check-engine-contract.mjs` 只比对 `ENGINE_METHODS`（`src/shared/engine.ts:213-228`）与 `engine.manifest` 的方法名集合，不校验参数/返回结构。
- `docs/baseline/contracts.md:54` 明确记录「无运行时 schema 校验；`code` 允许任意 string」。
- `src/main/engine/client.ts:154-180` 直接 `JSON.parse` 后按 `id` 分发，畸形响应只做「非 JSON 忽略」（第 158–160 行）。
- `src/preload/index.ts` 用 `ipcRenderer.invoke` 直接转发，无参数校验。

### 3.3 `npm run verify` 覆盖不完整

- `package.json:33`：`verify = typecheck && lint:ci && test && check:engine-contract && build && test:py`。
- 缺 `lint:comments`（Python 注释 ratchet）与 `test:py:cov`（覆盖率门禁 76.55%）。
- CI 的 Python job 覆盖了这两项（`ci.yml:70-75`），因此**本地 verify 全绿 ≠ CI 全绿**。

### 3.4 lint 警告预算 7 被既有格式问题占用

- `package.json:6` `lint:ci` 使用 `--max-warnings 7`；实测 7 条 warning 全部来自 `scripts/asr-verify/slice-replay.ts`（6 条）与 `scripts/comment-audit/collapse.mjs`（1 条），均为 `prettier/prettier`。
- 后果：预算已被占满，任何新增 warning 都会让 CI 失败；同时这些 warning 与业务代码无关，掩盖真实信号。

### 3.5 测试目录只有 unit，没有契约/集成层

- `tests/unit/` 仅 4 个文件：`machine.test.ts`、`sessionView.test.ts`、`engine-contract.test.ts`、`asr-events-merge.test.ts`。
- 无 IPC 通道清单测试、无 preload 白名单测试、无 stdio 消息形状测试、无迁移测试（迁移尚不存在）。
- `backend/tests/` 9 个文件、191 个用例，覆盖协议/解析/切片/BM25/证据/DB，但没有 handler 级参数校验用例的集中清单。

## 四、已存在但与当前实现冲突

| 编号 | 位置 | 记载 | 实测 | 影响 |
|---|---|---|---|---|
| C-01 | `docs/baseline/contracts.md:11` | main 侧 49 通道，preload 暴露 47 | **经 ticket 01 复核：49 正确**。首次统计报 41 是因正则漏掉 `broadcast()` 包装（10 个事件通道），补全后 `ipcMain.handle/on` 39 + `send`/`broadcast` 10 = 49，与基线一致 | 已关闭，非缺陷 |
| C-02 | `README.md:30` | Python 191、前端 34 用例；`README.md:43` 9 步 5 门禁 | Python 191（一致）；前端 49；流程已是 v3 六门禁 | 文档过期，误导新 Agent |
| C-03 | `docs/README.md:11-27` | 0.2/0.3 未开始、G1 未通过、Design/Plan 未开始 | 0.1–0.3 记录齐备，Design/Plan 已产出，R11/Q11 已裁定 | 状态看板失真 |
| C-04 | `AGENTS.md:97` | `docs/process/` 为「9 步 5 门禁」 | playbook 已是 v3 六门禁 | 规范口径不一致 |
| C-05 | `docs/baseline/contracts.md:54` | 17 个 IPC 错误码（与 `src/shared/ipc.ts:1-18` 一致） | 一致 | 无冲突，仅记录 |
| C-06 | `src/main/interview/machine.ts:211-249` | 冻结决策 Q6 要求删除 `SKIP`/`ABORT` | 代码仍存在 | **这是 Execute 的目标工作，不是规范冲突**；不得在准备阶段修改 |

> 注：C-06 属「目标流程要改的内容」，按任务边界不视为需要立即修复的规范冲突；Execute 切片再处理。

## 五、尚未建立

1. **IPC 契约测试**：无通道枚举断言、无 preload 白名单断言、无 `Result` 信封测试。
2. **stdio 形状测试**：`engine.manifest` 只验证名字；参数/返回结构无测试。
3. **运行时边界校验器**：Q21 已裁定「手写轻量 TS/Python 校验器」，尚未存在。
4. **迁移测试模板**：`backend/app/store/schema/` 只有 `001_init.sql`，新迁移未创建；迁移幂等/回填/外键的测试范式未确立。
5. **项目级研发 Skill**：仓库内只有 `.claude/skills/delete-comment/`；契约变更、迁移、状态机改动均依赖通用 Skill 与 AGENTS.md 文字。

## 六、与本轮重构无关

- `GPT_SoVITS/`（模型仓库副本）、`tree.txt`（902KB 快照）、`_bmad/`、`_bmad-output/`、`.dev-app/`、`out/`、`dist/`、`node_modules/`。
- `resources/tts-local/voices/` 中的真实参考音频：属于本地资产，不进入规范审计范围。

## 七、命令证据（2026-12-01 实际运行）

| 命令 | 结果 |
|---|---|
| `npm run typecheck` | 退出 0（node + web + test 三段通过） |
| `npm test` | 4 文件 / 49 用例全通过，2.36s |
| `npm run lint:ci` | 退出 0；0 error / 7 warning（全部 `prettier/prettier`，集中在 `scripts/`） |
| `npm run test:py:cov` | 191 用例通过；TOTAL 76.57%（门槛 76.55%） |
| `npm run lint:comments` | `python comments: 0 (budget 0)`，退出 0 |
| `npm run check:engine-contract` | `OK（14 个方法一致）` |
| `npm run build` | 退出 0；有 1 条 `[INEFFECTIVE_DYNAMIC_IMPORT]` 提示（`src/main/llm/prompts.ts` 同时被动态/静态导入） |
| 通道统计脚本 | main 唯一 49（handle/on 39 + send/broadcast 10）；preload invoke 33 / send 4 / on 10；preload 无越界通道。首次报 41 因漏计 `broadcast()`，ticket 01 已修正 |

## 八、结论

- 安全网已具备可执行基础：typecheck / lint / test / build / 引擎方法名契约 / Python 覆盖率 均能跑通。
- 主要缺口集中在三处：**Python 静态质量**、**跨进程契约形状与运行时校验**、**文档口径与本地 verify 的完整性**。
- 所有缺口均为「可自动化验证」类型，不涉及技术栈迁移。
- 未发现需要修改冻结 ADR 的事项；发现的文档失真需用户裁定是否在本轮修正（见 Grilling Q）。
