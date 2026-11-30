# mirrora 改造文档中心

- 流程版本：v2（B-only，2026-12-01）
- 完整流程：[`docs/process/playbook.md`](process/playbook.md)
- 范围决策：[`docs/decisions/0016-scope-b-only.md`](decisions/0016-scope-b-only.md)

## 状态看板

| 位置 | 状态 | 记录 |
|---|---|---|
| 0.1 结构测绘 | 🟨 大部分完成，缺架构地图 | [0.1-recon.md](records/0.1-recon.md) |
| 0.2 产品基线 | ⬜ 未开始 | [0.2-product-baseline.md](records/0.2-product-baseline.md) |
| 0.3 行为基线 | ⬜ 未开始 | [0.3-behavior-baseline.md](records/0.3-behavior-baseline.md) |
| **G1a** 结构基线确认 | ⬜ 未通过 | — |
| **G1b** 产品与行为基线确认 | ⬜ 未通过 | — |
| 阶段 1 安全网 | 🟨 CI/ratchet 完成，契约测试不全 | [1-safety-net.md](records/1-safety-net.md) |
| **G2** 门禁自测 | 🟨 做过双向验证，未正式记录 | — |
| **SCOPE** 改造范围 | ✅ **B-only**（2026-12-01） | [ADR-0016](decisions/0016-scope-b-only.md) |
| 轨道 A 规范化 | ⛔ 已关闭 | [A-track-closed.md](records/A-track-closed.md) |
| **B 轨 Design** 目标流程规格 | ⬜ 未开始 | [B-design.md](records/B-design.md) |
| **B 轨 Plan** 切片计划 | ⬜ 未开始 | [B-plan.md](records/B-plan.md) |
| **G4** B 轨规格与计划确认 | ⬜ 未通过 | — |
| **B 轨 Execute** 逐片重定义 | ⬜ 未开始 | [B-execute.md](records/B-execute.md) |
| **G6** 重定义验收 | ⬜ 未通过 | — |
| **G7** 发布审批 | ⬜ 未通过 | — |
| **Ship** 交付 | ⬜ 未开始 | [ship.md](records/ship.md) |
| **G8** 发布后确认 | ⬜ 未通过 | — |

状态：⬜ 未开始 · 🟨 进行中 · ✅ 已完成 · ⛔ 关闭

## 已完成的前置卫生（Slice 0–7）

2026-11-30 至 12-01，在流程确定之前执行的一批技术卫生整改，按 ADR-0016 记为**前置卫生**，
不再追溯补写 A 轨的 Design / Plan。明细见
[`_bmad-output/recon-mirrora/recon-mirrora.md`](../_bmad-output/recon-mirrora/recon-mirrora.md) §Remediation backlog。

摘要：lint 24 error → 0；新增 CI（Node + Python 双 job）；前端测试 0 → 49 用例；
契约类型 8 种收敛到 1 处；死评分路径删除 159 行；引擎方法名契约自检；
`AGENTS.md` 重写（原文件名 `AGENT.md` 从未被加载）；三个超大模块拆分。

注意：其中的数字是当时的快照，**不作为 G1 基线**。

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

**0.2 产品基线 → 0.3 行为基线 → G1b → B 轨 Design。**

B 轨的入口是 G1b，它一天不过，核心流程重定义就一天不能启动。
