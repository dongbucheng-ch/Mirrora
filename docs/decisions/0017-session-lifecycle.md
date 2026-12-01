# ADR-0017 · 会话生命周期、持久化与档案分离

- 状态：方向已裁定（Workspace/Scenario/Session、四终态、重启新 Session、Q6 删除、Q9-4 作答）；Q10-2 大纲数据模型已裁定；Q12/Q13/Q22/Q23/Q30/Q31/Q38/Q39/Q44/Q49/Q53/Q56/Q57 Plan 落地约束；技术细节待 G3/Plan
- 日期：2026-12-01
- 关联差异：D-05、D-06、D-07、D-08、D-10、D-12~D-24、D-27、D-28

> 方向已人工裁定；技术细节仍为 Agent 提案，G3/Plan 前不得实施。
>
> Q5 已确认 Workspace/Scenario/Session 业务层级；本 ADR 的 Profile/Session 模型是旧草案，待 Q5 裁定后修订。

## 背景

0.3 行为基线确认：

- 会话只存在主进程 `Map`，退出即丢（`runner.ts:78`）。
- `sessions`/`turns`/`turn_scores`/`reports` 四张表只有 DDL，没有应用写入（`001_init.sql:75-142`）。
- `SKIP` 进入 `scoring` 后无出口（`machine.ts:211-225`、`runner.ts:208-209`）。
- 当前追问复用 `idx`，若直接持久化会违反 `UNIQUE(session_id, idx)`（`001_init.sql:111`、`machine.ts:164-175`）。
- 会话列表实际是 `profiles.map(toSession)`（`stores/sessions.ts:25`）。

## 决策

1. **Workspace / Scenario / Session 分离**：Workspace 拥有资料（JD/简历/QA）并绑定当前 Scenario；Scenario 是可版本化的场景配置；Session 属于 Workspace，创建时保存 `scenario_snapshot`。存在 Session/Report 时 `workspace.delete` 默认返回 `CONFLICT`，显式 `force=true` 才级联（O-10）。
2. **Session FSM**：`created`、`preparing`、`asking`、`listening`、`transcribing`、`evaluating`、`finished`、`closed`、`interrupted`、`failed`；四终态 finished/closed/interrupted/failed；无 `paused`/resume；删除 `SKIP`/`aborted`。全局只允许一个 active Session。
3. **持久化用整快照**：新增引擎方法 `session.save`，一次事务 upsert `sessions` + `turns` + `turn_scores`；在创建、出题、答案提交、评分、结束/关闭/中断时调用。所有 save 经 Main 单队列串行执行，执行时读取最新快照；评分完成只更新 scores，不改变 state；`session.save` 不写 `report_status`/`report_error`。close/finish/error/restart 递增 epoch，异步结果不匹配则丢弃。
4. **退出与重启**：不支持断点续面。用户退出需二次确认，确认后 Session → `closed`；意外中断在下次启动归一为 `interrupted`；从历史重新进入只能查看记录或「重新开始」，重新开始创建新 Session，旧 Session 保留。Q6 删除 SKIP/aborted；**历史 `aborted` 保留原始状态，不映射为 `closed`/`interrupted`（Q3 修正）**；读取层容忍 legacy 状态，新 FSM 不消费。
5. **Schema 迁移**：新增 `workspaces`、`scenarios`；`profiles` 行复制保留原 id，`profiles` 保留 legacy 只读（Q49 兼容 mirror 写入除外；**不删除、不重命名；复制/回填可重复、可校验、失败可安全重试；旧外键与历史可读**，Q22/Q30）；`documents/qa_items.workspace_id` 用可空增量列，回填后由应用层保证新写入归属有效 Workspace；`workspaces.scenario_id` 可空，新建/启用时校验绑定；`documents`/`qa_items` 改挂 `workspace_id`；`sessions` 增 `workspace_id`/`scenario_id`/`scenario_snapshot`/`preset`/`followup_level`/`effective_config`/`scoring_rules_version`/`blueprint`/`current_window`/`report_status`/`report_error`/`restarted_from_session_id` 等；迁移按 Q38 分四个领域文件；回填按 Q39 幂等/条件更新/验证/失败回滚；FK 按 Q44：workspaces.scenario_id SET NULL，documents/qa_items/sessions.workspace_id CASCADE，restarted_from/covered_by_turn_id/turns.intent_id SET NULL，turn_scores_v2.turn_id CASCADE；**CASCADE 仅显式 force 删除，默认删除应用层检查关联并返回 CONFLICT，force 二次确认并提示级联资料/会话/报告/评分**；**Q49：profiles 仅兼容 mirror；创建 Workspace 同事务写同 id mirror；新 documents/qa_items/sessions 同时写 workspace_id 与 profile_id=workspace id；新代码以 workspace_id 为唯一归属；不重建旧表**；**Q53：迁移先建表→加列→回填→索引→验证，单文件单事务；Q56：旧 turns.question_no=idx，新主问题递增，追问继承父编号，idx 保持轮次唯一**；**Q57：profiles→workspaces 校验同 ID 冲突，新 Workspace 同事务写同 ID mirror，历史迁移保证 mirror 一致；report_status 默认 not_applicable；question_no 先 0 后回填 idx 验证无残留 0；新会话/新 Turn 显式写关键字段**；`question_intents` 独立表（status/source CHECK、`UNIQUE(session_id,order)`、`covered_by_turn_id ON DELETE SET NULL`）；`turns` 增可空 `intent_id`/`question_no`/`answer_display`/`scoring_failed`；保留 `UNIQUE(session_id,idx)`；旧表不重建，Main 写入时完整性校验；QuestionDraft 不持久化。评分模型见 ADR-0023；**Q14/Q23：旧 `turn_scores` 原样保留、只读、不迁移/不转换；新评分写独立新表，读取层按 Session 评分模型版本分流**。

## 理由

- 会话是产品核心对象，内存态无法支撑报告、回看与恢复。
- 快照 upsert 比逐事件写库少一半契约，且 15 题规模足够小。
- Q5/Q7 已确认不支持续面、重启新会话；用 `closed`/`interrupted` 区分用户退出与意外中断，不再保留 `paused`。
- 旧 `turns` 唯一约束与追问冲突；把 `idx` 改为轮次序号并新增 `question_no` 即可，无需重建表。

## 备选方案

| 方案 | 优点 | 缺点 | 未采用原因 |
|---|---|---|---|
| 保持内存会话 | 改动最小 | 无法回看/恢复/报告 | 不满足 P-005 与中断恢复 |
| 逐事件细粒度写库 | 崩溃丢失更少 | 方法多、事务碎、契约膨胀 | 快照已足够小（≤15 题），事务更简单 |
| 每个状态都写库 | 状态最精确 | 写放大；语音态无持久化价值 | 关键节点写即可恢复 |
| 保留 SKIP 并修好 | 保留 API | 无 UI、非产品承诺、要处理配额 | 删除更简单 |
| 保留 aborted | 语义更细 | 无派发点 | 用 finished + terminationReason 表达 |

## 后果

- 正面：会话可回看；历史不被重启覆盖；状态机无假续面；报告有数据基础。
- 负面：新增 stdio/IPC 契约与迁移；Main 需要管理持久化重试与在途评分。
- 需要同步修改的文档/契约：`src/shared/ipc.ts`、`src/shared/engine.ts`、`backend/app/store/schema/002_*.sql`、`docs/baseline/flow-current.md`、`docs/baseline/contracts.md`。

## 关联

- 设计：`docs/records/2.1-target-workflow-design.md` §2.4–§2.8、§3.1、§4.2–§4.5
- 差异：`docs/records/2.1-difference-analysis.md` D-05~D-24
- 安全网：CT-01/03/05（IPC/stdio/Schema 契约）
- 既有 ADR：ADR-0007（状态机）、ADR-0015（持久化）、ADR-0011（引擎传输）、ADR-0023（场景化评分）、ADR-0024（配置解析）、ADR-0026（语音交互）
