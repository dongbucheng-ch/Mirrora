---
name: contract-change
description: 在 Mirrora 里做一次跨进程契约变更（IPC 通道、stdio 引擎方法、SQLite Schema、Prompt 结构）。强制双侧同步、单独成片、补契约测试。当用户要求新增/修改/删除 IPC 通道、引擎方法、数据库表列或 Prompt 输出结构时使用。
---

# /contract-change

一次只改一类契约。契约变更不得藏在普通重构或 UI 改动里（ADR-0022、`docs/process/playbook.md:178`）。

权威来源：`docs/decisions/` 的 ADR > `AGENTS.md` > `docs/process/playbook.md`。本 Skill 不复制规范，只给执行步骤。

## 输入

- 要改的契约类别：`ipc` / `stdio` / `schema` / `prompt`
- 目标规格条目（`docs/records/2.1-target-workflow-design.md` §4.x）与对应 ADR 编号
- 该片的验证命令与回滚点（Plan 产物）

缺任一项先停下补，不要猜。

## 步骤

### 1. 判断类别与影响面

| 类别 | 必须同步的位置 |
|---|---|
| IPC | `src/shared/ipc.ts`（通道/事件/错误码）、`src/main/ipc/*.ts`、`src/preload/index.ts`、`tests/unit/ipc-channels.test.ts` |
| stdio | `src/shared/engine.ts`（`EngineMethods` + `ENGINE_METHODS`）、`backend/app/**/handlers.py`（`@method`）、`backend/app/core/errors.py`（如需新错误码） |
| schema | 新增迁移文件 `backend/app/store/schema/NNN_slug.sql`，不改已发布迁移 |
| prompt | `src/main/llm/prompts.ts` + 对应解析/校验 |

跨类别（例如新增引擎方法又加表）必须拆片，一次一片。

### 2. 先写不变量测试

在动实现前补测试：

- IPC：通道注册集合、preload 白名单、`Result` 信封（`tests/unit/ipc-channels.test.ts`、`ipc-result.test.ts`）。
- stdio：方法名（`npm run check:engine-contract`）+ 形状（`tests/unit/engine-shape.test.ts` 模式）。
- schema：迁移幂等、回填、`PRAGMA foreign_key_check`。
- prompt：解析器对合法/非法输出的用例。

### 3. 两侧同时改

- 只改一侧视为未完成；`check:engine-contract` 必须通过。
- 错误码只从 `src/shared/ipc.ts`（IPC）或 `backend/app/core/errors.py`（引擎）取，不写字面量。
- IPC handler 必须经 `src/main/ipc/result.ts` 的 `toResult()` 返回，不抛异常给渲染层。

### 4. 更新文档（与代码同片）

- `docs/baseline/contracts.md` 的通道/方法/表清单。
- 如改动了 G3 已冻结的规格，**停止**并报告，不得自行改 `docs/decisions/`。

### 5. 验证（缺一不可）

```bash
npm run typecheck
npm run lint:ci
npm test
npm run check:engine-contract
npm run build
cd backend && ../.venv/bin/python -m pytest -q
```

改过 Python 再加 `npm run lint:py` 与 `npm run lint:comments`。

### 6. 失败处理

- 测试红：先修到绿，不得放宽断言。
- 契约不一致：回到步骤 3，不得临时改 `check-engine-contract`。
- 发现规格冲突：停止，输出冲突点与证据，等人工裁定。

## 输出

- 变更类别、影响文件清单、验证命令与输出片段。
- 未完成项与阻塞原因。
- 不自行 commit / push / merge。
