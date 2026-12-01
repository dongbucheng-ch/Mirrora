# 前端业务重建 · 后端业务模型、能力还原与 ADR 一致性

- 状态：**Design 已收口（2026-12-01）**，作为 Plan 输入基线；具体实现约束见 [`frontend-plan-decisions.md`](./frontend-plan-decisions.md)
- 日期：2026-12-01（修订 4，Design 收口）
- 性质：只读审计。未修改业务代码、Schema、IPC 契约、FSM、ADR、SPEC 或 Ticket
- 裁定依据：本轮 Q2–Q6、U-UI-01～U-UI-18、P-UI-02～P-UI-04 裁定（2026-12-01）
- 配套文档：[`frontend-target-flow.md`](./frontend-target-flow.md)、[`frontend-plan-decisions.md`](./frontend-plan-decisions.md)

## 〇、本轮裁定落点

| 编号 | 裁定 | 落点 |
|---|---|---|
| U-UI-01 | 纠正问题引用，不作为待裁定 | §一 已纠正；C-UI-01 改为「指令失效引用」 |
| U-UI-02 | `workspaceId` 唯一业务主标识，`profileId` 仅历史兼容 | §二、§六、target §三 |
| U-UI-03 | 本轮不定义「偏技术/偏结构」映射 | DG-UI-01 保留，不实现 |
| U-UI-04 | 批准删除 `SessionsPage`/`SetupWizard`，但须承接有效能力 | target §二、§六 |
| U-UI-05 | 批准四项收敛，但每入口须写明职责/归属/可执行操作 | target §二 |
| U-UI-06 | 不允许 Workspace 内无提示编辑全局 Scenario | target J3、§二 |
| U-UI-07 | 部分报告入口在 Workspace 详情内的会话记录详情页 | target J9、§二 |
| U-UI-08 | `finished`=答完，`closed`=主动结束；Renderer 不得用 idle 替代业务终态 | target J8、G-16 |
| U-UI-09 | 有 Session/Report 默认 `CONFLICT`，force 需二次确认且后端独立检查 | §九 规则 10、G-18 |
| U-UI-10 | 会话级快照，全局设置只作新建默认值 | DG-UI-09、target J6 |
| U-UI-11 | 先补 Design，问答库保留为产品能力 | DG-UI-10、DG-UI-13 |
| U-UI-12 | 「从简历模板开始」并入 Workspace 创建流程 | target J2 |
| U-UI-13 | 新增只读 `scenario.usage`（输入 scenarioId，输出引用该场景的 Workspace 列表；只读；编辑后仅可刷新，不自动改绑定）；IPC/引擎/查询实现在 Plan 定 | §四、DG-UI-14、Ticket 32 |
| U-UI-14 | 部分报告门槛：≥1 题有答案且评分开启 | target J9 |
| U-UI-15 | 简历模板：应用内置结构化模板 + 用户填写，不联网；资料归属新 Workspace，不重引入 Profile | target J2 |
| U-UI-16 | 问答材料：用户友好的 Markdown 导入 + 内部结构化存储 | DG-UI-13、Ticket 24 |
| U-UI-17 | Session 创建即固化实际评分配置；`created`（即裁定所称 draft）/未开始也固化；仅新 Session 用新默认值 | DG-UI-09、Ticket 27、target J6 |
| U-UI-18 | 存在**任何** Session/Report 即默认 CONFLICT，不限终态（FSM 无 `draft`，对应 `created`） | G-18、Ticket 23、target J13 |

## 一、权威资料与口径

| 类别 | 权威来源 | 本次用法 |
|---|---|---|
| 产品决策 | `docs/records/2.1-grilling-review.md` §0.9.20 | 业务规则 |
| 架构决策 | `docs/decisions/0017`–`0031` | **ADR-0017 为权威，不重新 Grilling** |
| 目标规格 | `docs/records/2.1-target-workflow-design.md` | 目标行为 |
| 行为基线 | `docs/records/0.3-behavior-baseline.md`、`docs/baseline/` | 现状事实 |
| 代码 | `src/main`、`src/renderer`、`backend/app` | 实际实现 |
| 计划 | `.scratch/mirrora-refactor/issues/` | 已交付切片 |

### C-UI-01（已纠正，非待裁定）

任务指令 §5.3「面试页面特别要求」要求「必须符合已经批准的 R11-13 设计」。

- R11-13 已于 2026-12-01 由用户裁定**撤回**：不取代 Q10-1、不进入目标设计。
- 撤回依据：`docs/records/2.1-grilling-review.md` §0.9.19.7（第 1649 行）、§0.9.20（第 1656、1672、1674 行）。
- 该 R11-13 对应的 ADR-0032 已删除；按 ADR 编号「递增不复用」规则，**0032 空号不再使用**。`docs/decisions/` 现有序号止于 0033（ADR-0033 问答材料格式与 `qa_hit` 快照，2026-12-01 新增，与本条无关）。
- **结论**：该指令引用失效。面试页按 Q10-1 / ADR-0028 / ADR-0030 现行语义（分块流式、首声 1–3s、题面可提前上屏）处理。不新增待裁定项。

### C-UI-02（已由 U-UI-02 关闭）

Profile 与 Workspace 双轨：`workspaceId` 为唯一业务主标识，`profileId` 仅在 `documents`/`qa_items`/`sessions` 的 `NOT NULL` 外键上作历史兼容镜像（ADR-0017 Q49）。本轮所有页面、通道入参以 `workspaceId` 表达归属。

## 二、核心业务实体

| 实体 | 业务含义 | 归属主体 | 可修改 | 只读 |
|---|---|---|---|---|
| Workspace | 一个目标岗位的准备空间，拥有资料与多轮会话 | 顶层 | 名称、绑定场景 | — |
| Scenario | 可复用的面试场景配置，**全局共享** | 全局 | 配置（影响所有引用者） | 历史会话中的快照 |
| Document | 归属某 Workspace 的 JD/简历/QA 资料 | Workspace | 可删可重导 | 已入库内容的来源记录 |
| Chunk | 资料切片，检索单位 | Document | 随文档重建 | — |
| QAItem | 问答材料条目（**目标能力**，当前 CSV/导入链路未实现） | Workspace | 待 Design | — |
| Session | 一次面试 | Workspace | 状态由 FSM 驱动 | 终态后只读 |
| QuestionIntent | 考察意图 | Session | 状态机驱动 | 终态后只读 |
| Turn | 一轮问答 | Session | 答案写入一次 | 提交后只读 |
| TurnScoreV2 | 一轮的动态维度评分 | Turn | 写入一次 | 只读 |
| Report | 一次会话的复盘报告 | Session | 仅生成状态 | ready 后只读 |

**关系**：

```
Workspace 1 ──< Document 1 ──< Chunk
    │ 1
    ├── scenario_id ──> Scenario（全局，可变；Session 存快照）
    │ 1
    └──< Session 1 ──< Turn 1 ──< TurnScoreV2
              │ 1
              ├──< QuestionIntent
              └── 0..1 ──> Report
```

**权威规则**（ADR-0017，不得改）：
- 一个 Workspace 可创建多轮 Session
- 一个 Workspace 同时绑定一个 Scenario，可主动更换
- 更换场景后新会话用新场景，历史会话保留创建时快照
- 资料必须归属 Workspace，无全局资料池
- Scenario 全局共享，Workspace 只持引用
- 全局只允许一个 active Session

## 三、业务生命周期

### A. 面试空间

创建（空白 / 导入已有资料 / 从简历模板开始）→ 绑定场景 → 导入资料 → 查看 → 更换场景 → 查看历史会话 → 删除

删除规则（U-UI-09 / U-UI-18 裁定）：
- 关联口径以 ADR-0017 决策 1 原文为准：**存在 Session/Report 即默认 `CONFLICT`，不限定 Session 状态**
- `created`/`preparing`/`asking`/`listening`/`transcribing`/`evaluating`/`finished`/`closed`/`interrupted`/`failed` 任一状态都不能绕过检查（FSM 无 `draft`；用户表述中的「draft」在本系统对应 `created`）
- 存在 Report 同样默认 `CONFLICT`
- 显式 `force=true`：先展示资料/会话/报告/评分级联影响，二次确认后才执行
- **后端必须独立执行关联检查**，不依赖前端
- 不得把终态 Session 视为可忽略的历史数据

### B. 面试场景

列表 → 详情 → 编辑配置（**全局操作**）→ 被空间引用 → 新会话读取当前配置 → 历史会话读快照

配置项（`config_json`）：`interview_config`（时长/题数/追问深度）、`objectives`、`dimensions`、`follow_up_rules`、`scoring`。
**「难度：偏技术/偏结构」未定义**（U-UI-03：本轮不定义，见 DG-UI-01）。

### C. 资料

导入 → 解析 → 切片 → 索引（FTS5）→ 检索 → 更新/删除 → 重导入

类型 `jd` / `resume` / `qa`。归属 Workspace，按 `source_path` 去重替换。
**`qa` 当前无可用链路**（DG-UI-10），产品保留该能力（U-UI-11）。

### D. 面试会话

创建（保存 Scenario 与 `effective_config` 快照）→ 启动 → 出题 → 语音 → 展示/播放 → 作答 → ASR → 追问 → 下一题 → 终态

四终态与语义（U-UI-08）：

| 终态 | 触发 | 语义 |
|---|---|---|
| `finished` | 答完最后一题，FSM 自动 `FINISH` | 面试自然完成 |
| `closed` | 用户点「结束面试」并二次确认 → `CLOSE` | 用户主动提前结束 |
| `interrupted` | 意外中断，下次启动归一 | 非正常中断 |
| `failed` | 不可恢复错误 | 失败 |

已裁定规则：
- 不支持断点续面；用户退出需二次确认，确认后 `closed`
- 历史进入中断会话：只能查看或重新开始；重新开始创建新 Session，历史保留
- `interrupted` 不自动生成报告
- 用户可主动生成部分报告，只分析已完成问答，标记 `partial`
- 评分是可选能力；评分关闭时不产生分数
- 评分是否开启由 **Session 创建时的配置**决定（U-UI-10 / U-UI-17）：
  - Session 创建时即固化实际评分配置（含是否开启及相关有效配置）
  - 即使仍为 `created` 尚未开面，也不受之后全局默认值变化影响
  - 只有新创建的 Session 才采用新的全局默认值

### E. 报告

评分开启 + `finished` → `pending` → `generating` → `ready`/`failed`
评分关闭 → `not_applicable`
`closed` 可生成部分报告；`interrupted` 需手动
失败重试：自动 1 次 + 手动（O-05）
`session.save` 不写 `report_status`/`report_error`，报告有独立生命周期

## 四、后端业务能力清单

状态口径：**A** = 已实现且已接线；**B** = 已实现但未接线；**C** = 仅有设计；**D** = 尚未定义

| 业务能力 | 后端入口 | 输入 | 输出 | 状态变化 | 持久化 | 状态 |
|---|---|---|---|---|---|---|
| 工作区列表 | `workspace.list` → `workspace:list` | — | Workspace[] | — | 读 | A |
| 工作区创建 | `workspace.save` → `workspace:save` | name, scenarioId | Workspace | — | 写（同事务写 mirror profile） | A |
| 工作区改名/换绑 | `workspace.save`（带 id） | id, name, **scenarioId 必须完整传** | Workspace | — | 写 | **A 但省略 scenarioId 等于解绑**（G-24） |
| 工作区删除 | `workspace.delete` → `workspace:delete` | workspaceId, force | deleted | — | 写 | **A 但依赖检查漏 sessions/reports**（G-18） |
| 场景列表 | `scenario.list` → `scenario:list` | — | Scenario[] | — | 读 | A |
| 场景详情 | `scenario.get` → `scenario:get` | scenarioId | Scenario | — | 读 | A |
| 场景创建/编辑 | `scenario.save` → `scenario:save` | name, version, config | Scenario | — | 写 | A（编辑入口无页面） |
| 场景引用查询 | `scenario.usage`（**U-UI-13 裁定新增**，实现待 Plan） | scenarioId | 引用该场景的 Workspace 列表 | — | 读 | **C 已裁定能力，未实现**（DG-UI-14） |
| 场景「难度偏向」 | 无 | — | — | — | — | **D 本轮不定义**（U-UI-03） |
| 资料导入（单文件） | `doc.ingest` → `doc:ingest` | profileId, kind, path | documentId, chunkCount | doc ready | 写 | A（**用 profileId，契约缺口 G-07**） |
| 资料导入（目录） | `doc.ingestFolder` → `doc:ingestFolder` | profileId, kind, path | imported[]/failed[] | doc ready | 写 | A |
| 资料列表 | `doc.list` → `doc:list` | profileId | DocumentMeta[] | — | 读 | A |
| 资料删除 | `doc.delete` → `doc:delete` | documentId | deleted | 删行 + 清 FTS | 写 | A |
| 资料预览 | `doc.preview` → `doc:preview` | documentId | chunks | — | 读 | A（页面无调用方） |
| 问答材料导入/解析/配对 | 无 | — | — | — | — | **D `ingest/qa.py` 为 0 字节；`service.py:116` 写死 `qa_count=0`**（DG-UI-10） |
| 检索 | `retrieval.search` → `retrieval:search` | profileId, query, kinds, topK | chunks[] | — | 读 | A |
| 会话创建 | `session:start` | profileId, preset, followupLevel, withVoice | sessionId | created→preparing | 写（经队列） | **A 但缺 workspaceId/scenarioId/scoringEnabled**（G-01） |
| 会话作答 | `session:answer` | sessionId, text, source | accepted | listening/asking→evaluating | 写 | A |
| PTT | `session:pttDown` | sessionId | accepted, state | asking→listening | — | A |
| 会话关闭 | `session:close` | sessionId | closed | →closed | 写 | A |
| 会话结束 | `session:end` | sessionId, reason | reportId（模板串） | →finished | 写 | **A 但 reportId 占位且 renderer 无调用方**（G-06/G-16） |
| 会话列表 | `session.list` → `session:list` | limit, offset, workspaceId | SessionRecord[] | — | 读 | A |
| 会话详情 | `session.get` → `session:get` | sessionId | session+turns+scores | — | 读 | **A 但不返回 report_status**（DG-UI-15） |
| 场景快照固化 | `session.save` 的 `scenarioSnapshot` | — | — | — | 写 | **B 主进程从不传**（G-02） |
| 生效配置固化 | `session.save` 的 `effectiveConfig` | — | — | — | 写 | **B 主进程从不传**（DG-UI-09） |
| 意图持久化 | `intent.save/update/list` | intents[] | saved | Intent 状态 | 写 | **B 主进程从不调用**（G-03） |
| Blueprint/Window 持久化 | `session.save` 的 `blueprint`/`current_window` | — | — | — | 写 | **B 从不写入** |
| 报告生成流水线 | `runReportPipeline` | deps | status | pending→ready/failed | 写 | **B 无调用方**（G-04） |
| 报告读取 | `report.get` → `report:get` | sessionId | ReportView | — | 读 | A |
| 报告写入 | `report.save` | status, payload, md | saved | report_status | 写 | A（仅引擎侧） |
| 报告重试/手动生成 | 无 | — | — | — | — | **C 设计有（O-05/Q7-b），无通道**（DG-UI-06） |
| 部分报告标记 | `partial` 列 + `payload.partial` | — | — | — | — | **B 字段有，生成不写** |
| 会话启动归一 `interrupted` | 无 | — | — | — | **写** | **B `INTERRUPT` 无派发点**（G-23） |
| 退出置 `interrupted` | 无 | — | — | — | 写 | **B `before-quit` 只 flush**（G-23） |
| 单活跃会话校验 | 无 | — | — | — | — | **B 无任何校验**（G-19） |
| 持久化失败通知 | 无 | — | — | — | — | **B 只 `console.warn`**（G-22） |

## 五、当前前端页面清单

> 口径：`src/renderer/src/pages/` 下 8 个页面文件 + `settings/` 下 5 个子页 = 13 个页面单元。下表按页面文件列。

| 页面 | 文件 | 当前职责 | 问题 |
|---|---|---|---|
| 工作区列表 | `WorkspacesPage.vue` | 空间列表、新建空间/场景弹窗、进入、删除 | 「进入」跳记录页；无资料区、无场景绑定/切换、无开始面试；改名传参不完整会解绑场景（G-24，当前无调用方故未暴露） |
| 会话（欢迎页） | `SessionsPage.vue` | 「mirora」式欢迎页 + 资料库入口 + 从简历模板开始 + 档案列表 | **不是业务页面**；把 Profile 当 Session（G-08） |
| 面试记录 | `SessionRecordsPage.vue` | 按工作区过滤的会话列表 + 只读回看 | 无「重新开始」；无报告入口（`hasReport` 恒 false）；无部分报告入口 |
| 面试 | `InterviewPage.vue` | PTT、ASR、TTS 播放、题面流式 | 无场景/剩余题/评分状态；完成不跳转；离开无拦截 |
| 报告 | `ReportPage.vue` | 总分、维度、证据、覆盖 | 无重试；报告永不 ready |
| 资料 | `RagPage.vue` | 资料列表、导入、删除、预览 | 用 `profileId`；不感知当前 Workspace |
| 设置 | `SettingsPage.vue` + 5 子页 | 模型/Key、知识库、代理、快捷键、通用 | 通用页有评分/追问开关（全局） |
| 向导 | `SetupWizard.vue` | 3 步：准备资料 → 面试配置 → 命名开始 | 走 Profile 体系；与 Workspace/Scenario 不对齐 |

**导航（ActivityBar）**：`NAV` 5 项（工作区/会话/记录/面试/资料）+ 底部设置按钮 = 6 个入口（`ActivityBar.vue:24-30`）。

## 六、当前前端与后端不匹配的具体问题

| 编号 | 问题 | 证据 | 影响 | 类别 |
|---|---|---|---|---|
| G-01 | `session:start` 不带 `workspaceId`/`scenarioId`/`scoringEnabled`，快照永不固化 | `src/main/ipc/interview.ts:91` 入参仅 4 字段 | 会话无法归属空间；报告无场景版本 | 实体关系表达错误 |
| G-02 | `scenario_snapshot` 列存在但从不写入 | `grep -rln scenario src/main` 仅 3 文件；`runner.ts:121-153` payload 无该字段 | 历史会话失去配置依据 | 数据持久化闭环缺失 |
| G-03 | Blueprint/Intent 永不落库 | `intent.save` 无主进程调用方 | 覆盖统计恒为空 | 后端能力未接线 |
| G-04 | 报告流水线未接线 | `runReportPipeline` 只在 `pipeline.ts:27` 定义 | 报告永不生成 | 后端能力未接线 |
| G-05 | 无 `report:retry` 通道 | `grep report:retry src` 为空 | O-05 的手动重试无法实现 | 页面缺失 |
| G-06 | `session:end` 返回 `report-${sessionId}` 占位 | `src/main/ipc/interview.ts:189` | 前端拿到假 id | 状态展示错误 |
| G-07 | `doc.ingest` 用 `profileId`，与 `workspace_id` 双轨 | `src/shared/engine.ts:123-137` | 资料归属语义分裂 | IPC 契约不匹配 |
| G-08 | `SessionsPage` 把 Profile 当 Session | `stores/sessions.ts:25` | 概念混淆 | 实体关系表达错误 |
| G-09 | 导航三入口（会话/记录/面试）语义重叠 | `ActivityBar.vue:24-30` | 用户不知该点哪个 | 页面导航不符合业务生命周期 |
| G-10 | 向导用 Profile 体系 | `SetupWizard.vue` 调 `createProfile` | 走不到 Workspace/Scenario | 操作顺序错误 |
| G-11 | 资料页不感知当前 Workspace | `RagPage.vue:74` 读 `state.activeProfileId` | 导入到错误归属 | 页面归属错误 |
| G-12 | 报告页无「重新生成」入口 | `ReportPage.vue` 只有 `loadReport` | 失败后无出路 | 页面缺失 |
| G-13 | 面试页不显示场景、剩余题、评分开关 | `InterviewPage.vue` 无相关字段 | 用户不知当前配置 | 状态展示错误 |
| G-14 | 场景无「难度偏向」配置 | `config_json` 无该字段 | U-UI-03 本轮不定义 | 后端能力缺失 |
| G-15 | 会话详情无法区分「重新开始」与「只读」 | 记录页只有只读回看 | 中断语义未表达 | 历史数据只读规则缺失 |
| G-16 | 「结束面试」走 `session:close`→`closed`；`session:end`(FINISH) 无调用方；`session:finished` 不跳报告 | `InterviewPage.vue:389`；`sessionView.ts:212-216` | 正常答完与主动放弃在 UI 上无区别；报告入口永不出现 | 前端交互缺口 |
| G-17 | 离开面试页无二次确认，且返回会重新 `session:start` | `InterviewPage.vue:356` 在 `onMounted` 无条件调用；`router/index.ts:31` 无拦截 | 违反 ADR-0017 规则 7；同时存在两个 active Session，违反规则 4 | 前端交互缺口 + 实现缺口 |
| G-18 | `workspace.delete` 的 `dependent_counts` 只统计 documents/qa_items | `repository_workspace.py:62-69` | 有面试历史的空间可被无提示删除 | 实现缺口（违反规则 10） |
| G-19 | `session:start` 后端只校验 API Key，无资料/场景/单活跃校验 | `interview.ts:95` 后直接 `startSession` | 前端绕过即产生无资料或并发会话 | 实现缺口（违反规则 4） |
| G-20 | 场景配置对面试零影响：`startSession` 不读 `config_json`，Prompt 不含 objectives/dimensions/seniority | `runner.ts:227-232`；`prompts.ts` 无 scenario 引用 | 「创建/绑定场景」业务上完全无效 | 后端能力未接线 |
| G-21 | 多选文件导入只暴露首个错误，成功文件结果被丢弃 | `doc.ts:53-85` | 用户看到「失败」，实际部分已导入；重试造成重复 | 异常处理缺失 |
| G-22 | 会话持久化最终失败只 `console.warn` | `runner.ts:163-166`；`persist.ts:9` 4 次尝试 | 用户以为已保存，重启后缺失 | 异常处理缺失 |
| G-23 | ADR-0021 决策 2/5 未实现：`INTERRUPT` 无派发点，`before-quit` 只 `flushPersistence()` | `grep INTERRUPT src/main` 仅 types/machine；`index.ts:289-305` | `interrupted` 实际不可达；重启后残留非终态 | 实现缺口（违反规则 8） |
| G-24 | `workspace.save` 不支持部分更新：省略 `scenarioId` 等同解绑（`raw.get("scenarioId")` → None → `UPDATE workspaces SET scenario_id = NULL`） | `handlers_workspace.py:33`；`service_workspace.py:44,59`；`stores/workspaces.ts:76-77` 的 `renameWorkspace` 正只传 `{id, name}` | 改名会静默清空场景绑定（当前 `renameWorkspace` 无调用方，属潜伏缺陷）；且 `update_workspace` 不更新 mirror profile，`profiles.name` 会滞留旧名 | IPC 契约不匹配 |

## 七、ADR-0017 一致性检查表

口径：**规则**取自 ADR-0017 决策 1–5；**实现**为代码事实；**结论** ∈ {一致, 部分一致, 不一致}；**分类** ∈ {无缺口, 实现缺口, 契约缺口, 前端交互缺口, 迁移缺口}。

| # | ADR-0017 已裁定规则 | 当前实现 | 结论 | 差异 | 分类 | 缺口编号 |
|---|---|---|---|---|---|---|
| 1 | Workspace 是唯一业务归属主体，Profile 仅兼容镜像 | 创建 Workspace 同事务写同 id mirror（`service_workspace.py:70-74`）；迁移按 profile id 回填 workspaces | **部分一致** | 读路径仍以 `profileId` 为入参（`doc.ingest/list`、`retrieval.search`、`session:start`）；写路径未强校验 `workspace_id` 非空（列可空） | 契约缺口 + 实现缺口 | G-07、DG-UI-16 |
| 2 | Scenario 全局共享，Workspace 只持引用 | `workspaces.scenario_id` FK `ON DELETE SET NULL`（`002:17`）；无场景复制 | **部分一致** | 换绑无「影响新会话而非历史」提示；`workspace.save` 省略 `scenarioId` 会静默解绑 | 前端交互缺口 + 契约缺口 | G-24、U-UI-06 |
| 3 | Session 创建时保存 Scenario 与 `effective_config` 快照 | `sessions` 有 `scenario_snapshot`/`effective_config` 列；`session.save` 支持写；主进程 payload 不含 | **不一致** | 两列永远为 NULL；`startSession` 不读场景 | 实现缺口 | G-01、G-02、DG-UI-09 |
| 4 | 全局只允许一个 active Session | `runners` 是 Map，可并存；`startSession` 不检查 | **不一致** | 无任何单活跃校验；前端返回面试页会再建一个 | 实现缺口 + 前端交互缺口 | G-17、G-19 |
| 5 | 四终态 finished/closed/interrupted/failed，无 paused/resume | `machine.ts:37` `TERMINAL` 四值；无 `paused`/`SKIP`/`aborted` 动作 | **一致**（状态定义） | 但 `interrupted` 不可达（规则 8） | 无缺口（定义）/ 见 #8 | — |
| 6 | 不支持暂停与断点续面 | 无 resume 路径；历史进入只读或重新开始 | **一致** | — | 无缺口 | — |
| 7 | 用户退出需二次确认，确认后转 `closed` | 仅「结束面试」按钮有 `window.confirm`；导航切换与关闭窗口无拦截 | **部分一致** | 离开不确认、离开也不 `close`，会话滞留 Main | 前端交互缺口 | G-17 |
| 8 | 意外中断下次启动归一 `interrupted`；`before-quit` 置 `interrupted` | `INTERRUPT` 动作存在但无派发点；`before-quit` 只 `flushPersistence()` | **不一致** | `interrupted` 不可达 | 实现缺口 | G-23 |
| 9 | 历史 `aborted` 保留原始状态，不映射 | `legacy.py:3-21` `CURRENT_STATES` 不含 `aborted`；`mark_legacy` 打标；`test_legacy_read.py:42-48` 断言原值 | **一致** | — | 无缺口 | — |
| 10 | 有 Session/Report 时默认 `CONFLICT`，`force=true` 且二次确认才级联 | `dependent_counts` 只查 documents/qa_items（`repository_workspace.py:62-69`） | **不一致** | 有会话历史的空间可被直接删除；force 只检查资料 | 实现缺口 | G-18 |
| 11 | 旧 `turn_scores` 只读，新评分写独立新表 | `turn_scores_v2` 独立表（`003:35-58`）；`list_legacy_scores` 只 SELECT 旧表 | **一致** | — | 无缺口 | — |
| 12 | `session.save` 不写 `report_status`/`report_error` | `service_session.py`/`repository_session.py` 无该字段 | **一致** | — | 无缺口 | — |

**统计**（12 条）：一致 5（#5、#6、#9、#11、#12）；部分一致 3（#1、#2、#7）；不一致 4（#3、#4、#8、#10）。其中 #2 除「部分一致」外还含一条契约缺口（省略 `scenarioId` 即解绑，G-24）。

**迁移口径补充**：ADR-0017 中标注「Q38/Q39/Q44/Q49/Q53/Q56/Q57」的迁移细节已由 002/003/006/007 实现；`documents.workspace_id` 回填仅对 `profile_id IN workspaces` 生效，未归属旧资料保持 NULL（由 Ticket 19 以「未归属」只读呈现），**不构成迁移缺口**。

## 八、已裁定规则与实际实现差异表

按「规则来源 → 裁定内容 → 实现 → 差异 → 分类 → 受影响 Ticket → 是否需新 Ticket」聚合。

| 规则来源 | 裁定内容 | 实现 | 差异 | 分类 | 受影响 Ticket | 新 Ticket |
|---|---|---|---|---|---|---|
| ADR-0017 #3 | Session 存 Scenario + effective_config 快照 | 列存在、从不写 | 快照缺失 | 实现缺口 | 03、04 | 是（24） |
| ADR-0017 #4 | 全局单 active Session | 无校验 | 可并发 | 实现缺口 | 06、04 | 是（24） |
| ADR-0017 #7 | 退出二次确认→closed | 仅按钮有确认 | 导航离开无拦截 | 前端交互缺口 | 06 | 是（27） |
| ADR-0017 #8 | 启动/退出归一 interrupted | 未实现 | `interrupted` 不可达 | 实现缺口 | 04、06 | 是（27） |
| ADR-0017 #10 / U-UI-09 | 有 Session/Report 默认 CONFLICT | 只查资料 | 可误删历史 | 实现缺口 | 02、03 | 是（31） |
| U-UI-08 | finished=答完，closed=主动；不得用 idle 替代 | renderer 只用 close；finished 只设 idle | 终态语义丢失 | 前端交互缺口 | 06、12、21 | 是（27） |
| U-UI-10 | 会话级评分快照，全局仅默认值 | 全局文件 + env | 历史评分规则随全局漂移 | 实现缺口 | 17、04 | 是（24） |
| U-UI-11 | 问答库保留为产品能力 | `qa.py` 空、`matchQa: undefined` | 能力缺失 | 实现缺口（须先 Design） | 18 | 是（29 先 Design） |
| U-UI-12 | 模板入口并入 Workspace 创建 | 在 `SessionsPage` 且走 Profile | 归属错误 | 前端交互缺口 | 03、18 | 并入 23 |
| ADR-0021 决策 3 | 超时/重试/epoch | timeout 30s/长任务 300s、持久化 50/150/400ms、`generation` 已有 | 一致 | 无缺口 | — | 否 |
| ADR-0024 #4/#5 | `resolveEffectiveConfig` 统一解析并随 Session 保存 | 无解析器；`effective_config` 从不写 | 配置解析缺失 | 实现缺口 | 02、04、17 | 是（26） |
| O-05 / Q7-b | 报告重试 + 部分报告 | 流水线有、无调用方；无 `report:retry` | 报告链路断开 | 实现缺口 + 契约缺口 | 11、12 | 是（25） |

## 九、原有 Ticket 修改建议

不修改冻结的 Ticket 文件，仅给出建议内容。所有未兑现项由新票承接，**不重开已完成票**（保持 git 历史与验收记录可追溯）。

| Ticket | 现状 | 建议 | 承接票 |
|---|---|---|---|
| 02 Workspace/Scenario 建表与引擎 | done | **补**：`dependent_counts` 增加 sessions/reports；`workspace.save` 支持部分更新（G-24）；`scenario.usage`（DG-UI-14）另立 | 23、32 |
| 03 工作区通道与页面 | done | **补**：Workspace 详情页（概览/资料/场景/历史）、场景切换、开始面试入口、「从简历模板开始」并入创建流程 | 25 |
| 04 会话快照落库 | done | **补**：`SessionPersistPayload` 增 `workspaceId`/`scenarioId`/`scenarioSnapshot`/`effectiveConfig`/`scoringEnabled`；启动归一；`persist:failed` | 27、30 |
| 05 会话列表与只读回看 | done | **补**：「重新开始」、报告入口、部分报告入口、四终态分别展示 | 30、31 |
| 06 面试生命周期收口 | done | **补**：导航离开拦截、`finished` 进入完成流程、退出/启动归一 | 30 |
| 09 意图状态机与覆盖统计 | done | **补**：勾选了「意图落库」但主进程从不调用 `intent.save`（G-03），覆盖恒为空 | 33 |
| 11 报告存储与流水线 | done | **补**：流水线接入 `session:end`/`finished`；写 `partial`；`report_status` 超时兜底 | 29、31 |
| 12 报告页 | done | **补**：重试按钮；部分报告的「分析问答数」展示 | 29、31 |
| 17 评分与追问开关 | done | **补**：开关作为新建默认值落会话快照；面试页展示本轮是否评分 | 27 |
| 18 资料导入向导 | done | **改锚点**：向导删除后入口迁至 Workspace 详情；`qa` 类型置灰并说明 | 25、26 |
| 20 集成验证 | done | **重跑**：页面与流程变化后全量验收 | 34 |
| 21 端到端闭环 | done | **补**：新页面接 `AsyncState`；完成/部分报告路径纳入 | 34 |
| 22 设计令牌 | done | 无变化 | — |

## 十、新增 Ticket 必要性与依赖分析

| 编号 | 内容 | 必要性 | 依赖 | 类型 |
|---|---|---|---|---|
| 23 | Workspace 后端修正：`workspace.save` 部分更新语义（G-24）、改名同步 mirror、删除依赖检查补 sessions/reports（U-UI-18） | G-24、U-UI-18、ADR-0017 决策 1 | 无 | 实现 |
| 24 | 问答材料能力 Design 收口（归属/格式/解析/存储/检索/生成使用，Markdown 导入 + 结构化存储） | U-UI-11 / U-UI-16 | 无 | Design |
| 25 | Workspace 详情页：概览 / 场景查看与切换 / 开始面试入口；删除欢迎页与向导；导航收敛四项 | U-UI-04 / U-UI-05 / U-UI-06、G-09/G-10/G-11 | 23 | 前端 |
| 26 | 资料区：按空间导入、预览、删除；`doc` 契约改 `workspaceId`；逐文件结果 | G-07、G-21、U-UI-02 | 25 | 前端 + 契约 |
| 27 | `session:start` 扩参 `workspaceId`/`scenarioId`/`scoringEnabled`；场景快照与生效配置固化；单活跃校验 | G-01、G-19、G-02、U-UI-10/17、ADR-0017 #3/#4 | 25 | 契约 + 实现 |
| 28 | 场景配置真正生效：读场景 → 统一解析 → prompt/planner | G-20、ADR-0024 | 27 | 实现 |
| 29 | 报告流水线接入 `session:end`/`finished` + `report:retry` | G-04/G-05/G-06/G-12、O-05 | 27 | 契约 + 实现 |
| 30 | 会话终态与失败可见性：`finished` 流程、离开确认、启动/退出归一、`persist:failed` | G-16/G-17/G-22/G-23、ADR-0017 #7/#8、ADR-0021 | 27 | 实现 + 前端 |
| 31 | 部分报告：会话详情手动生成（门槛：评分开启且 ≥1 题有答案） | U-UI-07 / U-UI-14、Q7-b | 29 | 实现 + 前端 |
| 32 | 全局场景编辑与影响范围预览 + `scenario.usage` 只读查询（含 archived、带 status） | U-UI-06 / U-UI-13、P-UI-02/03 | 25、27 | 前端 + 实现 |
| 33 | 规划与覆盖落库：蓝图意图写入本轮会话、状态变化落库、报告按库中意图计算覆盖 | G-03、ADR-0029/0031；承接 Ticket 09 未兑现的「意图持久化」 | 27、29 | 实现 |
| 34 | 问答材料解析：标题即问题（ADR-0033 决策 1/2） | ADR-0033、U-UI-16、DG-UI-13 | 无 | 实现（后端） |
| 35 | 题库证据接线：`source=qa` 可用、`qaHit` 可算 | ADR-0033 决策 3/4、ADR-0023/0025、issue 0020/0021 | 无 | 实现 + 契约 |
| 36 | `qa_hit` 快照：落库与覆盖统计 | ADR-0033 决策 4、ADR-0031 边界 7/8 | 35 | 迁移 + 实现 |
| 37 | 整体集成验证与主链路重跑（Ticket 20 的重跑） | — | 26、28、29、30、31、32、33、34、35、36 | 验证 |

依赖图：

```
23 ──> 25 ──┬──> 26 ──────────────────────┐
           ├──> 27 ──┬──> 28 ─────────────┤
           │        ├──> 29 ──┬──> 31 ──┤
           │        │         └──> 34 ──┤
           │        └──> 30 ────────────┤
           └──> 32（另需 27）────────────┴──> 37

34（无阻塞）      35（无阻塞） ──> 36（另需 33 才可见覆盖数字）

24（Design，独立，不阻塞任何票）
```

- 可立即开始：23、24
- 关键边 1：`23 → 25`，先修后端语义再做详情页
- 关键边 2：`25 → 27`，必须先有详情页再改 `session:start` 契约
- 关键边 3：`27 → 32`，必须先有快照固化才允许全局场景编辑
- 关键边 4：`29 → 33`，报告先能生成，才能让覆盖统计有落点
- 关键边 5：`35 → 36`，先能让 `qaHit` 算对，再谈把它落成快照
- 关键边 6：`36 + 33`，`qa_hit` 提供了数据，但要让 `qaCoverage` 出现在报告里仍需 33 接线

## 十一、Design Gap 登记

| 编号 | 缺口 | 归属 | 关联 |
|---|---|---|---|
| DG-UI-01 | 场景「难度偏向」无字段、无 UI、无 Prompt 解析。**U-UI-03：本轮不定义映射，不得用 UI 选项伪装成已生效的能力** | Design 补充，实现留待后续票 | G-14、Ticket 32（只写禁止条款） |
| DG-UI-06 | `report:retry` 通道缺失 | IPC 契约（Ticket 29） | G-05、G-12 |
| DG-UI-09 | 无统一的配置解析入口，`effective_config` 从不写入；评分开关是全局配置无会话快照 | Main（Ticket 27/28） | ADR-0017 #3、U-UI-10 |
| DG-UI-10 | 问答材料无可用链路：`ingest/qa.py` 为 0 字节、`qa_count` 写死 0、`qa_items` 无读取方、`matchQa: undefined`。**U-UI-11：产品保留该能力，先补 Design**。Ticket 24 实测补充：**入库与检索链路其实可用**（qa chunks 能落库、能 FTS 检索、`kind` 能进 Prompt），断的是消费侧四段（B-1～B-4），见 `qa-material-design.md` §1.2 | Design 已交付待批（`docs/records/qa-material-design.md`） | U-UI-11、Ticket 24 |
| DG-UI-13 | 问答材料的归属、导入格式、解析、存储、检索、生成使用方式尚未设计。**Ticket 24 已产出设计（`docs/records/qa-material-design.md`，DRAFT 待审批）**：格式=标题即问题、存储=复用 chunks 不复活 `qa_items`、检索=统一 `retrieval.search`、证据=校验 qa chunks；四个开放问题待人工裁定 | Design（Ticket 24，设计已交付待批） | DG-UI-10 |
| DG-UI-14 | `scenario.usage` 未实现。**U-UI-13 已裁定新增只读方法**：输入 `scenarioId`，输出引用该场景的 Workspace 列表；只读；编辑后仅可刷新，不自动改绑定。IPC/引擎/查询实现在 Plan 定 | 引擎 + IPC（Ticket 32） | U-UI-13（已裁定） |
| DG-UI-15 | `session:get` 不返回 `report_status`/`report_error`/`partial`，会话详情无法判断报告状态 | 契约扩展（Ticket 29） | G-16 |
| DG-UI-16 | 读路径仍以 `profileId` 为入参（`doc.ingest/list`、`retrieval.search`、`session:start`），与 U-UI-02 不一致 | 契约变更（Ticket 26/27） | G-07、ADR-0017 #1 |

## 十二、已裁定问题的落点确认

U-UI-13～U-UI-18 已由用户裁定，不再是开放问题。下表只记录「裁定内容 → 需要实现或设计什么」，避免执行期再次争议。

| 编号 | 裁定 | 落地需要 | 归属 |
|---|---|---|---|
| U-UI-13 | 新增只读 `scenario.usage`：输入 `scenarioId`，输出引用该场景的 Workspace 列表及必要信息；只读；仅供编辑前影响提示；编辑成功后可刷新，**不得自动改其他 Workspace 的绑定** | 引擎方法 + IPC 通道 + 页面展示；具体方法与查询在 Plan 阶段设计 | Ticket 32（Plan 先定契约） |
| U-UI-14 | 部分报告门槛：≥1 题有答案且评分开启 | 主进程生成前校验；不满足时不展示生成入口 | Ticket 31 |
| U-UI-15 | 简历模板：应用内置结构化模板 + 用户填写个人经历/教育/项目/技能；**不联网**；成果归属新 Workspace；不重引入 Profile 主线 | 渲染层模板表单 + 拼装 Markdown → `doc:ingest`（kind=resume） | Ticket 25 |
| U-UI-16 | 问答材料：用户友好的 Markdown 导入格式 + 内部结构化存储 | Design 阶段定义格式与解析规则 | Ticket 24（Design） |
| U-UI-17 | Session 创建即固化实际评分配置；`created`/未开始也固化；仅新 Session 用新默认值 | `session:start` 写入 `effective_config`（含 scoringEnabled） | Ticket 27 |
| U-UI-18 | 存在任何 Session/Report 即默认 `CONFLICT`，不限终态 | `dependent_counts` 增加 sessions/reports 计数 | Ticket 23 |

### 裁定引出的实施事实（本轮核对）

| 事实 | 证据 | 对裁定的影响 |
|---|---|---|
| FSM **没有 `draft` 状态**；会话初始态是 `created`，且 `startSession` 立刻 `dispatch(START)` 转 `preparing`，随后 `requestPersist` 落库 | `machine.ts:22`；`runner.ts:266,302` | U-UI-17 说「draft 或尚未开始」——系统里实际只有 `created` 这一极短窗口。可落地的表述是「Session 一旦创建即固化」，无需新增 `draft` 状态 |
| 渲染层有 `SessionStatus = 'draft' / 'ready' / 'finished'`，但它描述的是 **Profile 的准备状态**，不是 Session FSM | `types.ts:26`；`stores/sessions.ts:14` | 这是 G-08（Profile 当 Session）的又一处体现；目标 IA 删除该概念后自然消失 |
| `scenario_id` 无索引；`list_sessions` 有 `workspace_id` 过滤但无 `scenario_id` 过滤 | `repository_session.py:95-107`；`grep idx_.*scenario` 为空 | `scenario.usage` 的查询性能需在 Plan 阶段评估（可能需新增索引；属 Schema 变更，须走 `/db-migration`） |
| `update_workspace` 只改 `workspaces`，不更新 mirror `profiles.name` | `repository_workspace.py:43-47` vs `:50-55` | 归入 G-24 |

### 仍未裁定

**无产品语义层面的开放问题。** U-UI-01～U-UI-18 已全部关闭。

P-UI-02～P-UI-04 已由用户裁定，见 [`frontend-plan-decisions.md`](./frontend-plan-decisions.md)：

| 编号 | 裁定 | 落地位置 |
|---|---|---|
| P-UI-02 | 延后至 Plan 评估，不提前新增 Schema；保留技术评估任务（6 项评估 + 迁移前置条件） | Plan 记录 §二 |
| P-UI-03 | **批准包含 archived**；结果必须带状态；归档不改变引用关系 | Plan 记录 §三，Ticket 32 验收 |
| P-UI-04 | **批准允许全空创建，但不生成空白简历**；有有效内容才建资料 | Plan 记录 §四，Ticket 25 验收 |

## 十三、自审

| 检查项 | 结论 |
|---|---|
| 每条 G-xx 是否有 `file:line` | 是，24 条均给出 |
| 是否把 ADR-0017 重新当作待裁定 | 否：§七 只做一致性检查；§十二 只记录裁定落点与实施事实，无开放问题 |
| 是否把「未接线」说成「不存在」 | 否：B 类单独成组 |
| 是否把「只有 Design」说成「可用」 | 否：C/D 类单列，问答库明确标注不可用 |
| 是否有推断而非事实的条目 | 本轮新增 G-24 已用 `handlers_workspace.py:31` + `service_workspace.py:44` 双向验证 |
| 与 ADR 冲突是否标记 | §七 12 条规则：一致 5、部分一致 3、不一致 4（#1/#2/#7 部分一致，#3/#4/#8/#10 不一致，其中 #2 另含静默解绑）；全部落入 §六 / §八 / §十一 |
| 是否擅自定义产品规则 | 否；U-UI-13～U-UI-18 明确列为待裁定，且给出建议而非结论 |

**本轮修正（相对修订 1）**：

1. C-UI-01 从「待裁定」改为「指令失效引用，已纠正」，对应 U-UI-01。
2. C-UI-02 关闭，落 U-UI-02。
3. 新增 G-24（`workspace.save` 部分更新陷阱）。
4. 新增 §七 ADR-0017 一致性检查表、§八 差异表、§九 Ticket 修改建议、§十 新增 Ticket 依赖、§十一 未裁定清单。
5. 「问答库」从 D（尚未定义）保留为「产品需要、实现缺失」，并拆出 DG-UI-13（Design 先行）。

**本轮修正（修订 3，对应 U-UI-13～U-UI-18）**：

1. `scenario.usage` 从「待裁定」改为「已裁定能力，实现待 Plan」，能力状态由 D 改为 C。
2. 删除规则改为 ADR-0017 决策 1 原文口径：**任何** Session（不限状态）或 Report 都算关联。
3. 评分配置固化明确为「Session 创建即固化」，并记录系统无 `draft` 状态这一事实。
4. 新增 §十二「已裁定问题的落点确认」与「裁定引出的实施事实」两表。

**本轮未覆盖**：

- 未逐个验证 29 个引擎方法的全部错误分支。
- 未真机跑「创建空间 → 导入 → 面试 → 报告」全链路（只读静态审计，未启动应用）。
- `docs/baseline/` 只抽样核对，未逐条比对。
