# mirrora 结构基线

- 基线提交：`c08821d`（2026-12-01）
- 来源：`docs/records/0.1-recon.md`
- 用途：0.2 / 0.3 与后续 Design 的结构参照，不作为行为快照

---

## 一、项目模块地图

```
Renderer（Vue 3）
  pages/ · components/ · layout/ · lib/ · stores/ · composables/ · router/
        │ window.api
Preload（contextBridge）
        │ 47 个通道名
Main（Node / Electron）
  index.ts
  ipc/          engine · doc · dialog · interview · llm · voice
  interview/    machine · planner · questions · turn-builder · runner · scorer · flags · types
  llm/          deepseek · prompts · config-store
  voice/        asr · asr-slice · tts
  engine/       client · paths · doc · profile
  retrieval/    index · hybrid
  scoring/      evidence
        │ stdio JSON Lines（14 个方法）
Python 引擎（backend/app）
  core/         protocol · errors · config · logging
  ingest/       parser · chunker · qa · service · handlers · repository
  retrieval/    tokenize · bm25 · textfix · service · handlers
  scoring/      evidence · handlers
  store/        connection · migrate · schema · 档案仓储
        │ 独占读写
SQLite（001_init.sql）

旁路：Main → DeepSeek API（HTTPS）；Main → resources/asr-local；Main → resources/tts-local / 系统 say
```

## 二、模块职责

| 模块 | 职责 | 不负责 |
|---|---|---|
| `src/renderer` | 渲染、交互、调用 `window.api` | 文件、网络、数据库、业务编排 |
| `src/preload` | contextBridge 白名单与类型派生 | 业务逻辑 |
| `src/shared` | `engine.ts` 引擎契约、`ipc.ts` IPC 契约 | 运行时副作用 |
| `src/main/ipc` | 通道注册、参数校验、`toResult()` 信封 | 领域编排细节 |
| `src/main/interview` | 状态机、阶段规划、题目构建、会话编排、评分编排 | PDF 解析、分词、BM25 |
| `src/main/llm` | DeepSeek 调用、Prompt、密钥存储 | 窗口与子进程 |
| `src/main/voice` | ASR / TTS 子进程管理与事件转发 | 业务状态 |
| `src/main/engine` | Python 进程 spawn、stdio、超时、契约校验 | 解析与检索算法 |
| `src/main/retrieval` | 检索编排与 RRF 融合 | 分词与 BM25 实现 |
| `src/main/scoring` | `evidence.validate` 薄封装 | 证据规则本身 |
| `backend/app/ingest` | 解析、切片、文档仓储 | 联网 |
| `backend/app/retrieval` | 分词、BM25、文本修正 | 联网 |
| `backend/app/scoring` | 证据校验纯函数 | 联网 |
| `backend/app/store` | 连接、迁移、档案仓储 | 主进程调度 |

## 三、依赖方向

```
renderer → shared（类型）
renderer → preload（window.api）
preload  → shared
main/ipc → main/{engine, interview, llm, scoring, voice}
main/interview → main/{llm, voice}
main/retrieval → main/engine
main/scoring   → main/engine
main/engine、main/voice、shared → 无同层业务依赖
Python → SQLite；Python 不联网
```

- 单向依赖，未发现跨层违规。
- `main/llm` 对 `main/interview/types` 有类型级反向引用（仅 `import type`，运行时不循环）。
- 硬编码本机路径：无。硬编码密钥：无。

## 四、核心入口

| 入口 | 作用 |
|---|---|
| `src/main/index.ts` | 应用生命周期；注册 7 组 IPC；创建窗口；并行预热 ASR、TTS、引擎；`before-quit` 关闭 ASR |
| `src/preload/index.ts` | 暴露 47 个通道；结果统一 `Result<T>` 信封 |
| `src/renderer/src/main.ts` | 挂载 Vue 应用 |
| `backend/app/__main__.py` | stdio 逐行读取请求，`dispatch` 后写回 JSON |
| `backend/app/registry.py` | 汇总导入各域 handlers，触发 `@method` 注册 |

## 五、关键文件位置

| 关注点 | 位置 |
|---|---|
| 引擎传输与超时 | `src/main/engine/client.ts` |
| 引擎契约（TS 侧） | `src/shared/engine.ts`（`ENGINE_METHODS` 14 项） |
| 引擎注册（Python 侧） | `backend/app/core/protocol.py` 及各域 `handlers*.py` |
| 引擎契约校验 | `src/main/engine/client.ts:verifyContract`、`scripts/check-engine-contract.mjs` |
| IPC 契约与错误码 | `src/shared/ipc.ts` |
| 面试状态机 | `src/main/interview/machine.ts` |
| 阶段与追问决策 | `src/main/interview/planner.ts` |
| 单题构建 | `src/main/interview/turn-builder.ts` |
| 会话编排与副作用 | `src/main/interview/runner.ts` |
| 渲染层事件归约 | `src/renderer/src/lib/sessionView.ts` |
| 视图路由 | `src/renderer/src/router/index.ts` |
| 密钥存储 | `src/main/llm/config-store.ts`（`safeStorage`） |
| ASR / TTS | `src/main/voice/asr.ts`、`src/main/voice/tts.ts` |
| 数据库结构与迁移 | `backend/app/store/schema/001_init.sql`、`backend/app/store/migrate.py` |
| 品牌令牌 | `src/renderer/src/styles/theme.css` |
| 注释 ratchet | `eslint-rules/no-comments.js`、`eslint-comments-baseline.json`、`scripts/comment-audit/check_py.py` |
| CI | `.github/workflows/ci.yml` |

## 六、当前工程守卫

| 守卫 | 命令 | 基线结果 |
|---|---|---|
| 类型检查 | `npm run typecheck` | 0 error |
| ESLint | `npm run lint` | 0 error / 7 warning（`scripts/` 内 prettier） |
| Python 注释 ratchet | `npm run lint:comments` | 0 条（预算 0） |
| TS 注释 ratchet | `eslint-comments-baseline.json` | `{}` |
| 前端测试 | `npm test` | 49 passed / 4 files |
| 后端测试 | `pytest` | 191 passed |
| 构建 | `npm run build` | exit 0 |
| 引擎契约 | `npm run check:engine-contract` | 14 = 14 |
| CI | GitHub Actions | Node + Python 两个 job 已定义 |
| 覆盖率 | — | 未配置 |
| git hooks | — | 未配置 |
| 依赖审计 | `npm audit` | 生产 0；开发 9（2 critical） |

## 七、已知技术债

| 类别 | 事实 | 位置 |
|---|---|---|
| 重复定义 | 麦克风权限检查写了两遍 | `src/main/index.ts:182-205` |
| 重复定义 | `PHASE_LABEL` 三份 | `src/main/llm/prompts.ts:3`、`src/main/interview/questions.ts:225`、`src/main/interview/turn-builder.ts:40` |
| 重复定义 | IPC 17 个错误码 vs 引擎 6 个，无强制映射 | `src/shared/ipc.ts:1-19`、`src/shared/engine.ts:25` |
| 不可达 | 追问 `score` 恒为 `null` | `src/main/interview/planner.ts:74`、`src/main/interview/machine.ts:338` |
| 防守缺口 | `applyEffect` 13 分支无 `default` / 穷尽检查 | `src/main/interview/runner.ts:169` |
| 过期资产 | `tree.txt` 902 KB，仍引用 `AGENT.md` | `tree.txt:2` |
| 过期资产 | ADR-0002 已废止但文件保留 | `docs/decisions/0002-process.md` |
| 超大文件 | 6 个 >400 行，最大 `SetupWizard.vue` 829 行 | 见 §3.4 / `0.1-recon.md` |
| 测试空白 | `runner` / `ipc` / `engine/client` / `tts` 无单测 | `tests/unit/` |
| 行为缺口 | issue 0004 / 0009 / 0010 / 0011 / 0014–0018 | `docs/issues/` |

---

> 本文件只记录结构事实。行为、时序与契约细节由 0.3 行为基线补充。
