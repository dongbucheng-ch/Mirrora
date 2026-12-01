# ADR-0022 · 契约变更独立评审边界

- 状态：已确认（TASK-2.1 §3.4 要求）；Q20/Q21/Q28/Q38/Q39/Q40/Q41/Q43/Q53/Q54/Q55/Q57/Q58/Q59/Q60 Plan 落地约束；契约切片划分待 Plan
- 日期：2026-12-01
- 关联差异：D-07~D-10、D-20~D-25、D-27、D-30~D-40

> 过程决策已确认；契约切片划分待 Plan。

## 背景

本轮会触碰 Workspace/Scenario 数据模型与四类跨进程/持久化契约：

- IPC：新增/变更/删除通道（`src/shared/ipc.ts`、`preload`、`ipc/*`）。
- stdio：14 → 20 个引擎方法（`src/shared/engine.ts` ↔ `backend/app`）。
- SQLite：新增 workspaces/scenarios，documents/qa_items 改挂 workspace_id，sessions 增 scenario_snapshot/preset/followup_level/effective_config 等；评分维度/分数范围已裁定 Q5-g/Q5-h（动态 5 维、0–100，见 ADR-0023）；配置解析见 ADR-0024；Q6 删除 SKIP/aborted 需独立契约切片；O-04 第一阶段新增 Markdown/FTS5 本地 RAG 契约（见 ADR-0025）：无 embedding/向量；新增 pickDirectory/目录 ingest、`qaChunks` 证据、FTS5 打包自检与查询转义。Q10-1/Q10-2 新增 TTS 流式/规划契约（ADR-0028/0029）：segment/token、Blueprint/Intent/Draft、question:delta、intentCoverage，独立契约切片。
- Prompt：`systemInterviewer`、`generateFollowup`、`reportSummary`。

0.2 / 0.3 已证明：契约两侧不同步会产生运行时缺口；安全网只覆盖了引擎方法名，未覆盖形状。

## 决策

1. 每类契约变更单独成切片、单独 ADR、单独评审；不得与普通重构混在一起。
2. 每个契约切片必须补对应测试：
   - IPC：CT-01 通道清单、CT-02 结果信封。
   - stdio：CT-03 方法名与形状、CT-04 错误/进度。
   - SQLite：CT-05 Schema/约束/迁移。
   - Prompt：CT-06 结构不变量。
3. 不为即将重定义的旧行为写快照；只测不变量与契约。
4. Schema 只新增迁移文件，不改 `001_init.sql`；迁移必须测试幂等、数据搬运、外键。
5. 任何契约变更必须同时更新 `docs/baseline/contracts.md`（在实施切片时），不得只改一侧。
6. **Q20**：每个契约切片配迁移/engine/Main/IPC/preload/Renderer/端到端 smoke；关键 JSON 用 golden/schema 断言。
7. **Q21**：先手写轻量 TS/Python 边界校验器，不新增依赖；统一校验规则与错误语义；后续复杂化再单独提案引入 schema 库。
8. **Q28**：TTS 取消/抢占至少覆盖优先级、选择性取消、generation 隔离、幂等、单 Worker、会话关闭清理；队列/状态级单测 + 少量集成；不依赖主观听感。
9. **Q38**：四个领域迁移文件（`002` Workspace/Scenario、`003` Session/Intent/新评分、`004` RAG/FTS、`005` 报告投影）；每个独立事务、只增/回填、不删旧数据；验证 SQL 进自动化测试。
10. **Q39**：幂等复制/条件回填/事务保护/迁移后验证；只回填 NULL；验证数量/空值/孤儿 FK/`foreign_key_check`/`user_version`；`INSERT OR IGNORE` 额外校验同 ID 冲突字段；提交前验证、失败回滚；重试不重复/不破坏。
11. **Q40/Q41/Q43**：报告 golden 唯一共享文件；RAG fixtures 固定版本/校验和；TTS 测试沿用现有目录，Fake Sidecar 测真实协议交互边界。
12. **Q53**：迁移先建表→加列→回填→索引→验证；每文件单事务/失败回滚；迁移前确认 foreign_keys 与 ALTER ADD COLUMN REFERENCES 限制；无法安全 ALTER 先报告最小替代，不擅自重建。
13. **Q54/Q55**：RAG 基线/epsilon 固定配置文件；报告 golden v1 永久保留，后续独立版本；同一 payloadVersion 不得多份矛盾 fixture。
14. **Q57**：四组迁移骨架与验证按 Q57；单事务/提交前验证/失败回滚；不重建旧表；无法安全实现先报告最小替代。
15. **Q58/Q59/Q60**：RAG baseline/config schema + SHA-256；报告 fixture 版本矩阵；TTS 9 用例矩阵与断言。

## 理由

- 0.2/0.3 已证明跨层契约不同步会产生运行时缺口。
- 安全网只覆盖方法名，不覆盖形状/Schema/Prompt。
- 独立切片让失败可定位、审查可聚焦。

## 备选方案

| 方案 | 优点 | 缺点 | 未采用原因 |
|---|---|---|---|
| 与重构切片一起改 | 少切片 | 失败难定位、审查被稀释 | 违反任务要求 |
| 先改代码后补测试 | 快 | 契约漂移无人发现 | 安全网失去意义 |
| 用快照测试锁旧行为 | 回归明显 | 会阻碍目标流程重定义 | 只测不变量 |

## 后果

- 正面：契约变更可见、可测、可回滚；审查聚焦。
- 负面：切片数量增加；Plan 阶段需要严格排序（stdio 先于 Main，Schema 先于持久化）。
- 需要同步修改的文档/契约：`docs/records/3-plan.md`（后续）、`docs/baseline/contracts.md`。

## 关联

- 设计：`docs/records/2.1-target-workflow-design.md` §4.7
- 差异：D-07~D-10、D-20~D-25
- 安全网：`docs/records/1.1-safety-net-plan.md` §五
