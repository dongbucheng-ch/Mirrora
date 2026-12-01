# ADR-0018 · 报告生成、证据回溯与报告状态

- 状态：方向已裁定（Q4 B/Q7-b/O-05 A）；**Q5/Q15/Q16/Q25/Q32/Q33/Q40/Q45/Q46/Q50/Q55/Q59 已裁定：payload 为唯一事实源、新增列为查询投影、证据按维度存、字段 camelCase/版本类型明确、coverage/dims 数组结构定稿**；具体字段/状态机技术细节待 G3/Plan
- 日期：2026-12-01
- 关联差异：D-09、D-10、D-21、D-24、D-26、D-28

> 方向已人工裁定；报告 payload/状态机技术细节仍为 Agent 提案，G3/Plan 前不得实施。

## 背景

0.2 / 0.3 确认：

- 报告是产品核心承诺（`README.md:4-5`、`AGENTS.md:5`），但 `session:end` 只返回 `report-${sessionId}`（`src/main/ipc/interview.ts:185`）。
- `reportSummary` Prompt 已定义但无调用者（`src/main/llm/prompts.ts:169-189`）。
- `reports` 表只有 DDL，且指标列 NOT NULL，无法表达“生成中/失败”（`001_init.sql:133-142`）。
- 评分只写内存快照，报告没有分数来源（`runner.ts:404-410`）。

## 决策

1. **结束后生成报告（条件）**：评分开启时 `finished` → 生成并保存 `reportId` → `report_status=pending` → `generating` → `ready`/`failed`。Q2 B/Q4 B：评分默认关闭，关闭时**不生成报告**，`report_status=not_applicable`。Q5-d/Q7-b：`closed`（用户确认退出）+ 评分开启可生成部分报告；`interrupted`（意外中断）不自动生成，但允许手动生成部分报告；O-03 关闭。
2. **报告状态放 `sessions`**：`report_status`、`report_error`；`reports` 行只在 ready 时插入，避免重建 NOT NULL 表。`report.save` 在同一事务内写报告（仅 ready）并更新 `sessions.report_status`/`report_error`（也用于 failed）；`session.save` 不写这两个字段。
3. **payload 保留逐题证据**：Q15/Q25 顶层为 `payload_version/sessionId/scenarioSnapshot/version/overall/overallAvailable/dims[]/turns[]/coverage/versions/partial/generatedAt`；`dims[]` 含 id/name/weight/score/comment/valid；`turns[]` 含 turnId/questionNo/question/answer/answerDisplay/scores/evidence/intentIds/followupDepth；`md` 由 payload 渲染。**Q25/Q32/Q33：IPC/JSON camelCase；`payloadVersion` 整数；`partial`/`overallAvailable` 布尔；`generatedAt` ISO8601；coverage 扁平字段，0–1，分母 0 为 null；dims/turns/scores/evidence 数组保序，versions 字符串；维度顺序由评分规则快照决定，UI 不重排。**
8. **Q40**：报告 Golden 样例唯一放 `tests/fixtures/report_golden_v1.json`，TS/Python 共用；字段变更先改样例/版本再改实现，不得改 fixture 掩盖错误。
9. **Q45/Q46**：`report_status NOT NULL DEFAULT 'not_applicable'`，旧行回填；Main 统一转换（pending/not_applicable/failed/ready）；报告 payload v1 按 Q46 约束：overall 可 null、无效分数 valid=false、coverage 分母 0 为 null、skippedReasons/evidence 可空但必填、versions 五字段必填、partial 不参与完整排名、overallAvailable 与 partial 独立、v1 不含摘要/建议/优势。
10. **Q50**：Golden fixture 使用完全合成数据，覆盖正常/追问/无效评分/有效无效维度/skipped/covered_by_answer/未完成/null coverage/partial/overallAvailable=false；quote 连续原文；冻结后不得改预期值；契约变更升级版本。
11. **Q55/Q59**：`report_golden_v1.json` 永久保留；后续独立 v2；测试按 payloadVersion 选 fixture；保留旧版本兼容/迁移测试；同一 payloadVersion 不得多份矛盾 fixture；版本矩阵记录变更依据/兼容策略/测试范围。
4. **证据回溯（Q16）**：每个维度分数下 `evidence[]`，每项含 `quote/source/sourceRef/turnId`；点击按 `turnId + quote` 定位，在 `answerDisplay` 高亮；校验始终用 `turns.answer` 原文连续片段，offset 仅可选辅助。
5. **新增 IPC/stdio**：`report:get`、`report:retry`、`report.save`（成功/失败都走它）、`report.get`。
6. **总分由代码计算**：按场景快照 `scoring.rules.dimensions[].weight` 加权，0–100 刻度，不依赖 Prompt 自述；维度/规则版本见 ADR-0023。`intentCoverage` 与 QA `coverage` 独立；skipped 不计有效完成（Q11-5 A）。
7. **payload 唯一事实源（Q5）**：`reports.payload` 保存完整报告；`md` 由 payload 渲染；新增 `intent_coverage`/`qa_coverage`/`completion_rate`/`payload_version`/`partial`/`overall_available` 仅作查询投影。`report.save` 在同一事务内由 payload 派生并写入投影列；禁止单独更新投影列，避免 payload 与列表/比较数据不一致。

## 理由

- 产品承诺报告，且“扣分点回原句”要求结构化 payload，不是一段 Markdown。
- 报告是长耗时 LLM 调用，必须异步、可失败、可重试。
- 用 `sessions.report_status` 表达生成中/失败，避免重建 `reports` 的 NOT NULL 列。

## 备选方案

| 方案 | 优点 | 缺点 | 未采用原因 |
|---|---|---|---|
| 只存 Markdown | 简单 | 无法做证据跳转/结构化展示 | 不满足“点回原句” |
| 只存 payload，前端渲染 md | 少一份数据 | 导出/复制不方便 | 两者都存，md 是派生 |
| 结束前同步生成报告 | 用户立即看到 | 阻塞结束、失败即卡住 | 异步 + 状态 + 重试更稳 |
| 报告行一开始就插入 | 查询简单 | 需要重建 NOT NULL 表/大量默认值 | 用 sessions.report_status 更轻 |

## 后果

- 正面：报告可回看、可重试、证据可回溯；评分有消费方。
- 负面：新增 Prompt/IPC/stdio/Schema 契约；报告生成增加一次 LLM 调用。
- OPEN：早结束是否生成报告（O-03）；自动重试还是手动（O-05）。
- 需要同步修改的文档/契约：`src/shared/ipc.ts`、`src/shared/engine.ts`、`src/main/llm/prompts.ts`、`001_init.sql` 后续迁移。

## 关联

- 设计：`docs/records/2.1-target-workflow-design.md` §2.7、§3.2、§4.3–§4.6
- 差异：D-09、D-10、D-21、D-24、D-26
- 安全网：CT-01/03/05/06
- 既有 ADR：ADR-0007 D6（评分模型）、ADR-0009（证据校验）、ADR-0023（场景化评分）、ADR-0031（intentCoverage/QA coverage 口径）
