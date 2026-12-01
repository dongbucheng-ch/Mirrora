# ADR-0023 · 场景化评分模型

- 状态：**已裁定（2026-12-01 人工 Q5-g/Q5-h/Q5-i A；Q14/Q23/Q29 Plan 落地约束）**；实现待 Plan
- 日期：2026-12-01
- 关联差异：D-34、D-35、D-36、D-39；C-Q5-1、C-Q5-2、C-Q5-3、C-Q5-6
- 关联 ADR：ADR-0009（证据校验，固定维度部分被本 ADR 修订）、ADR-0018（报告）、ADR-0020（评分启用）

## 背景

Q5-f 的场景快照包含 `scoring.rules.dimensions`（5 维、权重 0.30/0.25/0.20/0.15/0.10、0–100）与 `scoring.enabled: true`。现有产品/ADR-0009 使用固定 4 维（accuracy .40 / structure .20 / jd_fit .25 / conciseness .15）、0–5；Q2 B 裁定评分默认关闭。

## 人工裁定（2026-12-01）

- **Q5-g A**：改为场景动态维度；**固定 4 维模型废止并移除**。
- **Q5-h A**：分数范围改为 **0–100**。
- **Q5-i A**：**全局设置优先，评分默认关闭**；场景 `scoring.enabled` 仅表示能力/默认建议，不直接开启。
- Q5-j C（题数/深度）：场景给默认值，用户可覆盖；Session 快照记录最终生效值。

## 决策

1. `scenario_snapshot.scoring.rules.dimensions` 是评分的唯一维度来源：`id`、`name`、`weight`、`description`；首套为 5 维。
2. 新评分模型分数范围 0–100；`DimensionScore.score`、新评分表、报告总分都按 0–100。旧 `turn_scores` 的 0–5 行保留 legacy 只读，不做换算/改写。
3. 总分按快照中的 `weight` 加权；权重之和必须为 1.0（校验失败则拒绝评分）。
4. 每个维度至少 1 条证据；证据规则（quote 必须可在 answer/baseline 中找到）继续沿用 ADR-0009，但维度名不再固定。O-04/T5 后，`source=qa` 的证据基准是 qa chunks，不再是 `qaAnswer`。
5. `turn_scores.dimension` 存场景维度 `id`，不再使用固定 CHECK；维度名称/权重从快照读取。**Q14/Q23：新评分模型必须兼容旧评分约束，不允许有损转换历史评分；旧 `turn_scores` 原样保留、只读、不迁移/不转换；新评分写入独立新表；读取层按 Session 评分模型版本分流；旧行保留 legacy。新表名为 `turn_scores_v2`；旧表只读；`model`/`scoring_rules_version` 可空条件 SQL 审查确定；`invalid` 不代表删除评分记录；读取层按 Session 评分模型版本分流，禁止新旧混读/转换。**
6. Session 记录 `scoring_rules_version`、`engine_version`、`prompt_version`；报告 payload 记录这些版本，保证横向比较可复现。
7. 评分开关：全局设置默认关闭；场景 `scoring.enabled` 只作为能力标识/默认建议；用户显式开启后才评分。
8. 新模型移除 4 维类型（`Dimension` 固定 union）、固定 CHECK、固定权重 Prompt、0–5 刻度；旧表/旧行保留 legacy，不迁移；ADR-0009 的固定维度/刻度部分由本 ADR 修订，证据校验逻辑保留。

## 理由

- 场景（技术负责人/全栈/产品经理）需要不同评分维度；固定 4 维无法表达场景差异。
- 0–100 与场景配置一致，报告可直接展示；不再需要 0–5 换算。
- 全局默认关闭尊重 Q2 B；场景 enabled 只表达能力，不覆盖用户设置。
- 记录规则/引擎/Prompt 版本，才能做“考虑评分规则一致性”的横向比较。

## 备选方案

| 方案 | 优点 | 缺点 | 未采用原因 |
|---|---|---|---|
| 保留 4 维，把 5 维映射到 4 维 | 兼容旧数据 | 映射不自然，丢失场景差异 | 人工裁定 Q5-g A 改为动态 |
| 快照存 5 维但评分仍用 4 维 | 改动小 | 两套模型并存，快照不生效 | 与 Q5-f 目标冲突 |
| 保持 0–5，展示换算 | 迁移小 | 场景配置 0–100 不生效 | 人工裁定 Q5-h A |
| 直接改 `turn_scores` CHECK/0–100 | 表结构统一 | 需要重建表/有损转换旧值 | Q14 修正：旧行不得有损转换，改用新结构或安全迁移 |
| 场景 enabled 直接开启 | 配置直观 | 覆盖 Q2 B 默认关闭 | 人工裁定 Q5-i A |

## 后果

- 正面：评分维度随场景变化；报告/比较可复现；4 维模型移除，类型与 Prompt 单源。
- 负面：`Dimension` 类型、`turn_scores.dimension` CHECK、`scoreTurn` Prompt、报告 payload、证据规则、历史数据迁移都要改；旧 4 维/0–5 数据保留为 legacy，不做有损转换。
- 需要同步修改的文档/契约：`src/shared/engine.ts`、`backend/app/store/schema/`、`src/main/llm/prompts.ts`、`src/main/interview/scorer.ts`、`docs/baseline/contracts.md`。
- 契约变更独立评审；未在 Plan 前实施。

## 关联

- 设计：`docs/records/2.1-target-workflow-design.md` §1.6、§2.6、§2.7、§4.6、§4.9
- 差异：D-34、D-35、D-36、D-39
- Grilling：`docs/records/2.1-grilling-review.md` §0.9.1
- 安全网：CT-05（Schema）、CT-06（Prompt）
