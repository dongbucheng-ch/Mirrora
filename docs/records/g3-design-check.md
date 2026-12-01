# G3 · 第一阶段：Design 现状检查

- 日期：2026-12-01
- 性质：只读检查。未修改任何设计资料。
- 检查对象：`docs/records/2.1-target-workflow-design.md`、`2.1-difference-analysis.md`、`2.1-grilling-review.md`、`2.1-plan-decisions.md`、`docs/decisions/`（31 个 ADR）、`docs/baseline/`、`docs/records/execute-preparation-*`、当前仓库代码与工具链。

## 一、已完成事项与证据

### 1.1 目标规格

| 检查项 | 结论 | 证据 |
|---|---|---|
| 目标/非目标 | ✅ | 设计 §1.1–§1.5（含 §1.3 明确不做、§1.5 不属本轮） |
| 目标流程 | ✅ 8 段 | 设计 §2.1–§2.11 |
| 状态机 | ✅ 4 类 | 设计 §3.1（SM-01）、§3.1a（Q5 后 FSM）、§3.2 报告、§3.3 入库、§3.4 进程 |
| 数据与契约 | ✅ | 设计 §4.1–§4.10、§4.12 |
| 异常路径 | ✅ 19 条 | 设计 §五 |
| 决策状态表 | ✅ | 设计 §六、§七、§7.1 |

### 1.2 ADR 与决策追溯

| 检查项 | 结论 | 证据 |
|---|---|---|
| ADR 覆盖 | ✅ 31 个文件 | `docs/decisions/0001`–`0031` |
| Q22–Q60 落地 | ✅ 60 条 Q 行 | `2.1-plan-decisions.md`（60 行）、设计 §4.12 |
| R11-01～R11-12 | ✅ 全部裁定 | `2.1-grilling-review.md` §0.9.20 裁定表 |
| R11-13 | ✅ 已撤回，有追溯 | Grilling §0.9.19.7、§0.9.20「撤回结论」；差异 D-70/D-71 标「已撤回」 |
| 被否决方案 | ✅ | 每个 ADR 有「备选方案」表 |
| Agent 推荐 vs 人工裁定 | ✅ 分离 | Grilling §零 决策来源审计；§0.9.19 标「历史 Agent 提案」，§0.9.20 为人工裁定 |

> 说明：`2.1-grilling-review.md` 中仍保留 1 处 `R11-13` 字样（Q27 行「不得合并 R11-13 的 Presentation/Playback 四维状态」），语义为「禁止引用该已撤回方案」，不构成待定项。

### 1.3 Grilling

| 检查项 | 结论 | 证据 |
|---|---|---|
| 压力测试完成 | ✅ | §0.9.19（提案）、§0.9.20（裁定）、§0.9.21–§0.9.30（Q11-6 与 Q1–Q60） |
| 未回答问题 | 无 | §0.9.30 明确「frontier 已清空」 |
| 相互矛盾结论 | 无发现 | 本轮抽查：`aborted` 口径、旧评分口径、`profiles` 口径、迁移口径、R11-13 口径均一致 |
| 重复讨论已批准决策 | 未发生 | 本轮未重开 Q1–Q60 / R11-01～12 |

### 1.4 现有工程约束

| 检查项 | 结论 | 证据 |
|---|---|---|
| 0.1–0.3 基线 | ✅ | `docs/baseline/` 5 份 + `docs/records/0.*` |
| G1 | ✅ 材料齐备 | 三份基线均有 `file:line` 与命令证据 |
| G2 | ✅ 已通过 | `1.2-safety-net-implementation.md` 记录两次真实违规被拦截 |
| 测试与 CI | ✅ | `npm run verify` 退 0（本文档日期实测） |
| Execute Preparation | ✅ E-01/E-04～E-08 落地；E-02 已回退；E-03 留 Execute | `execute-preparation-final.md`、`-implementation.md` |
| 模块边界 | ✅ | `AGENTS.md:84-90`；`src/main/ipc/result.ts` 已按裁定移除 |
| 迁移机制 | ✅ | `migrate.py` 正则 + 单事务；当前仅 `001_init.sql` |
| 测试组织 | ✅ | `tests/unit/`（6 文件 60 用例）、`backend/tests/`（199 用例） |

## 二、未完成事项

| 项 | 性质 | 是否阻塞 Plan |
|---|---|---|
| Plan 尚未以 ticket 形态产出 | 流程缺口 | 是（本任务第二阶段解决） |
| 运行时边界校验器未全量接入 | 增量使用（Q21 已裁定） | 否 |
| Python 类型检查（mypy/pyright）未引入 | E-01 裁定只加 ruff | 否 |
| 性能参数（FTS5 权重、TTS 队列容量、preset 数值）未实测 | 已标记 Plan 阶段审查 | 否 |
| `docs/README.md` 的 G1/G2 状态此前失真 | 已修正 | 否 |

## 三、冲突与缺失

| 编号 | 项 | 状态 |
|---|---|---|
| K-01 | `2.1-grilling-review.md` 保留 1 处 R11-13 引用 | 语义正确（禁止性引用），不修 |
| K-02 | 设计 §4.12 与 `2.1-plan-decisions.md` 双写同一批 Q 裁定 | 有意双写：前者是设计约束摘要，后者是裁定原文；口径一致 |
| K-03 | `3-plan.md` 当前是表格式初稿，无 ticket 结构 | 本任务第二阶段替换为 ticket 体系 |
| K-04 | Q7/Q8 的「具体数值待确认」 | 已在设计中标注，属 Plan 阶段审查项，不阻塞 |

## 四、Design 是否具备进入 Plan 的条件

| G3 前半条件 | 结论 |
|---|---|
| 规格无阻塞性待定项 | ✅ 唯一待定是 G3 审批本身 |
| 决策可追溯 | ✅ D-xx + Q-xx + ADR |
| Grilling 已完成 | ✅ |
| 非目标明确 | ✅ |
| 差异有解释 | ✅ D-01～D-71 |

**结论：Design 具备进入 Plan 的条件，无阻塞项。**

## 四之二、第二阶段的实际阻塞

本任务要求「必须调用项目现有的 `to-tickets` Skill」。该 Skill 的 frontmatter 为 `disable-model-invocation: true`，Agent 不能通过 Skill 工具调用它；错误信息明确要求由用户自行输入 `/to-tickets`，并禁止 Agent 用其他方式复刻其流程。

因此第二阶段在 Agent 侧被阻塞，需要用户执行：

```text
/to-tickets 用 docs/records/2.1-target-workflow-design.md、2.1-difference-analysis.md、2.1-plan-decisions.md、ADR-0017~0031 作为输入，产出 tracer-bullet 切片，本地写入 .scratch/mirrora-refactor/issues/
```

在此之前的 `3-plan.md` 是手写表格式初稿，按本任务要求应被替换为 ticket 体系，不作为 G3 的 Plan 交付。

## 五、与 G3 前半的偏差说明

设计文档 §八 中最后一项「G3 人工审批未完成」是预期状态，不是缺陷；本任务不自行判定 G3 通过。
