# Plan · 切片计划（v3）

> **已归档（2026-12-01）**：本文件是按层横切的表格式初稿（S-01～S-23），已被 `.scratch/mirrora-refactor/issues/` 的 20 个 tracer-bullet ticket 取代。
> 现行 Plan 见 `docs/records/g3-plan-final.md` 与 ticket 文件。保留本文件仅作历史对照，不再作为 Execute 依据。

- 日期：2026-12-01
- 状态：**切片计划已产出，待 G3 审批；未开始 Execute。**
- 依据：`2.1-target-workflow-design.md`（目标规格）、`2.1-difference-analysis.md`（D-01～D-71）、`2.1-plan-decisions.md`（Q1–Q60）、ADR-0017～0031。
- 排序原则（playbook:103）：契约与不变量测试先行 → 状态机 → 编排层 → IPC → 页面（UI 最后）。

## 一、切片总表

| 阶段 | 切片 | 内容 |
|---|---|---|
| A 契约/Schema | S-01～S-04 | 四个增量迁移 + 迁移测试 |
| B 引擎（Python） | S-05～S-09 | workspace/scenario、session、report、RAG 解析与索引、FTS5 检索 |
| C 编排（Main） | S-10～S-16 | 持久化队列、规划、Intent、评分、报告、TTS、生命周期 |
| D 契约（IPC） | S-17～S-19 | 新域通道、设置、题面流式事件 |
| E 界面（Renderer） | S-20～S-23 | 工作区/会话、面试页、报告页、RAG 与设置 |

依赖：A → B → C → D → E。同阶段内按编号顺序；标「∥」的片可并行（文件不重叠、无共享契约）。

---

## 二、A 阶段 · Schema（契约优先）

| ID | 目标 | SPEC | 文件边界 | 验证命令 | 回滚 | 依赖 | 预估 |
|---|---|---|---|---|---|---|---|
| S-01 | 建 `workspaces`/`scenarios`，profiles 镜像与 `workspace_id` 回填 | D-30、D-42、Q12、Q22、Q30、Q49、Q57 | `backend/app/store/schema/002_workspace_scenario.sql`（新）、`backend/tests/test_migrate_002.py`（新） | `cd backend && ../.venv/bin/python -m pytest -q tests/test_migrate_002.py` | 删迁移文件 + `git revert`；已迁移库保留增列（无副作用） | — | 0.5d |
| S-02 | 建 `question_intents`、`turn_scores_v2`；`sessions`/`turns` 增列与 `question_no` 回填 | D-20、D-22、D-28、D-32、D-40、D-59、Q13、Q23、Q29、Q31、Q56 | `backend/app/store/schema/003_session_planning.sql`（新）、`backend/tests/test_migrate_003.py`（新） | 同上（替换文件名） | 同上 | S-01 | 0.5d |
| S-03 | `chunks`/`documents` 增列 + `chunks_fts` + `rag_index_meta` | D-43、D-45、D-48、Q8 | `backend/app/store/schema/004_rag_fts.sql`（新）、`backend/tests/test_migrate_004.py`（新） | 同上 | 同上 | S-01 | 0.5d |
| S-04 | `reports` 增投影列（历史行保持 NULL） | D-39、D-50、Q5、Q15 | `backend/app/store/schema/005_report_projection.sql`（新）、`backend/tests/test_migrate_005.py`（新） | 同上 | 同上 | S-02 | 0.5d |

**A 阶段验收**：四次迁移在同一空库上依序执行成功；重复执行幂等；`PRAGMA foreign_key_check` 为空；`user_version` = 5。

---

## 三、B 阶段 · Python 引擎

| ID | 目标 | SPEC | 文件边界 | 验证命令 | 回滚 | 依赖 | 预估 |
|---|---|---|---|---|---|---|---|
| S-05 | `workspace.save/list/get/delete`、`scenario.list/get`；错误码增 `CONFLICT` | D-27、D-30、Q12、Q44 | `backend/app/store/{workspace_service,workspace_repository,handlers_workspace}.py`（新）、`backend/app/core/errors.py`、`src/shared/engine.ts`、`backend/tests/test_workspace_handlers.py`（新） | `npm run check:engine-contract && cd backend && ../.venv/bin/python -m pytest -q tests/test_workspace_handlers.py` | `git revert` 本片 | S-01 | 1d |
| S-06 | `session.save/get/list`（整快照事务 upsert） | D-07、D-08、D-20、D-22、Q4、Q13 | `backend/app/store/{session_service,session_repository,handlers_session}.py`（新）、`backend/tests/test_session_store.py`（新） | 同上（替换测试文件） | 同上 | S-02、S-05 | 1d |
| S-07 | `report.save/get`（payload + 投影同事务） | D-09、D-21、D-24、Q5、Q45 | `backend/app/store/{report_service,report_repository,handlers_report}.py`（新）、`backend/tests/test_report_store.py`（新） | 同上 | 同上 | S-04、S-06 | 1d |
| S-08 | Markdown 结构解析与 chunker（heading/content_type/char offsets） | D-03、D-43、Q41 | `backend/app/ingest/{markdown.py,chunker.py,parser.py,service.py}`、`backend/app/rag/{__init__.py,chunker.py}`（新）、`backend/tests/test_markdown.py`（新） | `cd backend && ../.venv/bin/python -m pytest -q tests/test_markdown.py tests/test_chunker.py` | 同上 | S-03 | 1.5d |
| S-09 | FTS5 索引同步与检索 provider（jieba 预分词、权重、RRF、转义、reindex） | D-04、D-44、D-45、D-46、D-48、D-49、T1–T5、Q8、Q17 | `backend/app/rag/{fts.py,service.py}`（新）、`backend/app/retrieval/service.py`、`backend/app/ingest/{service,handlers}.py`、`backend/tests/test_rag_fts.py`（新） | `cd backend && ../.venv/bin/python -m pytest -q tests/test_rag_fts.py && ../.venv/bin/python -m pytest -q` | 同上；FTS 表可 `DROP` 重建 | S-08 | 2d |

**B 阶段验收**：`npm run test:py:cov` 通过且覆盖率不低于 77.90%；方法名契约 20 个一致；FTS5 在打包产物中自检（后续 Verify 复测）。

---

## 四、C 阶段 · Main 编排

| ID | 目标 | SPEC | 文件边界 | 验证命令 | 回滚 | 依赖 | 预估 |
|---|---|---|---|---|---|---|---|
| S-10 | 持久化单队列 + epoch + 关键节点 `session.save` | D-07、D-08、Q4、Q11-2 | `src/main/interview/{persist.ts,runner.ts,types.ts}`（persist 新）、`src/main/ipc/interview.ts`、`tests/unit/persist-queue.test.ts`（新） | `npm test -- persist-queue && npm run typecheck` | `git revert` | S-06 | 1.5d |
| S-11 | Blueprint / Window 复核 / Question 三层调用 + Pre/Post Gate | D-57、D-60、D-65、Q10、R11-01～04、R11-09 | `src/main/interview/{blueprint.ts,window.ts,planner.ts,questions.ts,runner.ts}`、`src/main/llm/prompts.ts`、`tests/unit/{planner,window-gate}.test.ts` | `npm test -- planner window-gate` | 开关：`MIRRORA_INTERVIEW_PLANNING=0` 回退逐题生成 | S-10 | 2.5d |
| S-12 | Intent 状态机 + 窗口回填 + coverage 计算 | D-59、D-61、D-63、D-64、D-67、D-68、Q11-5 | `src/main/interview/{intent.ts,coverage.ts}`（新）、`runner.ts`、`tests/unit/{intent-state,coverage}.test.ts`（新） | `npm test -- intent-state coverage` | `git revert` | S-11 | 1.5d |
| S-13 | 场景化评分 v2（动态维度、0–100、证据校验接 qa chunks） | D-34、D-35、D-40、D-47、Q5-g/h、T5 | `src/main/interview/{scorer.ts,types.ts}`、`src/main/llm/prompts.ts`、`tests/unit/scorer-v2.test.ts`（新） | `npm test -- scorer-v2` | 开关：评分默认关闭 | S-12 | 1.5d |
| S-14 | 报告生成流水线（payload v1、md 渲染、状态机、重试） | D-09、D-10、D-21、D-24、D-39、Q4 B、Q5、Q45、Q46、Q50 | `src/main/report/{pipeline.ts,payload.ts}`（新）、`src/main/ipc/interview.ts`、`src/main/llm/prompts.ts`、`tests/unit/report-pipeline.test.ts`（新）、`tests/fixtures/report_golden_v1.json`（新） | `npm test -- report-pipeline` | 开关：报告关闭时 `not_applicable` | S-13、S-07 | 2d |
| S-15 | TTS 任务队列（P0–P3）、选择取消、sidecar `cancel`、自适应缓冲 | D-56、D-58、D-69、Q9-5、Q10-1、Q11-1、R11-11/12、Q18/Q19/Q36/Q42/Q48/Q52/Q60 | `src/main/voice/tts.ts`、`src/main/ipc/voice.ts`、`src/renderer/src/lib/useVoicePlayer.ts`、`resources/tts-local/main.py`、`tests/unit/{tts-queue,tts-task-state,tts-fake-sidecar}.test.ts`（新）、`backend/tests/test_tts_protocol.py`（新） | `npm test -- tts && cd backend && ../.venv/bin/python -m pytest -q tests/test_tts_protocol.py` | 开关：`MIRRORA_TTS_QUEUE=0` 回退 FIFO | S-12 | 3d |
| S-16 | 生命周期收口：删 `SKIP`/`aborted`、四终态、退出清理含 TTS | D-12、D-17、D-29、D-31、D-41、Q6、Q7-a、E-03 | `src/main/interview/{machine.ts,runner.ts,types.ts}`、`src/main/ipc/interview.ts`、`src/main/index.ts`、`src/preload/index.ts`、`tests/unit/machine.test.ts` | `npm test -- machine && npm run typecheck` | `git revert` | S-10 | 1.5d |

**C 阶段验收**：`npm run verify` 全绿；新增单测覆盖状态机全部合法/非法转换；TTS 9 场景全过；退出后 `ps` 无残留子进程。

---

## 五、D 阶段 · IPC / preload

| ID | 目标 | SPEC | 文件边界 | 验证命令 | 回滚 | 依赖 | 预估 |
|---|---|---|---|---|---|---|---|
| S-17 | workspace/scenario/session/report 新通道 + preload 白名单 | D-18、D-23、D-24、D-30、Q12–Q14 | `src/main/ipc/{workspace,session,report}.ts`（新）、`src/main/index.ts`、`src/preload/index.ts`、`src/preload/global.d.ts`、`tests/unit/ipc-channels.test.ts` | `npm test -- ipc-channels && npm run typecheck` | `git revert` | S-10、S-14 | 1.5d |
| S-18 | 评分/追问设置通道 + 报告重试 | D-51、Q6、O-05 | `src/main/ipc/settings.ts`（新）、`src/preload/index.ts`、`src/main/index.ts`、`tests/unit/settings-ipc.test.ts`（新） | `npm test -- settings-ipc` | `git revert` | S-17 | 1d |
| S-19 | 题面流式事件 `streamStart`/`delta`/`done` 扩展 | D-60、D-62、D-66、Q11-4、R11-05 | `src/shared/ipc.ts`、`src/main/interview/runner.ts`、`src/preload/index.ts`、`tests/unit/sessionView.test.ts` | `npm test -- sessionView` | `git revert` | S-11 | 1d |

---

## 六、E 阶段 · Renderer

| ID | 目标 | SPEC | 文件边界 | 验证命令 | 回滚 | 依赖 | 预估 |
|---|---|---|---|---|---|---|---|
| S-20 | 工作区/会话列表与详情（替换 profile 充当会话） | D-18、D-33、Q5、O-09 | `src/renderer/src/pages/{SessionsPage.vue,WorkspacePage.vue}`（后者新）、`src/renderer/src/stores/sessions.ts`、`src/renderer/src/router/*` | `npm run typecheck:web && npm test` | `git revert` | S-17 | 2d |
| S-21 | 面试页：流式题面、Intent 提示、终态交互 | D-29、D-60、D-62、Q7-a | `src/renderer/src/pages/InterviewPage.vue`、`src/renderer/src/lib/sessionView.ts`、`tests/unit/sessionView.test.ts` | `npm test -- sessionView && npm run typecheck:web` | `git revert` | S-19、S-16 | 2d |
| S-22 | 报告页：总分/维度/证据跳转/coverage/部分报告 | D-09、D-10、D-21、Q4、Q7-b | `src/renderer/src/pages/ReportPage.vue`（新）、`src/renderer/src/router/*`、`src/renderer/src/types.ts` | `npm run typecheck:web && npm test` | `git revert` | S-17、S-14 | 2d |
| S-23 | RAG 页目录导入 + 设置页评分/追问开关 | D-02、D-44、D-51、Q9-1、T4 | `src/renderer/src/pages/{RagPage.vue,SettingsPage.vue,SetupWizard.vue}`、`src/renderer/src/pages/settings/*`、`src/renderer/src/stores/documents.ts` | `npm run typecheck:web && npm test` | `git revert` | S-18、S-09 | 2d |

---

## 七、每片通用要求

1. 验证命令必须实际执行并在 PR 附输出；没有验证命令的切片不得开始（playbook:180）。
2. 单片 < 400 行 / < 15 文件；超限先拆。
3. 契约变更（S-01～S-09、S-17～S-19）单独成片，不混 UI 重构。
4. 迁移只增不改；回滚靠 `git revert`，已执行迁移不物理回滚（增列/增表无副作用），必要时以新迁移补偿。
5. 开关回退只在设计已允许处使用（规划、报告、TTS 队列）。
6. 每片完成后更新 `docs/baseline/contracts.md` 与对应 ADR 状态。

## 八、G3（后半）检查

- [x] 每片有文件边界、验证命令、回滚方式
- [x] 每片映射到 D-xx / Q-xx 决策
- [x] 排序符合「契约 → 状态机 → 编排 → IPC → 页面」
- [x] 无超限切片（最大 S-15 3d / 9 文件）
- [ ] 目标规格已冻结（待 G3 人工审批）

## 九、未纳入本轮切片的项

- Q11-6 已实测并裁定；引擎顺序不再改。
- R11-13 展示门控已撤回，不建切片。
- 发布/打包/签名（Ship 阶段）。
- AGENTS.md 末期重生成（Ship 阶段）。
