# mirrora 改造文档中心

- 流程版本：v3（2026-12-01）
- 完整流程：[`docs/process/playbook.md`](process/playbook.md)
- 范围：[ADR-0016](decisions/0016-scope.md) —— 本轮只做核心流程重定义

## 状态看板

| 阶段 | 状态 | 记录 |
|---|---|---|
| 0.1 结构测绘 | 🟨 大部分完成，缺架构地图 | [0.1-recon.md](records/0.1-recon.md) |
| 0.2 产品基线 | ⬜ 未开始 | [0.2-product-baseline.md](records/0.2-product-baseline.md) |
| 0.3 行为基线 | ⬜ 未开始 | [0.3-behavior-baseline.md](records/0.3-behavior-baseline.md) |
| **G1** 基线确认 | ⬜ 未通过 | — |
| 阶段 1 安全网 | 🟨 CI/ratchet 完成，契约测试不全 | [1-safety-net.md](records/1-safety-net.md) |
| **G2** 门禁自测 | 🟨 做过双向验证，未正式记录 | — |
| Design 目标流程规格 | ⬜ 未开始 | [2-design.md](records/2-design.md) |
| Plan 切片计划 | ⬜ 未开始 | [3-plan.md](records/3-plan.md) |
| **G3** 规格与计划确认 | ⬜ 未通过 | — |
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

**0.2 产品基线 → 0.3 行为基线 → G1 → Design。**
