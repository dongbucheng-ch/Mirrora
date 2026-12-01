# G3 · 第三阶段：Plan 定稿与审批材料

- 日期：2026-12-01
- 状态：**Plan 已定稿，提交 G3 审批；Execute 未开始。**
- Ticket 位置：`.scratch/mirrora-refactor/issues/`（本地 tracker，一片一文件）
- 输入：`2.1-target-workflow-design.md`、`2.1-difference-analysis.md`、`2.1-plan-decisions.md`、ADR-0017～0031

## 一、定稿说明（`to-tickets` 第 5 步）

| 项 | 说明 |
|---|---|
| Tracker | 本地文件，路径 `.scratch/mirrora-refactor/issues/` |
| 编号 | 01–20，按依赖顺序，阻塞者在前 |
| 模板 | 每片含 What to build / Blocked by / Status / 验收标准 / SPEC / 非目标 / 验证 / 回滚 / 规模 |
| 状态标签 | `ready-for-agent`（全部） |
| 父 issue | 无；未修改任何既有 issue |
| 工作前沿 | 01 与 17 无阻塞，可立即开始 |

与 `to-tickets` 模板的两处扩展（均有明确用途，不改变模板语义）：
1. 增加 `SPEC`、`非目标`、`验证`、`回滚`、`规模` 五个字段——playbook 要求每片带验证命令与回滚点，模板本身不含。
2. 验收标准用可勾选列表，替代模板的通用示例。

## 二、Design 完成情况

| 检查项 | 结果 | 证据 |
|---|---|---|
| 目标与非目标 | ✅ | 设计 §1.1–§1.5 |
| 目标流程 | ✅ 8 段 | 设计 §2.1–§2.11 |
| 状态机 | ✅ 4 类 | §3.1、§3.1a、§3.2、§3.3、§3.4 |
| 数据与契约 | ✅ | §4.1–§4.12 |
| 异常路径 | ✅ 19 条 | §五 |
| 差异分析 | ✅ D-01～D-71 | `2.1-difference-analysis.md` |
| ADR | ✅ 31 个 | `docs/decisions/` |
| Grilling | ✅ Q1–Q60、R11-01～12；R11-13 已撤回 | `2.1-grilling-review.md` §0.9.19–§0.9.30 |
| 非目标明确 | ✅ | §1.3、§1.5 |
| 无产品 OPEN | ✅ | §七 |

## 三、Task 总表

| # | 标题 | 阻塞于 | 规模 | 验收项 |
|---|---|---|---|---|
| 01 | 统一 IPC 结果信封并锁定通道契约 | — | 0.5d / ~10 文件 | 5 |
| 02 | Workspace 与 Scenario 建表、回填与引擎方法 | 01 | 1.5d / ~9 | 5 |
| 03 | 工作区通道与工作区页面 | 02 | 1d / ~7 | 4 |
| 04 | 会话快照落库与串行持久化队列 | 03 | 2d / ~12 | 5 |
| 05 | 会话列表与只读回看 | 04 | 1d / ~6 | 4 |
| 06 | 面试生命周期收口：四终态与退出清理 | 04 | 1.5d / ~10 | 5 |
| 07 | 题面流式事件端到端 | 06 | 1d / ~8 | 5 |
| 08 | 分层规划：整场蓝图 + 滚动窗口 + 确定性 Gate | 06 | 2.5d / ~12 | 5 |
| 09 | 意图状态机与覆盖统计 | 08 | 2d / ~12 | 5 |
| 10 | 场景化评分 v2：动态维度与 0–100 | 08 | 1.5d / ~10 | 5 |
| 11 | 报告存储与生成流水线 | 09、10 | 2d / ~13 | 5 |
| 12 | 报告页：总分、维度、证据回溯与部分报告 | 11 | 1.5d / ~6 | 4 |
| 13 | Markdown 解析与结构化切片 | 03 | 1.5d / ~8 | 5 |
| 14 | 本地 FTS5 索引与两路检索 | 13 | 2d / ~12 | 5 |
| 15 | 检索质量评估基线（Golden Corpus） | 14 | 1.5d / ~8 | 5 |
| 16 | TTS 任务队列：优先级、选择性取消与世代隔离 | 04、06 | 3d / ~10 | 6 |
| 17 | 评分与追问开关：设置页可操作、主进程可读 | 01 | 1d / ~8 | 5 |
| 18 | 资料导入向导：三类资料可选、目录可导入 | 14、17 | 1.5d / ~8 | 5 |
| 19 | 历史数据只读兼容 | 04 | 1d / ~8 | 4 |
| 20 | 整体集成验证与 G4 前置冒烟 | 07、12、15、16、18、19 | 0.5d | 6 |

## 四、依赖关系

```
01 ─┬─> 02 ─> 03 ─┬─> 04 ─┬─> 05
    │             │       ├─> 06 ─┬─> 07 ──────────────────┐
    │             │       │       ├─> 08 ─┬─> 09 ─┐        │
    │             │       │       │       └─> 10 ─┴─> 11 ─> 12 ─┐
    │             │       │       └─> 16 ──────────────────┐│   │
    │             │       └─> 19 ──────────────────────────┐│   │
    │             └─> 13 ─> 14 ─┬─> 15 ────────────────────┐││  │
    │                           └─> 18 <─ 17 <─ 01         │││  │
    └─> 17                                                │││  │
                                                          vvvv v
                                                          20
```

- 无环；无编号倒序依赖。
- 无阻塞：01、17。
- 并行机会：05/06/19（同依赖 04）；07/08（同依赖 06）；09/10（同依赖 08，须核对共享迁移与类型）。

## 五、SPEC → Task 追溯矩阵

| SPEC / 决策 | Task |
|---|---|
| Q20、Q21、D-23 | 01 |
| D-30、Q12、Q22、Q30、Q49、Q57 | 02、03 |
| O-09 | 03 |
| D-07、D-08、D-18、D-20、D-22、D-33、Q4、Q13、Q56 | 04、05 |
| Q5-c | 05 |
| D-12、D-17、D-29、D-31、D-41、Q6、Q7-a、E-03 | 06 |
| D-60、D-62、D-66、Q11-4、R11-05 | 07 |
| D-57、D-60、D-65、Q10-2、Q11-3、R11-01～04、R11-09 | 08 |
| D-59、D-61、D-63、D-64、D-67、D-68、Q11-2、Q11-5、R11-06～08、R11-10 | 09 |
| D-34、D-35、D-40、D-47、Q5-g/h、Q14、Q23、Q29、T5 | 10 |
| D-09、D-21、D-24、D-39、D-50、Q4 B、Q5、Q45、Q46 | 11 |
| D-10、Q7-b、O-05、Q32、Q33、Q40、Q50、Q55、Q59 | 12 |
| D-03、D-43、D-44、O-04 D、T4 | 13 |
| D-04、D-45～D-49、T1–T3、T5、Q8、Q17 | 14 |
| Q26、Q34、Q35、Q41、Q47、Q51、Q54、Q58 | 15 |
| D-56、D-58、D-69、Q9-5、Q10-1、Q11-1、R11-11/12、Q18/Q19/Q36/Q42/Q48/Q52/Q60 | 16 |
| D-51、D-11、Q9-1 A、Q6、Q2 B、Q3 B | 17 |
| D-02、D-44、O-04 D、T4、O-09 | 18 |
| Q3、Q14、Q23、D-41 | 19 |
| playbook §Verify、G3 验收 | 20 |

**未映射项**：无。R11-13 已撤回，不建 Task。

## 六、验证命令矩阵

| # | 验证命令 | 通过标准 |
|---|---|---|
| 01 | `npm test -- ipc-result ipc-channels`；`npm run typecheck`；`npm run lint:ci` | 全绿、0 warning |
| 02 | `pytest tests/test_migrate_002.py tests/test_workspace_handlers.py`；`npm run check:engine-contract` | 全绿、方法名一致 |
| 03 | `npm test -- ipc-channels`；`npm run typecheck:web` | 全绿 |
| 04 | `pytest tests/test_migrate_003_session.py tests/test_session_store.py`；`npm run typecheck` | 全绿 |
| 05 | `npm run typecheck:web`；`npm test` | 全绿 |
| 06 | `npm test -- machine lifecycle-cleanup`；`ps` 检查 | 全绿、无残留进程 |
| 07 | `npm test -- sessionView question-stream`；`npm run typecheck` | 全绿 |
| 08 | `npm test -- planner window-gate`；`npm run typecheck` | 全绿 |
| 09 | `npm test -- intent-state coverage`；`pytest tests/test_intent_store.py` | 全绿 |
| 10 | `npm test -- scorer-v2`；`pytest tests/test_migrate_scores.py` | 全绿 |
| 11 | `npm test -- report-pipeline report-golden`；`pytest tests/test_migrate_005.py tests/test_report_store.py` | 全绿、golden 一致 |
| 12 | `npm run typecheck:web`；`npm test` | 全绿 |
| 13 | `pytest tests/test_markdown.py tests/test_chunker.py` | 全绿 |
| 14 | `pytest tests/test_rag_fts.py`；`npm run check:engine-contract` | 全绿、打包 FTS5 自检 |
| 15 | `pytest tests/test_rag_eval.py` | 相对基线不退化 |
| 16 | `npm test -- tts-queue tts-task-state tts-fake-sidecar`；`pytest tests/test_tts_protocol.py` | 9 场景全过 |
| 17 | `npm test -- settings-ipc`；手工重启验证 | 全绿、重启生效 |
| 18 | `npm run typecheck:web`；手工向导 | 全绿、向导走通 |
| 19 | `npm test -- legacy`；`pytest tests/test_legacy_read.py` | 全绿 |
| 20 | `npm run verify`；冒烟 | 退出 0、冒烟无报错 |

## 七、回滚矩阵

| # | 回滚方式 | 数据风险 |
|---|---|---|
| 01 | `git revert` | 无 |
| 02 | 删迁移 + `git revert` | 已迁移库保留新表/列，无副作用 |
| 03 | `git revert` | 无 |
| 04 | `git revert` | 历史数据保留，新列留空 |
| 05 | `git revert` | 无 |
| 06 | `git revert` | 历史数据未改写 |
| 07 | `git revert` | 无 |
| 08 | 开关 `MIRRORA_INTERVIEW_PLANNING=0`；`git revert` | 无 |
| 09 | `git revert` | 意图表保留不读 |
| 10 | 评分默认关闭；`git revert` | 旧评分表零改动 |
| 11 | `git revert` | 报告新列留空 |
| 12 | `git revert` | 无 |
| 13 | 删迁移 + `git revert` | 旧切片读取路径保留 |
| 14 | `git revert` | FTS 虚表可整体删除重建 |
| 15 | `git revert` | 不参与运行时 |
| 16 | 开关 `MIRRORA_TTS_QUEUE=0`；`git revert` | 无 |
| 17 | `git revert` | 设置文件保留 |
| 18 | `git revert` | 无 |
| 19 | `git revert` | 读取层回退后行为与升级前一致 |
| 20 | 无代码改动 | 无 |

## 八、规模检查

| 检查 | 结论 |
|---|---|
| 单片文件数 | 最大 13（11），未超 15 |
| 单片预估 | 最大 3d（16）；playbook 未设天数上限，仅约束 < 400 行 / < 15 文件，故不构成违规 |
| 有验证命令 | 20/20 |
| 有回滚点 | 20/20 |
| 有非目标 | 20/20 |
| 有验收标准 | 20/20（最少 4 条） |
| 超 400 行的处理 | 11 已写明拆分边界；其余片预估均低于该阈值，执行时超限同样按规则拆 |

## 九、未决事项与风险

| 编号 | 事项 | 影响 | 处理 |
|---|---|---|---|
| R-01 | 09/10 并行时的共享迁移与类型 | 同文件写冲突 | 两片已约定：09 先落 003，10 用 `006_scoring_v2.sql`；共享类型先定字段 |
| R-02 | 11 实际改动可能超 400 行 | 违反切片限制 | 已写明 11a/11b 拆分边界 |
| R-03 | 16 规模最大（3d） | 单上下文风险 | 暂不拆；若实施时超限按队列/协议拆 |
| R-04 | 具体 SQL、字段类型、权重、队列容量未定 | 实施细节 | 在各片内审查确定，不作为已批准细节 |
| R-05 | Python 类型检查未引入 | 类型错误靠测试发现 | E-01 已裁定只加 ruff，后续按需 |
| R-06 | 旧 `docs/records/3-plan.md` 与新体系不一致 | 文档歧义 | README 已注明待归档；G3 后归档 |

## 十、G3 自检结论

| G3 条件 | 结果 |
|---|---|
| Design：规格无阻塞待定项 | ✅ |
| Design：决策可追溯 | ✅ |
| Design：Grilling 完成 | ✅ |
| Design：非目标明确 | ✅ |
| Design：差异有解释 | ✅ |
| Plan：每片对应 SPEC | ✅ 20/20 |
| Plan：依赖明确且无环 | ✅ |
| Plan：每片有文件边界 | ✅ |
| Plan：每片有验证与通过标准 | ✅ |
| Plan：每片有回滚点 | ✅ |
| Plan：< 400 行 / < 15 文件 | ✅ 预估满足；11 有拆分规则 |
| Plan：无遗漏 SPEC | ✅ |

**自检结论：PASS（条件性）**

理由：所有门禁条目满足；但有两项条件需在 Execute 时守住——
1. 09/10 并行前必须完成共享项约定（R-01）。
2. 11 若超 400 行必须拆分（R-02）。

在这两项前提下可判定 PASS；若你要求它们先解决再审批，则本材料应视为 CONDITIONAL PASS。

**G3 最终判定权在你，Agent 不自行宣布通过。**
