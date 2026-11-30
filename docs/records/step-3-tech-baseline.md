# 步骤 3 · 技术基线重建

- 生命周期：**Brainstorm**
- 主 skill：`mattpocock/skills:domain-modeling`
- 条件 skill：`mattpocock/skills:diagnosing-bugs`
- 状态：⬜ 未开始
- 依赖：步骤 1
- 门禁：**G1**

## 目标

把现状行为、契约、量化指标固化为可复核的事实。

## 交付物

### 1. 行为基线

| 内容 | 要求 |
|---|---|
| 状态机全图 | 状态、事件、转移、副作用、终态 |
| 端到端时序 | 主链路 + 中断路径 |
| 失败矩阵 | 每类失败的期望行为 |
| 关键常量 | 超时、重试、阈值及其位置 |

### 2. 契约清单

| 契约 | 位置 |
|---|---|
| IPC 通道 | `src/preload/index.ts`、`src/main/ipc/` |
| stdio JSONL | `src/shared/engine.ts` ↔ `backend/app/core/protocol.py` |
| SQLite schema | `backend/app/store/schema/` |
| Prompt 输出结构 | `src/main/llm/prompts.ts` |
| 重复定义 | 同一契约的多份副本 |

### 3. 量化工程基线

| 项 | 命令 | 基线值 |
|---|---|---|
| 构建 | `npm run build` | ⬜ |
| 类型检查 | `npm run typecheck` | ⬜ |
| Lint | `npm run lint` | ⬜ |
| 后端测试 | `(cd backend && ../.venv/bin/python -m pytest -q)` | ⬜ |
| 前端测试 | `find tests -type f` | ⬜ |
| 依赖漏洞 | `npm audit --json` | ⬜ |
| 密钥扫描 | `gitleaks` 或 `git grep` | ⬜ |
| 大文件 | `git ls-files \| xargs ls -l \| sort -rn` | ⬜ |

### 4. 约束清单

| # | 约束 | 依据 |
|---|---|---|
| D1 | 本地优先，无服务端、无账号 | |
| D2 | Vue 画界面 / Node 调度 / Python 计算 | |
| D3 | stdio JSONL 是唯一 Node ↔ Python 通道 | |
| D4 | SQLite 仅由 Python 读写 | |
| D5 | Node 是唯一 LLM 网络请求方 | |

## G1 检查

- [ ] 行为基线齐备且带 `file:line`
- [ ] 契约清单齐备
- [ ] 量化指标已采集
- [ ] 产品基线（步骤 2）完成
- [ ] 三者交叉无矛盾
