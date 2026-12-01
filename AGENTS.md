# AGENTS.md

## 项目简介

mirrora 是一款本地运行的求职面试模拟桌面应用。用户导入目标岗位的 JD、自己的简历与问答资料后，应用扮演面试官，通过语音完成一场结构化模拟面试，并在结束后生成可回溯到原始回答的证据化复盘报告。

技术栈：

| 层 | 技术 | 版本依据 |
|---|---|---|
| 桌面框架 | Electron | ^44.7.2 |
| 渲染层 | Vue 3 + TypeScript | ^3.5.44 / ^5.9.3 |
| 构建 | electron-vite | ^6.0.0 |
| 打包 | electron-builder | ^26.15.3 |
| 主进程 | Node.js + TypeScript（Electron 内置） | — |
| 本地引擎 | Python 3（开发期实测 3.11.15） | `backend/requirements.txt` |
| 数据库 | SQLite（仅 Python 侧读写） | `backend/app/store/schema/` |
| 大模型 | DeepSeek API（OpenAI 兼容协议） | `src/main/llm/deepseek.ts` |
| 语音识别 | Apple Speech 子进程（`resources/asr-local`） | `src/main/voice/asr.ts` |
| 语音合成 | GPT-SoVITS → CosyVoice2 → `say` 三级降级 | `src/main/voice/tts.ts:159` |
| 测试 | pytest 9.2.0（Python）+ vitest 3（前端） | `backend/requirements.txt`、`vitest.config.ts` |
| Python 静态检查 | ruff 0.17 | `backend/pyproject.toml` |
| CI | GitHub Actions（Node + Python 两个 job） | `.github/workflows/ci.yml` |

架构原则：**Vue 只画界面，Node 只调度与联网，Python 只做确定性计算。**

- 无服务端、无账号体系，用户数据全部保存在本机。
- Node 与 Python 通过 stdio JSON Lines 协议通信。
- Node 是唯一的 LLM 网络请求发起方。
- Python 是 SQLite 唯一读写方。

## 代码结构

```
mirrora/
├── src/
│   ├── main/                  Electron 主进程
│   │   ├── index.ts           窗口创建、IPC 注册、启动预热、退出清理
│   │   ├── env.ts             IS_DEV 判定（详见「坑」章节）
│   │   ├── engine/            Python 引擎客户端：client/paths/doc/profile
│   │   ├── interview/         面试域：machine/planner/blueprint/window/planning/coverage/
│   │                       questions/runner/scorer/scoring-v2/persist/flags/types
│   │   ├── llm/               deepseek 客户端、prompts、config-store（密钥）
│   │   ├── retrieval/         检索编排 index.ts + RRF 融合 hybrid.ts
│   │   ├── scoring/           evidence.ts（引擎 evidence.validate 的薄封装）
│   │   ├── voice/             asr.ts / asr-slice.ts / tts.ts（两个 Python/Swift 子进程）
│   │   └── ipc/               engine/doc/interview/voice/llm/dialog 六个域
│   ├── preload/               contextBridge 白名单（index.ts + global.d.ts 派生 Window.api）
│   ├── renderer/src/          Vue 前端
│   │   ├── pages/             SessionsPage/InterviewPage/RagPage/SettingsPage/SetupWizard
│   │   ├── layout/            AppLayout/AppMain/AppSidebar/AppTitleBar/ErrorBoundary/StealthOverlay
│   │   ├── components/        业务组件 + ui/ 基础组件
│   │   ├── lib/               语音库：usePtt / useRecorder / useVoicePlayer
│   │   ├── composables/       通用 composable：useTheme / useFillScreen / useShortcuts
│   │   ├── stores/            sessions / documents / settings
│   │   ├── router/            自研视图路由（无 vue-router）
│   │   ├── styles/            theme.css（设计令牌）+ controls.css
│   │   └── types.ts           渲染层类型
│   └── shared/                engine.ts（引擎契约）+ ipc.ts（ErrorCode/Result）
├── backend/                   Python 本地引擎（模块名 app）
│   ├── app/
│   │   ├── __main__.py        stdio 循环入口
│   │   ├── registry.py        汇总注册所有 @method
│   │   ├── core/              protocol / errors / config / logging
│   │   ├── ingest/            parser / chunker / qa（空实现）/ service / handlers / repository
│   │   ├── retrieval/         tokenize / bm25 / textfix / service / handlers
│   │   ├── scoring/           evidence（证据校验纯函数）+ handlers
│   │   └── store/             connection / migrate / schema / 档案仓储
│   ├── tests/                 pytest 测试（9 个文件）
│   └── requirements.txt
├── resources/                 运行时资源
│   ├── asr-local              Apple Speech 可执行文件（需 asarUnpack）
│   ├── tts-local/             TTS Python 引擎
│   └── icon.png
├── tests/                     前端测试（unit/，vitest）
├── scripts/                   ensure-dev-app.sh / make-icons.sh / asr-verify / tts-verify /
│                              comment-audit / check-engine-contract.mjs
├── docs/                      流程与决策（见下表）
├── _bmad/ _bmad-output/       BMad 工程根与审计产物
├── .github/workflows/ci.yml   CI
├── dist/ out/ .dev-app/       构建产物，不手改
├── electron.vite.config.ts / electron-builder.yml / package.json
└── tsconfig.json / tsconfig.node.json / tsconfig.web.json / tsconfig.test.json / eslint.config.mjs
```

模块职责边界：

| 层 | 允许 | 禁止 |
|---|---|---|
| Renderer | 渲染界面、处理交互、调 `window.api` | 读文件、联网、访问数据库、业务编排 |
| Main | 窗口、子进程、LLM 调用、事件流、会话编排 | PDF 解析、中文分词、BM25、直接写 SQL |
| Python | 文件解析、切片、分词、BM25、证据校验、SQLite | 发起网络请求、调用 LLM、管理窗口 |

`docs/` 的内容分工：

| 目录 | 内容 |
|---|---|
| `docs/decisions/` | ADR，**技术决策的唯一权威** |
| `docs/issues/` | 缺陷记录（0012 起为本次改造新增） |
| `docs/process/` | 改造流程定义（v3：Brainstorm → Design → Plan → Execute → Verify → Ship） |
| `docs/records/` | 流程各步骤的记录 |
| `docs/baseline/` | 基线产物 |

需要展开业务细节时查上述目录，不要写进本文件。

## 编码规范

### 格式化与静态检查

Prettier（`.prettierrc.yaml`）：单引号、无分号、`printWidth: 100`、`trailingComma: none`。

EditorConfig：UTF-8、LF、2 空格缩进、文件末尾留空行、清行尾空格。

ESLint（`eslint.config.mjs`）：`@electron-toolkit/eslint-config-ts` + `eslint-plugin-vue` flat/recommended。**Vue 的 script 块必须 `lang="ts"`**（规则 `vue/block-lang` 强制）。

### 命名

| 对象 | 规则 | 示例 |
|---|---|---|
| Vue 组件 | PascalCase | `InterviewPage.vue` |
| TS 类型/接口 | PascalCase | `SessionSnapshot` |
| 函数/变量 | camelCase | `getLlmConfig` |
| 常量 | UPPER_SNAKE_CASE | `LONG_TIMEOUT_MS` |
| Composable | `useXxx` | `usePtt.ts` |
| Store | 业务名（小写） | `documents.ts` |
| SQLite 表/字段 | snake_case | `turn_scores`、`created_at` |
| IPC 通道 | `域:动作` | `doc:ingest` |
| 引擎方法 | `域.动作` | `retrieval.search` |

路径别名只允许 `@renderer/*` → `src/renderer/src/*`（`tsconfig.web.json` 与 `electron.vite.config.ts` 均已配置）。不要新增别名。

### TypeScript / Vue

- 组件统一 `<script setup lang="ts">`，使用 Composition API。
- 避免 `any`；IPC 与引擎通信结构必须有明确类型。
- 状态机、证据校验、文本归一化等业务逻辑写成纯函数，不放副作用。
- 渲染层不维护业务真相：面试状态以主进程事件流为准。
- 状态机改动先读 `src/main/interview/machine.ts` 与 `tests/unit/machine.test.ts`：`reduce(snapshot, action)` 返回 `{ next, effects }`，非法转换走 `ignore()` 不改状态；新增转换必须同时加测试。
- Renderer 禁止导入 `electron`、`node:*`、`fs`/`path`/`child_process`、`../main/*`（ESLint `no-restricted-imports` 强制）。

### Python

- 函数/变量 snake_case，类 PascalCase。
- **stdout 只允许协议 JSON**；所有调试日志走 `app.logging`（写 stderr）。
- 解析、切片、BM25、证据校验写成纯函数，便于离线单测。
- 数据库连接由每个请求独立 `connect()` / `close()`，事务显式 `BEGIN` / `COMMIT`。

### IPC 与错误处理

渲染层收到的结果统一为信封，**不允许把异常抛给渲染层**。`src/main/ipc/result.ts` 的 `toResult()` 是唯一实现，不要在各 `ipc/*.ts` 里复制：

```ts
{ ok: true, data: T } | { ok: false, code: ErrorCode | string, message: string }
```

每个 `ipc/*.ts` 用 `toResult()` 包裹 handler。错误码定义在 `src/shared/ipc.ts`（17 个）；引擎侧错误码在 `src/shared/engine.ts`（7 个：`BAD_PARAMS`/`UNKNOWN_METHOD`/`PARSE_FAILED`/`NOT_FOUND`/`DB_LOCKED`/`CONFLICT`/`INTERNAL`）。引擎错误由 Node 侧映射为 IPC 错误码。

### 数据与密钥

- SQLite 只由 Python 读写；不要在 Node 引入 `better-sqlite3` 之类的写入方案。
- API Key 由 `src/main/llm/config-store.ts` 用 `safeStorage` 加密，落盘到 Electron 的 `app.getPath('userData')/llm-key.bin`。
- 非敏感配置落 `app.getPath('userData')/llm-config.json`（明文）。
- 密钥永不回传渲染层，只回 `hasApiKey`。
- 渲染层设置存 `localStorage`，key 为 `mirrora.settings.v1`。

### 注释

**源码里不写说明性注释**（ADR-0003）。理由、实测数据与被否决的方案写进 `docs/decisions/`，
代码只表达「做什么」。改代码要查「为什么」时先翻对应 ADR，别在代码里补注释。

允许且仅允许功能性指令：`/// <reference>`、`@ts-ignore`、`eslint-disable`、`noqa`、
`type: ignore`、`pragma: no cover`、`fmt:`。

执行方式：

| 语言 | 检查 | 配置 |
|---|---|---|
| TS / Vue | `npx eslint src`（规则 `mirrora/no-comments`） | `eslint-rules/no-comments.js` |
| Python | `.venv/bin/python scripts/comment-audit/check_py.py` | 标准库实现，不新增依赖 |

采取 ratchet：`eslint-comments-baseline.json` 记录每个文件允许残留的条数，**只降不升**。
清理注释用 `/delete-comment`（`.claude/skills/delete-comment/SKILL.md`）。

### 文档语言

**所有 skill / 工具产出的报告文档一律用简体中文撰写。** 包括审计报告、规格、计划、评审结论。
代码标识、路径、命令、类型名保留英文原文。

### Skills 索引

| 任务领域 | Skill | 来源 |
|---|---|---|
| 注释审计与清理 | `/delete-comment` | 项目内 `.claude/skills/delete-comment/` |
| 跨进程契约变更 | `/contract-change` | 项目内 `.claude/skills/contract-change/` |
| SQLite 迁移 | `/db-migration` | 项目内 `.claude/skills/db-migration/` |
| 代码库架构审查 | `improve-codebase-architecture` | `mattpocock/skills` 插件 |
| 规格压力测试 | `grilling` | `mattpocock/skills` 插件 |
| 领域模型与 ADR | `domain-modeling` | `mattpocock/skills` 插件 |
| 测试先行 | `test-driven-development` | `obra/superpowers` 插件 |
| 仓库架构审计（BMad） | `/bmad-agent-architect` | BMad（`_bmad/`） |

**技术决策以 `docs/decisions/` 中的 ADR 为准**，不是本文档。

## 常用命令

### Node / Electron

| 命令 | 用途 |
|---|---|
| `npm run dev` | 启动开发环境（先跑 `dev:identity` 造 .dev-app，再 `electron-vite dev`） |
| `npm start` | 预览构建产物 |
| `npm run build` | 类型检查 + 构建 |
| `npm run typecheck` | 类型检查（node + web + test 三份配置） |
| `npm run typecheck:test` | 仅检查测试文件 |
| `npm run typecheck:node` | 主进程 + preload + shared |
| `npm run typecheck:web` | 渲染层（vue-tsc） |
| `npm test` | 前端单测（vitest） |
| `npm run test:watch` | 前端单测，watch 模式 |
| `npm run check:engine-contract` | 比对 TS 与 Python 的方法注册是否一致 |
| `npm run lint` | ESLint（含注释 ratchet） |
| `npm run lint:comments` | Python 侧注释 ratchet |
| `npm run lint:py` | Python 静态检查（ruff） |
| `npm run format:py` | Python 格式化（ruff format） |
| `npm run verify` | 全量门禁（含注释 ratchet / 覆盖率 / ruff） |
| `npm run comments:inventory` | 统计说明性注释条数 |
| `npm run format` | Prettier 格式化 |
| `npm run dev:bare` | 跳过 dev:identity 直接起 electron-vite |
| `npm run build:unpack` | 生成未签名 app |
| `npm run build:mac` | 生成 macOS DMG |

### Python 引擎

```bash
# 安装依赖
.venv/bin/pip install -r backend/requirements.txt

# 启动引擎（模块名是 app，不是 mirora_sidecar）
cd backend && ../.venv/bin/python -m app

# 运行测试
cd backend && ../.venv/bin/python -m pytest
```

### 手工验收

```bash
./resources/asr-local --locales          # 确认 zh_CN available
say -v '?' | grep zh_CN                  # 确认系统中文语音
curl -s -o /dev/null -w '%{http_code}' https://api.deepseek.com/models   # 401 = 可达
```

### 提交前必检

```bash
npm run verify        # typecheck + lint:ci + lint:comments + test + 契约 + build + 覆盖率 + ruff
```

最小集合（快速自检）：

```bash
npm run typecheck && npm run lint:ci && npm test && npm run build
cd backend && ../.venv/bin/python -m pytest   # 改过 Python 时必跑
npm run lint:py                               # 改过 Python 时必跑
npm run check:engine-contract                 # 改过引擎方法时必跑
```

## 禁止事项

### 安全

- 禁止提交 API Key、数据库文件、用户真实资料。
- 禁止在代码、日志、Prompt 调试输出中出现密钥明文。
- 禁止把密钥写入 `localStorage`、`llm-config.json` 或任何明文文件。
- 禁止放宽 `.gitignore` 中已有的敏感数据规则。

### 架构

- 禁止 Renderer 直接访问文件系统、数据库、外部 API。
- 禁止 Main 解析 PDF、分词、跑 BM25、写 SQL——这些必须走 Python。
- 禁止 Python 发起网络请求或调用 LLM。
- 禁止绕过 preload 直接暴露 `ipcRenderer`。
- 禁止在 Node 侧重实现 Python 已有的分词与证据校验。
- 禁止引入 Node 侧 SQLite 写入方案。

### 产物与迁移

- 禁止手工修改 `dist/`、`out/`、`.dev-app/`（构建产物）。
- 禁止修改 `backend/app/store/schema/` 中**已发布**的迁移文件；只能新增（`migrate.py` 明确要求，文件名须匹配 `^\d{3}_.+\.sql$`）。

### 业务

- 禁止在面试过程中向用户展示分数（分数只在报告中出现）。
- 禁止保留无法引用用户原句的扣分项（证据校验不通过则该维度作废，不是降置信度）。
- 禁止用回声消除绕过半双工锁。
- 禁止修改接口契约后只改一侧（`src/shared/engine.ts` ↔ `backend/app` 必须同步）。

### 工程

- 禁止绕过 `package.json` 里已有的 dev 脚本自行拼命令（见「坑」#1）。
- 禁止未经评估引入新依赖。
- 禁止把调试输出写进 Python 的 stdout。
- 禁止修改 `theme.css` 之外的定义品牌色；唯一强调色是 `--accent`。
- 渲染层（`styles/theme.css` 除外）禁止出现硬编码颜色，必须使用设计令牌；`tests/unit/design-tokens.test.ts` 强制。

## 容易踩的坑

20 条跨模块陷阱（Electron 启动、ASR/TTS 时序、IPC 通道、迁移命名等）见
[docs/pitfalls.md](docs/pitfalls.md)。**改 `src/main/voice/`、`src/main/engine/`、
`src/main/interview/` 或 `backend/app/store/` 之前先过一遍。**
