# 步骤 4 · 安全网

- 生命周期：**使能（跨阶段）**
- 主 skill：`obra/superpowers:test-driven-development`
- 条件 skill：—
- 状态：⬜ 未开始
- 依赖：步骤 3 的量化基线
- 门禁：**G2**

## 目标

在动任何代码之前，使"改坏了没有"可判定。

## 工作项

### 1. 静态检查与构建

| 项 | 命令 | 目标 |
|---|---|---|
| Lint 口径修正 | 在 `eslint.config.mjs` 的 `ignores` 补 `.venv` | 消除误报 |
| 类型检查 | `npm run typecheck` | 保持 0 error |
| 构建 | `npm run build` | 保持 exit 0 |

### 2. CI

| Job | 命令 | 通过标准 |
|---|---|---|
| lint | `npm run lint` | 存量不增加 |
| typecheck | `npm run typecheck` | 0 error |
| build | `npm run build` | 成功 |
| pytest | `(cd backend && ../.venv/bin/python -m pytest -q)` | 通过 |

- 平台：GitHub Actions（`.github/workflows/ci.yml`）；无远端时先以本地脚本等价实现。

### 3. ratchet

| 指标 | 基线 | 规则 |
|---|---|---|
| lint error | 待步骤 3 确定 | 只降不升 |
| lint warning | 待步骤 3 确定 | 只降不升 |
| typecheck error | 0 | 恒为 0 |
| pytest 通过数 | 待步骤 3 确定 | 不减少 |

### 4. 不变量契约测试

只覆盖**不会被重定义**的部分：

| 不变量 | 测试类型 | 依据 |
|---|---|---|
| stdio JSONL 请求/响应格式 | 契约测试 | `shared/engine.ts` ↔ `backend/app/core/protocol.py` |
| IPC 通道注册与消息形状 | 契约测试 | `preload/index.ts`、`main/ipc/` |
| SQLite 迁移命名与版本 | 迁移测试 | `store/migrate.py`、`001_init.sql` |
| 解析与证据校验 | 单元测试 | `retrieval/`、`scoring/evidence.py` |
| ASR/TTS 时序约束 | 契约/集成测试 | `AGENT.md` 坑 #4 #6 #9 #15 #16 |

**不写**：阶段推进、追问、评分口径的旧行为快照（步骤 6 会重定义）。

## G2 检查

- [ ] 一条命令可跑完全部检查
- [ ] ratchet 阈值已写入配置
- [ ] 不变量测试全部通过
- [ ] **门禁自测**：故意违规提交，CI 必须失败
