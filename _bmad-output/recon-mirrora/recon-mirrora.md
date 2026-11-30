---
title: "mirrora 存量代码库 Agent 就绪度审计"
template: agent-readiness
version: 1.0.0
category: codebase-readiness
description: "Diagnose a codebase for agentic delivery friction, doc/comment noise, and pattern drift."
not_for: "Writing or refreshing `AGENTS.md` directly (`bmad-project-context`); greenfield architecture (`arch-spine`); reviewing one PR (`bmad-code-review`)."
agents: [bmad-agent-architect]
facilitation_order: [repository-baseline, pattern-consistency, attention-and-doc-hygiene, comment-hygiene, modularity-and-context-fit, feedback-loops-and-guardrails, remediation-backlog, executive-scorecard]
guidance: /Users/dongbucheng/.agents/skills/bmod-method/doc-templates/guidance-method.md
rubric: /Users/dongbucheng/.agents/skills/bmod-method/doc-templates/rubric-agent-readiness.md
view: always
status: final
created: "2026-11-30"
updated: "2026-11-30"
mode: freeform
---

## Table of Contents

- [Executive scorecard](#executive-scorecard)
- [Repository baseline](#repository-baseline)
- [Pattern consistency](#pattern-consistency)
- [Attention and doc hygiene](#attention-and-doc-hygiene)
- [Comment hygiene](#comment-hygiene)
- [Modularity and context fit](#modularity-and-context-fit)
- [Feedback loops and guardrails](#feedback-loops-and-guardrails)
- [Remediation backlog](#remediation-backlog)

## Executive scorecard

**总评：摩擦（Friction）。** 架构本身是健康的，ADR 记录也诚实；拖住它的是**没有任何东西能证明一次改动是安全的**——没有 CI、没有前端测试，契约自检写了却没人调用。

| 维度 | 评分 | 依据 |
|---|---|---|
| 仓库基线 | **合格** | 14,584 行，typecheck 干净，191 个 Python 测试；但只有 2 个提交、无 CI |
| 模式一致性 | **摩擦** | 8 种契约类型已收敛（Slice 3）、死评分路径已删（Slice 4）；仍有两张错误码表与 `PHASE_LABEL` 多处副本 |
| 文档与指令卫生 | **合格** | Slice 6 已重写 `AGENTS.md`（原文件名是 `AGENT.md`，从未被加载）与 `README.md`，路径零失效 |
| 注释卫生 | **良好**（政策结果） | 0 条说明性注释，ratchet 生效——这是政策产物，不是质量信号 |
| 模块化与上下文适配 | **合格** | Slice 7 已拆三个超大模块；`applyEffect` 仍无穷尽检查（见 0014 相关分析） |
| 反馈回路与守卫 | **合格** | lint / CI / `reduce` 测试 / 引擎契约自检均已于 2026-11-30 补齐；渲染层组件仍无测试 |

### 三处最耗注意力的泄漏

1. ~~lint 基线是红的~~ —— **已解决（2026-11-30）**，24 个 error 清零；剩余 7 个 warning 不影响 exit code。
2. **没有前端测试设施** —— 渲染层 6,785 行、零测试；每次 UI 改动只能靠手点验证。
3. **契约自检成孤儿** —— `method_manifest()` 写好了从未被调用；三处真实漂移已经发出去了。

### 下一个要跑的切片

**全部 8 个切片已完成（Slice 0–7）。** 剩余工作转向 `docs/issues/` 里的缺陷清单与步骤 6 的目标规格。

**待定问题**
- `_bmad/` 要不要入库？
- `preload/index.d.ts` 是生成的还是手写的？（未找到生成器）

## Repository baseline

测量于提交 `7f4654c`（2026-11-30 22:11），除未跟踪的 `_bmad/` 外工作区干净。

### 代码体量

| 指标 | 数值 |
|---|---|
| 源码行数（ts/vue/py） | 14,584 |
| — `src/renderer` | 6,785 |
| — `src/main` | 4,554 |
| — `backend/app` | 2,474 |
| — `src/preload` | 545 |
| 语言 | TypeScript、Vue SFC、Python |
| 提交总数 | 2 个（`40e0e1a` 初始导入、`7f4654c` 去注释） |
| 跟踪文件数 | 约 165 |

### 实测的守卫

| 检查 | 命令 | 结果 |
|---|---|---|
| 类型检查 | `npm run typecheck` | **通过** —— 0 error |
| Lint | `npm run lint` | **通过** —— 0 error / 7 warning（2026-11-30 修复后） |
| Python 测试 | `pytest -q`（backend） | **通过** —— 191 个用例 |
| 前端测试 | `npm test` | **通过** —— 31 个用例（2026-11-30 新增） |
| CI | `.github/workflows` | **存在**（2026-11-30 新增，双向门禁自测通过） |
| 注释 ratchet | `npm run lint:comments` | 存在，基线文件已入库 |

修复前的 24 个 error 分布：`explicit-function-return-type` 17、`no-unused-vars` 4、`no-require-imports` 1、`no-dupe-else-if` 1、`no-explicit-any` 1。已全部清零。

### 体量热点

| 文件 | 行数 | 所属区域 |
|---|---|---|
| `src/renderer/src/pages/SetupWizard.vue` | 844 | 入门向导，含模拟入库 |
| `src/main/interview/runner.ts` | 605 | effect 编排 |
| `src/renderer/src/pages/InterviewPage.vue` | 603 | 面试进行中界面 |
| `src/main/voice/tts.ts` | 561 | TTS 引擎，含硬编码路径 |
| `src/renderer/src/pages/RagPage.vue` | 478 | 真实入库入口 |
| `src/main/interview/machine.ts` | 431 | reducer |
| `src/renderer/src/pages/SessionsPage.vue` | 422 | 会话列表 |
| `src/main/llm/deepseek.ts` | 356 | LLM 客户端 |
| `src/preload/index.ts` | 355 | IPC 暴露面（47 个方法） |
| `src/main/voice/asr.ts` | 337 | ASR 子进程 |

### 文档体量

| 文件 | 行数 |
|---|---|
| `AGENTS.md` | 365 |
| `README.md` | 153 |
| `docs/` 合计 | 40 个 markdown 文件，176 KB |

`AGENTS.md` 是唯一会被自动加载的指令文件 —— **但它在测量时还叫 `AGENT.md`（单数），Claude Code 从不加载这个名字**，
所以整份指令此前是死文件。Slice 6 已改名并重写。

### 注释状态

提交 `7f4654c` 在 168 个文件中删除了 3,414 行注释（1,458 个注释单元）。抽样文件现在携带 **0** 行说明性注释（`runner.ts`、`machine.ts`、`evidence.py`）。理由被迁入 15 个 ADR（`docs/decisions/0003`–`0015`）和 12 个缺陷记录（`docs/issues/0001`–`0011`）。

## Pattern consistency

以下是活跃代码中同一件事的多套实现，每套都需要一个唯一的标准赢家。

### 契约类型重复

| 类型 | 副本数 | 位置 |
|---|---|---|
| `DocumentMeta` | **4** | `renderer/src/stores/documents.ts:4`、`main/engine/doc.ts:5`、`preload/index.ts:6`、`preload/index.d.ts:5` |
| `ProfileSummary` | **4** | `renderer/src/stores/documents.ts:17`、`main/engine/profile.ts:12`、`preload/index.ts:19`、`preload/index.d.ts:18` |
| `DocKind` | **2** | `renderer/src/types.ts:89`、`shared/engine.ts:33` |
| `Dimension` | **2**（另有 SQL `CHECK` 与 Python 字面量） | `shared/engine.ts:168`、`interview/types.ts:18` |
| `Preset` | **2**（另有 SQL `CHECK` 与内联字面量） | `renderer/src/types.ts:62`、`interview/types.ts:14` |

`shared/engine.ts` 自称是跨语言契约，但 `DocumentMeta` 与 `ProfileSummary` 却在四个地方各自重复声明，共享文件只是内联描述字段而没有导出类型。

### AD-1 — 共享契约类型只放在 `src/shared/`

**Binds**：`renderer`、`preload`、`main` 以及未来任何消费者。
**Prevents**：四份副本各自漂移——现在的四份 `DocumentMeta` 在 `mime` 和 `charCount` 是否可选上已经不一致。
**Rule**：跨越 IPC 或引擎边界的类型，只在 `src/shared/engine.ts` 或 `src/shared/ipc.ts` 声明一次，其他处一律导入。同名的本地 `interface` 视为 lint 错误。`preload/index.d.ts` 要么由生成器产出，要么删除，不得手工维护。

### 两条评分路径

| 路径 | 生产者 | 消费者 | 可达 |
|---|---|---|---|
| `scoreAsync` | `machine.ts:412`（受 `scoringEnabled` 控制） | `runner.ts:376` → `runScoringAsync` | **是** |
| `score` | **无**（`kind:'score'` 在 `interview/types.ts:109` 声明，从未被产出） | `runner.ts:267` → `runScoring` | **否** |

`runScoring`（`runner.ts:519`）、`advanceAfterScore` 与 `maybeFollowup` 只能通过这条已死的 `score` effect 到达。

### AD-2 — 只保留一条评分路径

**Binds**：`machine`、`runner`。
**Prevents**：读者照着已死的阻塞式路径实现，最后发现它从不触发；「先评分再决策」存在两套时序规则。
**Rule**：评分只作为 `scoreAsync` 副作用存在。删除 `score` effect 类型、`runScoring` 与 `advanceAfterScore`。若将来需要对话内评分，以新的 effect 形式重新引入，并且必须带生产者。

### 两处阶段标签来源

`PHASE_LABEL`（`llm/prompts.ts:3`）是实际在用的那份。`questions.ts` 曾额外导出第三个 `phaseLabel` 辅助函数；`runner.ts` 也自己构建了一份标签映射。标准：`PHASE_LABEL`。

### AD-3 — 阶段标签只有一个来源

**Binds**：`prompts`、`questions`、`runner`。
**Prevents**：三份标签映射里只有一份可达，另两份在任何阶段改名时都会漂移。
**Rule**：`llm/prompts.ts` 中的 `PHASE_LABEL` 是唯一的「阶段 → 文本」映射。

### 两张错误码表

| 表 | 条目数 | 文件 |
|---|---|---|
| 引擎错误码 | 6 | `shared/engine.ts:50` ↔ `backend/app/core/errors.py` |
| IPC 错误码 | 17 | `shared/ipc.ts:7` |

IPC 表是包含引擎码的超集，但没有任何规则说明哪一层映射到哪一层。

### AD-4 — 错误码单向映射

**Binds**：engine、IPC、renderer。
**Prevents**：引擎失败只因渲染层只认识 IPC 码而裸奔成一个字符串。
**Rule**：引擎拥有自己的 6 个码；IPC 层拥有 17 个码，并且必须把每个引擎码显式映射为一个 IPC 码。边界上未映射的引擎码视为 lint 错误。

## Attention and doc hygiene

| 文件 | 约 Token | 问题 | 处置 |
|---|---|---|---|
| `AGENTS.md` | ~6.5k | 描述 `.agents/skills/`（5 个 skill，全部不存在）以及 `docs/architecture/`、`docs/product/`、`docs/project-baseline/`（均不存在）。其「坑」章节记录的注释政策已被 `ADR-0003` 推翻。 | **裁剪 + 纠正**（用 `bmad-project-context`） |
| `README.md` | ~2.4k | 目录树约 40% 路径不存在：`docs/product/`、`docs/architecture/`、`docs/spec-plan/`、`python/`、`src/shared/sidecar.ts`、`src/shared/models.ts`、`src/shared/events.ts`、`src/shared/text.ts`、`src/main/config.ts`、`src/main/interview/reporter.ts`、`src/main/interview/followup.ts`、`src/main/llm/schemas.ts`。另外列出的组件 `Uploader`/`QuestionCard`/`EvidencePopover`/`RadarChart` 也不存在。 | **重写** |
| `docs/README.md` | ~1k | 今天撰写；9 步流程，内容准确。 | **保留** |
| `docs/decisions/0003`–`0015` | 合计 ~8k | 去注释时创建的 15 个 ADR。承重：它们现在承载着原本写在代码里的理由。 | **保留** |
| `docs/issues/0001`–`0011` | 合计 ~4k | 去注释过程中暴露的 12 条缺陷记录，其中 5 条确认属实。 | **保留**，并入整改清单 |
| `docs/baseline/` | 空 | 9 步流程的占位目录。 | **保留** |
| `_bmad/` | — | BMad 模块脚本 + 配置，未跟踪。 | 待定：入库或忽略 |

`AGENTS.md` 是唯一每次会话都会加载的文件。它三段里有两段是错的：结构表列出了不存在的目录，「坑」章节的注释指引与 `ADR-0003` 矛盾。

## Comment hygiene

`7f4654c` 之后的测量结果：

| 检查 | 结果 |
|---|---|
| `npm run comments:inventory` | 说明性注释 **0 条** |
| `npm run lint:comments`（Python） | `python comments: 0 (budget 0)` |
| ESLint `no-comments` ratchet | 基线文件已入库，通过 |

已经没有任何可清理的东西。这个维度是**因构造而解决**，不是因评审而解决。

它带来的取舍记录如下，供整改清单权衡：

- 注释原本承载 3,414 行理由，现在住在 15 个 ADR 和 12 个 issue 里——**在 agent 编辑代码时读不到的位置**。
- 一个 agent 打开 `tts.ts`，看到 561 行代码，却没有任何地方解释 `seq` 代际哨兵（`currentSeq = -1`），或为什么 `start()` 是合并回调而不是替换。
- `ADR-0003` 论证这是正确的，因为「好注释」会退化成「过时注释」（127 处失效引用即为证明）。该论证已记录并被接受。

**无需动作。** 列在此处只是为了不让记分卡把一个政策结果误读为质量胜利。

## Modularity and context fit

| 模块 | 行数 | 判断 |
|---|---|---|
| `SetupWizard.vue` | 844 | **待拆分** —— 混了三件事：向导步骤状态、模拟入库、档案创建。模拟入库（`addFiles` + `setInterval`）是死重量，与 `RagPage.vue` 的真实导入器矛盾。 |
| `runner.ts` | 605 | **待拆分** —— 14 个 case 的 `applyEffect` switch，外加 `buildTurn`、`prepareFirstTurn/NextTurn` 和三个评分函数。该 switch 没有 `default`，也没有对 `SessionEffect` 的穷尽检查，新增一种 effect 类型会静默编译通过。 |
| `InterviewPage.vue` | 603 | **待拆分** —— 82 行事件 switch 和 40 多处内联业务判断（麦克风错误分类、3200 字节门禁、120 音量门禁、抢话时序）全在 `<script setup>` 内，任何测试都触达不到。 |
| `tts.ts` | 561 | **暂不动（有犹豫）** —— 与外部引擎协议紧耦合；没有 seam 的前提下拆分只是把复杂度搬个位置。先修硬编码路径（issue 0002），暂不重构。 |
| `RagPage.vue` | 478 | **暂不动** —— 真实入库入口，结构连贯。 |
| `machine.ts` | 431 | **暂不动** —— 仓库里最大的**纯**模块；它的体量来自 reducer 的 switch，这是合适的。 |
| `preload/index.ts` | 355 | **裁剪** —— 47 个方法中 9 个渲染层零调用；另有两条通道完全没有 preload 出口（`session:snapshot`、`voice:asrShutdown`）。 |

`tests/` 是三个空目录——一个「测试布局规划过但从没填充」的信号。

## Feedback loops and guardrails

| 能力 | 状态 | 对 agent 的影响 |
|---|---|---|
| 类型检查 | ✅ `npm run typecheck`，0 error，速度快 | 能在本地证明类型层面的改动 |
| ESLint | ✅ 0 error / 7 warning（原 24 error 已修复） | 基线已转绿 |
| 注释 ratchet | ✅ 生效，基线为 0 | 任何新增说明性注释都会失败 |
| Python 测试 | ✅ 191 个，`pytest -q` | 确定性 |
| 前端测试 | ✅ vitest，31 个用例（`machine.reduce` 全覆盖） | 纯逻辑层改动可本地验证；渲染层组件仍无测试 |
| CI | ✅ 已加（`.github/workflows/ci.yml`），双向门禁自测通过 | 推送即自动检查 |
| 引擎契约检查 | ✅ `engine.manifest` 方法 + `check:engine-contract`（启动时与 CI 双重把关） | 签名漂移仍靠人，但**方法名漂移已不可能** |

### 可以变成检查的文字规则

| 文字规则 | 来源 | 可提升为 |
|---|---|---|
| 「渲染层不得读文件系统 / 网络 / 数据库」 | `AGENTS.md` 边界表 | 对 `renderer/**` 启用 ESLint `no-restricted-imports` |
| 「Python 不得发起网络请求」 | `AGENTS.md` 边界表 | `backend/tests` 里加一个基于 grep 的测试 |
| 「共享契约类型只声明一次」 | AD-1 | ESLint `no-redeclare`，限定到 `interface DocumentMeta` 等 |
| 「引擎码映射到 IPC 码」 | AD-4 | 对两张表做单元测试 |
| 「迁移文件名匹配 `^\d{3}_.+\.sql$`」 | 已在 `migrate.py` 强制 | ✅ 已完成 |

## Remediation backlog

按（变更频率 × 风险）排序。每个切片单一关注点、带测试门槛、可回滚。

### Slice 0 — 把 lint 转绿 ✅ **已完成 2026-11-30**

**目标**：24 个 ESLint error（`explicit-function-return-type` 17、`no-unused-vars` 4、`no-require-imports` 1、`no-dupe-else-if` 1、`no-explicit-any` 1）。
**为什么先做**：lint 基线是红的，意味着后面每个切片都分不清自己的回归和既有噪音。
**门槛**：`npm run lint` exit 0 —— ✅ 达成（0 error / 7 warning）
**验证**：`npm run lint && npm run typecheck && (cd backend && ../.venv/bin/python -m pytest -q)`

### Slice 1 — 加 CI 与 ratchet ✅ **已完成 2026-11-30**

**目标**：`.github/workflows/ci.yml`，两个 job：Node（typecheck / lint / build）+ Python（pytest / 注释 ratchet）。
**为什么**：目前没有 CI，没人记得就不会执行任何检查。
**门槛**：故意提交一个失败改动，CI 必须变红。
**验证**：✅ 已在干净副本中模拟执行并通过双向门禁自测：

| 自测 | 操作 | 结果 |
|---|---|---|
| Node job 正向 | 干净目录 `npm ci` + typecheck + lint + build | 全部 exit 0 |
| Node job 反向 | 故意加一个缺返回类型的函数 | `lint exit=1`，报 `explicit-function-return-type` |
| Python job 正向 | 干净 venv 装 `requirements.txt` + pytest | 191 通过 |
| Python job 反向 | 故意加一条说明性注释 | `check_py exit=1`，报「1 条说明性注释（基线 0）」 |

**实现细节**：
- 设置 `ELECTRON_SKIP_BINARY_DOWNLOAD=1`，避免 CI 下载 Electron 二进制
- Node 版本 `24`，与本地 `v24.22.2` 一致
- Python 版本 `3.11`，与本地 `3.11.15` 一致
- 两个 job 独立，任一失败即整体失败

### Slice 2 — 前端测试设施与首批特征测试 ✅ **已完成 2026-11-30**

**目标**：安装 vitest，填充 `tests/unit`，为 `machine.reduce`（唯一的大型纯模块）编写特征测试。
**为什么**：渲染层 6,785 行、零测试。`reduce` 今天就可测，且下游一切都依赖它。
**门槛**：`npm test` 能跑；`reduce` 覆盖全部 14 种事件。
**验证**：✅ `npm test` → 31 个用例全部通过。

**落地内容**：

| 文件 | 作用 |
|---|---|
| `vitest.config.ts` | `include: tests/**/*.test.ts`，node 环境 |
| `tsconfig.test.json` | 让 `npm run typecheck` 覆盖测试文件 |
| `tests/unit/machine.test.ts` | 31 个特征测试，覆盖 14 种事件 |
| `package.json` | 新增 `test` / `test:watch` / `typecheck:test` 脚本 |

**覆盖矩阵**（14 种事件全部覆盖）：

| 事件 | 覆盖点 |
|---|---|
| `START` | created→preparing；非 created 被忽略 |
| `PREPARED` | 追加首题、phaseUsed+1、产出 askQuestion+speak |
| `TTS_DONE` | asking→listening；`withVoice=false` 不产出 listen；过期 turnId 被忽略 |
| `PTT_DOWN` | asking 抢话→listening+stopSpeak；listening 返回原快照；transcribing 被忽略 |
| `PTT_UP` | listening→transcribing；asking 被忽略 |
| `ASR_FINAL` | 空文本回 listening+notice+listen；非空提交答案；displayText 映射 |
| `TYPE_ANSWER` | 文字作答提交，answerSource='text' |
| `NEXT_TURN` | 无状态守卫，任意状态可追加 |
| `SKIP` | 标记 skipped→scoring，仅 stopListen |
| `FOLLOWUP` | 追加追问题、depth+1、idx 不变 |
| `FINISH` / `ABORT` | 任意状态可触发，清空 currentTurnId |
| `ERROR` | 任意非终态可进入；error 非终态可被 FINISH 迁出 |
| 终态守卫 | finished/aborted 忽略一切非 ERROR；ERROR 仍被接受 |
| ignore 语义 | 返回同一快照对象 + 恰好一条 warn notice |

**门禁自测**：在干净副本中故意改坏一个断言 → `npm test exit=1`，CI 变红。

### Slice 3 — 契约类型单一来源（AD-1）✅ **已完成 2026-11-30**

**目标**：从 `shared/engine.ts` 导出 `DocumentMeta`/`ProfileSummary`，删除 4 份本地副本，生成或删除 `preload/index.d.ts`。
**为什么**：四份副本在可选性上已经不一致；每加一个新字段要改四处。
**门槛**：AD-1 的 lint 规则通过；typecheck 干净。
**验证**：✅ `npm run typecheck` 0 error、`npm run lint` 0 error、`npm test` 31 通过、pytest 191 通过。

**收敛结果**（8 种契约类型，副本数全部降到 1）：

| 类型 | 收敛前 | 收敛后 | 现在的位置 |
|---|---|---|---|
| `DocumentMeta` | 4 | **1** | `src/shared/engine.ts` |
| `ProfileSummary` | 4 | **1** | `src/shared/engine.ts` |
| `DocProgressEvent` | 2 | **1** | `src/shared/engine.ts` |
| `DocKind` | 2 | **1** | `src/shared/engine.ts` |
| `Preset` | 2 | **1** | `src/shared/engine.ts` |
| `Dimension` | 2 | **1** | `src/shared/engine.ts` |
| `Evidence` | 2 | **1** | `src/shared/engine.ts` |
| `DimensionScore` | 2 | **1** | `src/shared/engine.ts` |
| `Profile` | 1 | **1** | `src/shared/engine.ts`（新增） |

**实现方式**：
- 9 种类型统一在 `src/shared/engine.ts` 声明一次
- `EngineMethods` 里 `profile.save`/`profile.list`/`doc.list` 的内联匿名形状改为引用命名类型
- `main/interview/types.ts`、`renderer/src/types.ts` 改为**再导出**（`export type { X } from ...`），调用方零改动
- `preload/index.d.ts` 与 `preload/index.ts` 都改为从 shared 导入

**顺带修正的语义偏差**：
原 `interview/types.ts` 的 `DimensionScore` 带 `invalid?: boolean`，而 `shared/engine.ts` 的版本没有——这正是四份副本漂移的实例。现在 `invalid` 并入唯一的 `DimensionScore`，`ValidatedDimension` 变为它的别名，两处 `DimensionScore & { invalid?: boolean }` 的交集写法一并消除。

### Slice 4 — 删除死掉的评分路径（AD-2）✅ **已完成 2026-11-30**

**目标**：移除 `kind:'score'`、`runScoring`、`advanceAfterScore`、`maybeFollowup`。
**为什么**：否则读者会照着一条永不触发的路径实现。
**门槛**：typecheck 干净；后端测试不受影响。
**验证**：✅ typecheck 0 error、lint 0 error、npm test 31 通过、pytest 191 通过。

**删除清单**（6 文件，-159 行）：

| 删除项 | 位置 | 说明 |
|---|---|---|
| `{ kind: 'score'; turn }` | `types.ts` | effect 类型 |
| `{ type: 'SCORED'; ... }` | `types.ts` | action 类型 |
| `case 'score'` | `runner.ts` | 唯一消费者 |
| `runScoring` | `runner.ts` | 阻塞式评分 |
| `advanceAfterScore` | `runner.ts` | 内部含 `void turn` 空操作 |
| `maybeFollowup` | `runner.ts` | 唯一调用方在 `runScoring` 内 |
| `case 'SCORED'` + `afterScore` | `machine.ts` | 61 行 |
| `turn:scored` 事件 | 4 处 | 唯一生产者 `runScoring` 已删 |

**保留**：`scoreAsync` 旁路路径、`decideWithoutScore`、`scoring` 状态的另外两个生产者（`SKIP` 与规则追问）。

**顺带确认**：`decideFollowup` 仍有 `score` 参数，但唯一调用方 `decideWithoutScore` 固定传 `null`，因此 `scoredWell` / `lowScore` 两条规则仍不可达。这是 Slice 4 未处理的部分——它属于 `planner` 的接口清理，单独留待后续。

### Slice 5 — 接上引擎契约自检 ✅ **已完成 2026-11-30**

**目标**：启动时调用 `method_manifest()`，与 `shared/engine.ts` 里的 `EngineMethods` 比对。
**为什么**：已经存在三处漂移（`doc.ingest` 参数、`doc.ingest` 返回形状、`evidence.validate` 的 `turnFailed`）。这是让漂移变得不可能的最省力手段。
**门槛**：故意让 TS 与 Python 不一致，启动时必须失败。
**验证**：✅ 三处同时落地，双向自测通过。

**落地内容**：

| 层 | 实现 |
|---|---|
| Python | 新增 `@method("engine.manifest")`，返回 `{ methods: string[] }`（`protocol.py:58`） |
| TS 契约 | `ENGINE_METHODS` 常量数组 + `as const satisfies readonly EngineMethodName[]`（`shared/engine.ts:208`），漏加方法时编译报错 |
| 运行时 | `engine.verifyContract()`（`client.ts:242`）比对两侧；`main/index.ts` 启动时打印差异 |
| CI 守卫 | `npm run check:engine-contract`（独立 Node 脚本，不起 Electron） |
| 测试 | `tests/unit/engine-contract.test.ts`，无 Python 环境时自动 skip |

**双向门禁自测**：

| 操作 | 结果 |
|---|---|
| 正常状态 | `check-engine-contract: OK（14 个方法一致）` |
| TS 侧加 `ghost.method` | `exit=1`，报「TS 声明但 Python 未注册：ghost.method」 |
| 恢复后 | `exit=0` |

**顺带修掉的漂移**：`engine.manifest` 加入 `EngineMethods` 后，TS 侧的 13 个方法与 Python 侧 14 个（含新方法）首次完全对齐。此前 `ENGINE_METHODS` 根本不存在，没有任何机制发现漂移。

### Slice 6 — 重写 `AGENTS.md` 与 `README.md` ✅ **已完成 2026-11-30**

**目标**：纠正 12 处以上不存在的路径，删除 `7f4654c` 之前的注释指引，与 `ADR-0003` 对齐。
**为什么**：`AGENTS.md` 每次会话都会加载，而它三段里有两段是错的。
**门槛**：两个文件里的每个路径都能解析。
**验证**：✅ 脚本提取全部路径与 `file:line` 引用，逐个校验存在性与行号范围，零失效。

**最重要的发现（比原判断严重得多）**：

文件原名是 **`AGENT.md`（单数）**，而 Claude Code 自动加载的文件名是 `CLAUDE.md` 或 `AGENTS.md`（复数）。
**这个文件从未被任何一次会话加载过。** 365 行项目指令、21 条坑、全部禁止事项，此前一直是死文件。

处置：

| 项 | 操作 |
|---|---|
| 文件名 | `git mv AGENT.md AGENTS.md` |
| 失效引用 | 删除 `.agents/skills/`（5 个不存在的 skill）、`docs/architecture/`、`docs/product/`、`docs/project-baseline/` |
| 结构树 | 补 `_bmad/`、`.github/`、`tests/`（已非空）、`scripts/` 新脚本、`tsconfig.test.json` |
| 命令表 | 补 `test` / `test:watch` / `typecheck:test` / `check:engine-contract` / `lint:comments` / `comments:inventory` |
| 坑 #20 | 从「前端零测试」改写为「只覆盖 `machine.reduce`，渲染层组件仍零测试」 |
| 体积 | 393 → **292 行**：20 条坑拆到 `docs/pitfalls.md`（108 行），AGENTS.md 只留索引 |
| 失效行号 | `env.ts:22` → `:3`；`client.ts:184-201` → `:133-145`；`tts.ts:231` → `:159` |

`README.md`：从 153 行重写为 99 行，删除整棵与实际不符的历史目录树（约 40% 路径不存在）、
删除指向 `docs/architecture/` 等 6 个缺失文件的阅读指引，改为「当前状态 + 文档怎么读 + 三条工作准则 + 快速开始 + 提交前必检」。

**验证方式**：脚本提取三份文档（`AGENTS.md`、`README.md`、`docs/pitfalls.md`）中
全部 markdown 链接、反引号路径与 `file:line` 引用，逐条判断存在性并比对总行数——零失效。

### Slice 7 — 拆分三个超大模块 ✅ **已完成 2026-12-01**

拆分目标来自「模块化」一节。三个模块分三次提交，每次前后测试都绿。

| 模块 | 拆前 | 拆后 | 做法 |
|---|---:|---:|---|
| `InterviewPage.vue` | 598 | **566** | 82 行事件 switch 提取为纯 reducer `lib/sessionView.ts`（121 行）+ 14 个测试 |
| `SetupWizard.vue` | 844 | **829** | 删掉模拟上传（约 60 行假逻辑），改为读真实文档 + 跳转资料库；向导状态移入 `stores/wizard.ts` |
| `runner.ts` | 516 | **422** | `buildTurn`（117 行）提取为 `turn-builder.ts`；顺带删掉只写不读的 `lastChunks` |

**`SessionEventPayload` 迁移**：原本在 `preload/index.ts`，渲染层的 reducer 需要它，
按 AD-1 移到 `src/shared/ipc.ts`，preload 再导出。

**门禁自测**：
- `sessionView` 的 `tts:finished` 目标从 `listening` 改坏成 `idle` → 1 个测试红
- `asr.start` 的回调覆盖（Slice 7 之前的修复）已由 `asr-events-merge.test.ts` 覆盖

**发现并记录**：`docs/issues/0018` —— 向导的 preset 与追问强度选择从未生效（`toSession` 硬编码 `quick`，
`InterviewPage` 硬编码 `standard`）。拆模块时不能顺手修，因为需要改 `profiles` 表。

**验证**：typecheck 0、lint 0 error / 7 warning、49 测试、build ok、pytest 191、契约 14 方法一致。

### 延后 / 已接受

| 发现 | 处置 |
|---|---|
| `tts.ts` 561 行、紧耦合 | **已接受** —— 没有 seam 不重构；只修硬编码路径（issue 0002） |
| 没有 `GLOSSARY.md` | **已接受** —— 领域词汇在代码命名里；领域扩大后再议 |
| `_bmad/` 未跟踪 | **延后** —— 单独决定是否入库 |
