# ADR-0024 · 面试配置解析与覆盖档位

- 状态：**已裁定（Q5-j C / Q5-m A / Q5-l C / Q9-2 A；Q7 Plan 落地约束）**；具体映射数值待 Plan/人工确认
- 日期：2026-12-01
- 关联差异：D-37、D-38、D-42
- 关联 ADR：ADR-0017（会话/快照）、ADR-0023（场景化评分）、ADR-0020（追问默认）

> 方向已人工裁定；档位映射数值待 Plan/人工。

## 背景

Q5-f 的场景快照包含 `question_count`、`duration_minutes`、`follow_up_depth`、`follow_up_rules[]`。现有 UI 用 preset（quick/standard）与 followup（gentle/standard/pressure），代码中有全局常量 8/15 题、深度 0/1/3。Q5-m 要求 Scenario 作为默认值来源，preset/followup 只是覆盖档位，且不能写死全局 8/15。

## 人工裁定（2026-12-01）

- **Q9-2 A**：保留 5 阶段为结构；场景 `question_types/objectives/difficulty/seniority` 仅作为 Prompt 输入。
- **Q5-j C**：Scenario 给默认值，用户可覆盖；Session 快照记录最终生效值。
- **Q5-m A**：沿用 preset/followup 作为覆盖档位；Scenario 是默认来源；不允许把 preset 固定映射到全局 8/15；统一解析生效配置；不采用自由输入。
- **Q5-l C**：追问规则 = 代码硬规则 + `follow_up_rules[]` Prompt 文本补充。

## 决策

1. **Scenario 默认值**：`scenario_snapshot.interview_config` 提供 `question_count`、`duration_minutes`、`follow_up_depth`、`follow_up_rules`。
2. **preset 覆盖档位**：`quick` / `standard` 是基于场景默认值的相对档位，不是独立权威配置；不得写死 8/15。具体映射（如较短/默认/较长、乘数或取整规则）在 Plan 阶段提出并由人工确认；本 ADR 不固定数值。
3. **followup 覆盖档位**：`gentle` / `standard` / `pressure` 覆盖追问深度；与 `follow_up_rules`（自然语言追问策略）是两个概念。`follow_up_rules` 只作为 Prompt 文本补充。
4. **统一解析器**：新增纯函数 `resolveEffectiveConfig(scenarioSnapshot, preset, followup)`，输出 `effective_config`：
   ```json
   {
     "preset": "quick|standard",
     "followup": "gentle|standard|pressure",
     "question_count": 8,
     "duration_minutes": 15,
     "follow_up_depth": 2,
     "follow_up_rules": ["..."]
   }
   ```
   所有模块（planner、runner、prompt、UI、快照）只读这一个结果，不各自计算。
5. **快照记录**：Session 保存用户选择的 preset/followup 与 `effective_config`；历史会话不受 Scenario 后续变更影响。
6. **追问执行**：代码硬规则决定是否追问与深度；`follow_up_rules[]` 追加到追问/出题 Prompt，影响措辞与角度，不替代代码判定。
7. **无自由输入**：用户只能在档位中选择，不能直接编辑题数/时长/深度。

## 档位映射框架（Agent 提议，数值待 Plan/人工）

> 以下只给相对关系，不固定数值；现有代码 quick=8、standard=15、深度 0/1/3 仅作为参考。

| 档位 | 相对规则（提议） |
|---|---|
| `preset=quick` | `question_count = scenario.question_count`；`duration_minutes = scenario.duration_minutes`；即“场景默认档” |
| `preset=standard` | `question_count = expand(scenario.question_count, k_standard)`，`k_standard > 1`；`duration` 按题数等比或单独系数缩放；现有 8→15 是参考，不作为全局常量 |
| `followup=gentle` | `follow_up_depth = 0` |
| `followup=standard` | `follow_up_depth = scenario.follow_up_depth` |
| `followup=pressure` | `follow_up_depth = scenario.follow_up_depth + d_pressure`，`d_pressure >= 1` |
| `duration` | 优先按 `question_count` 等比缩放；若场景配置了独立时长，则以场景值为 quick 基准 |
| 解析器 | `resolveEffectiveConfig` 返回 `{preset, followup, question_count, duration_minutes, follow_up_depth, follow_up_rules}` |

具体 `k_standard`、`d_pressure`、取整规则在 Plan 阶段提出并由人工确认；本 ADR 不固定数值。

**Q7 Plan 落地约束**：映射表集中放在带版本的共享 resolver（建议 `src/shared/interview-config.ts`），Scenario 提供默认，preset/followup 只做覆盖；所有入口调用同一 resolver，不在 Main/Renderer 各写一份。具体数值仍待 Plan 提案并人工确认。

## 理由

- Scenario 是场景默认值的唯一来源；preset/followup 只是用户覆盖，避免“全局 8/15”与场景配置冲突。
- 统一解析器消除 planner/runner/UI/Prompt 各自计算导致的漂移。
- 快照记录 effective config 才能复现历史；档位与最终值同时保留便于横向比较。
- 自然语言追问规则作为 Prompt 补充，保留灵活性；是否追问仍由代码硬规则控制，避免不可复现。

## 备选方案

| 方案 | 优点 | 缺点 | 未采用原因 |
|---|---|---|---|
| preset 作为独立权威（全局 8/15） | 实现简单 | 与场景默认值冲突 | 人工裁定 Q5-m A 禁止 |
| 用户自由输入题数/时长/深度 | 最灵活 | UI/校验复杂，难比较 | 人工裁定 Q5-m A 不采用 |
| follow_up_rules 直接作为可执行规则 | 可复现 | 需规则 DSL/引擎 | 人工裁定 Q5-l C 选 Prompt 补充 |
| 各模块自行解析 | 少一个模块 | 配置漂移、难测试 | 人工裁定要求统一解析 |

## 后果

- 正面：配置单源、可复现；场景与用户覆盖解耦；追问规则有明确边界。
- 负面：新增 shared resolver 与 `effective_config` 快照字段；Plan 阶段需确定档位映射数值；UI 需展示档位与最终值。
- 需要同步修改的文档/契约：`src/shared/`（EffectiveConfig 类型）、`src/main/interview/planner`、`src/renderer` 开始面试页、`sessions.effective_config` 迁移。
- 具体数值未定；Plan 前不得硬编码。

## 关联

- 设计：`docs/records/2.1-target-workflow-design.md` §1.6、§2.4、§2.6、§4.9
- 差异：D-37、D-38、D-42
- Grilling：§0.9.3
