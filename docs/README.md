# mirrora 改造文档中心

- 流程版本：v3（2026-12-01）
- 完整流程：[`docs/process/playbook.md`](process/playbook.md)
- 范围：[ADR-0016](decisions/0016-scope.md) —— 本轮只做核心流程重定义

## 状态看板

| 阶段 | 状态 | 记录 |
|---|---|---|
| 0.1 结构测绘 | ✅ 已完成 | [0.1-recon.md](records/0.1-recon.md) |
| 0.2 产品基线 | ✅ 已完成 | [0.2-product-baseline.md](records/0.2-product-baseline.md) |
| 0.3 行为基线 | ✅ 已完成 | [0.3-behavior-baseline.md](records/0.3-behavior-baseline.md) |
| **G1** 基线确认 | ✅ 已通过 | [0.1](records/0.1-recon.md)、[0.2](records/0.2-product-baseline.md)、[0.3](records/0.3-behavior-baseline.md) |
| 阶段 1 安全网 | ✅ CI/ratchet/契约测试就绪 | [1.1-safety-net-plan.md](records/1.1-safety-net-plan.md)、[1.2-safety-net-implementation.md](records/1.2-safety-net-implementation.md) |
| **G2** 门禁自测 | ✅ 已通过（故意违规被拦截） | [1.2](records/1.2-safety-net-implementation.md) |
| Design 目标流程规格 | ✅ 已完成（含 R11/Q11 裁定） | [2.1-target-workflow-design.md](records/2.1-target-workflow-design.md) |
| Plan 切片计划 | ✅ 已定稿：20 个 ticket | [g3-plan-final.md](records/g3-plan-final.md)、`.scratch/mirrora-refactor/issues/` |
| **G3** 规格与计划确认 | 🟨 待人工审批 | — |
| Execute 逐片重定义 | ⬜ 未开始 | [4-execute.md](records/4-execute.md) |
| **G4** 验收 | ⬜ 未通过 | — |
| **G5** 发布审批 | ⬜ 未通过 | — |
| Ship 交付 | ⬜ 未开始 | [ship.md](records/ship.md) |
| **G6** 发布后确认 | ⬜ 未通过 | — |

状态：⬜ 未开始 · 🟨 进行中 · ✅ 已完成

## 前置卫生（Slice 0–7）

2026-11-30 至 12-01，在流程确定之前执行的一批技术卫生整改。明细见
[`_bmad-output/recon-mirrora/recon-mirrora.md`](../_bmad-output/recon-mirrora/recon-mirrora.md) §Remediation backlog。

摘要：lint 24 error → 0；新增 CI（Node + Python 双 job）；前端测试 0 → 49 用例；
契约类型 8 种收敛到 1 处；死评分路径删除 159 行；引擎方法名契约自检；
`AGENTS.md` 重写（原文件名 `AGENT.md` 从未被加载）；三个超大模块拆分。

> 这些数字是改动过程中的快照，**不作为 G1 基线**。

## 目录

| 路径 | 用途 |
|---|---|
| `docs/process/playbook.md` | 流程定义、门禁、红线、Skill 分派 |
| `docs/records/` | 各阶段记录 |
| `docs/baseline/` | 0.1–0.3 的基线产物 |
| `docs/decisions/` | ADR，技术决策的唯一权威 |
| `docs/issues/` | 缺陷清单 |
| `docs/pitfalls.md` | 20 条跨模块陷阱 |

## 下一步

**G3 人工审批 → Execute（暂未批准）。** Execute Preparation 见 `records/execute-preparation-final.md`。
