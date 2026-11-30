# mirrora 改造流程

- 版本：v3（2026-12-01）
- 适用：单人维护、无服务端、无可并行旧系统、有回滚需求的中小型存量项目
- 生命周期：Brainstorm → Design → Plan → Execute → Verify → Ship
- 取代：v1 九步流程（ADR-0002 已废止）、v2 双轨流程（已废止）

---

## 一、流程

```mermaid
flowchart TD
    A["Brainstorm · 阶段 0：认知<br/>0.1 结构测绘<br/>0.2 产品基线<br/>0.3 行为基线"]
    A --> G1{"G1 基线确认"}

    G1 --> D1["Design · 安全网设计<br/>CI / ratchet / 不变量契约"]
    D1 --> E1["Execute · 安全网建设<br/>CI / lint / typecheck / build / test<br/>ratchet / 契约测试"]
    E1 --> G2{"G2 门禁自测<br/>故意违规必须被拦截"}

    G2 --> D2["Design · 目标流程规格<br/>差异分析 / ADR / Grilling 压测"]
    D2 --> P1["Plan · 切片计划<br/>依赖 / 每片验证命令 / 回滚点"]
    P1 --> G3{"G3 规格与计划确认"}

    G3 --> E2["Execute · 逐片重定义<br/>实现目标流程 + 契约验证"]
    E2 --> V1["Verify · G4 验收"]
    V1 -->|"不通过 → 补片或回滚"| E2

    V1 --> R["Release Readiness<br/>全量回归 / 冒烟 / 迁移 / 回滚方案"]
    R --> G5{"G5 发布审批"}
    G5 -->|"不通过 → 回到 Verify"| V1
    G5 --> S["Ship · 交付<br/>发版 / 文档重生成 / 变更记录"]
    S --> G6{"G6 发布后确认<br/>产物可启动 / 核心流程走通"}
    G6 --> END["复盘与归档<br/>经验沉淀 / 技术债更新"]
```

### 1.1 图注（必须遵守）

1. **验收失败回到 Execute**；G5 不通过回到 Verify。不存在"失败了继续前进"。
2. 安全网分两层：通用层（CI + ratchet）在 G2 前完成；契约测试在 Execute 前按切片需要补齐。
3. 同文件 / 同契约 / 同 schema 不同时改。
4. 没有验证命令的切片不得开始。

---

## 二、阶段详解

### 0.1 结构测绘（Brainstorm）

只读地建立仓库全局认知：架构地图、体量热点、技术债清单、红黄绿四维。
**纪律**：只描述，不设计。

产出：`docs/records/0.1-recon.md` + `docs/baseline/recon.md`

### 0.2 产品基线（Brainstorm）

回答"产品承诺了什么，做到了哪一步"。逐条提取 `README.md` / `AGENTS.md` 中的可验证承诺，
对照代码判定实现度。

产出：`docs/records/0.2-product-baseline.md`

### 0.3 行为基线（Brainstorm）

回答"系统实际怎么跑"：状态机、时序、契约、失败路径、关键常量。

产出：`docs/records/0.3-behavior-baseline.md` + `docs/baseline/`

**门禁 G1**：三份基线齐备，每个结论可用命令或 `file:line` 复核。

---

### 阶段 1 安全网（Design + Execute）

| 层 | 内容 | 时机 |
|---|---|---|
| **通用层** | CI 跑 lint / typecheck / build / test；ratchet 只降不升 | G2 之前 |
| **按片补充层** | 即将改动的契约测试（协议、IPC、schema、Prompt 结构） | Execute 之前 |

**只给不变量写特征测试**：即将被重定义的行为不要拍快照。

**门禁 G2**：故意提交一次违规，CI 必须失败。

---

### Design · 目标流程规格

| 交付 | 内容 |
|---|---|
| 目标规格 | 目标/非目标、状态机、流程、数据、异常路径 |
| 差异说明 | 相对 0.3 行为基线，每处偏离的理由 |
| ADR | 每个"为什么这样定"，含被否决的方案 |
| 压力测试 | 用 `grilling` 逐条质疑 |

**门禁 G3（前半）**：规格无待定项 + 每条决策可追溯 + 非目标明确。

---

### Plan · 切片计划

每片必须带：目标 / SPEC 条目 / 文件边界 / 验证命令 / 回滚方式 / 依赖 / 预估。

**上限**：< 400 行 / < 15 文件。
**排序**：契约与不变量测试先行 → 状态机 → 编排层 → IPC → 页面（UI 最后）。

**门禁 G3（后半）**：每片有验证命令与回滚点、映射到 SPEC 条目、无超限切片。

---

### Execute · 逐片重定义

```
建分支 → 改动 → 本片验证 → 自审 diff → PR（附验证输出） → 评审 → 合并 → 更新基线
```

**纪律**：一次只动一个 seam；契约变更单独成片；子任务不得自行 merge / push。

---

### Verify · G4

| 层级 | 内容 |
|---|---|
| 单片 | 该片验证命令 + 影响面回归 |
| 契约 | 不变量测试全绿 |
| 整体 | 全量 lint / typecheck / test / build + 启动冒烟 |

---

### Ship · G5 / G6

**G5 发布审批**：全量回归 + 冒烟 + 迁移检查 + 回滚方案。
**G6 发布后确认**：产物可启动 + 核心流程走通。
**复盘**：基线 vs 现状对比，产出下一轮 Backlog。

单人项目没有"切换"概念——改完发版即切换。

---

## 三、Skill 分派

| 阶段 | 主 skill | 条件 skill |
|---|---|---|
| 0.1 结构测绘 | **无**（命令 + Explore 子代理） | `research` |
| 0.2 产品基线 | **无**（人工 + Explore 子代理） | `brainstorming` |
| 0.3 行为基线 | `domain-modeling` | `diagnosing-bugs` |
| 安全网 | `test-driven-development` | — |
| Design 目标规格 | **`grilling`** | `improve-codebase-architecture`（深化候选输入） |
| Plan 切片 | `to-tickets` | — |
| Execute | `implement` | `code-review` |
| Ship | `pr` | `retro`、`finishing-a-development-branch` |

**说明**：`improve-codebase-architecture` 的产出是设计建议，因此归入 Design，
不进 0.1 结构测绘（后者红线是"只描述不设计"）。

---

## 四、记录规范

| 规则 | 要求 |
|---|---|
| 一步一记录 | `docs/records/<编号>-*.md` |
| 数字可复现 | 命令 + 日期 + 环境 |
| 结论可追溯 | `file:line` 或命令输出 |
| 基线冻结 | G1 确认后只增不改，修订以「补记」追加 |
| 决策进 ADR | 范围、契约、架构的选择写 `docs/decisions/` |
| 不双写 | 重构期只维护决策记录，`AGENTS.md` 末期重生成 |

---

## 五、红线

1. **0.1–0.3 只读**：调查阶段不得改代码，也不得写"建议改成"。
2. **安全网不可后置**：没有 G2 不得进入 Execute。
3. **半成品不进基线**：`未完成` / `缺陷` / `死代码` 必须显式标注。
4. **不给旧流程拍快照**：将被重定义的行为写新规格的测试。
5. **规格必须被质疑**：G3 之前必须完成 `grilling`。
6. **一次只动一个 seam**：跨 Vue / Node / Python 不同时改。
7. **契约变更单独评审**：IPC、stdio、SQLite schema、Prompt 结构不得藏在重构 PR 里。
8. **单片限额**：< 400 行 / < 15 文件。
9. **无验证不改动**：没有验证命令的切片不得开始。
10. **门禁必须自测**：故意违规要能被拦住。

---

## 六、AI 协作规则

- 一次只执行一个步骤或一个切片。
- 所有产出必须可复核（命令输出或 `file:line`）。
- 不修改范围外文件；不自行 `commit` / `push`。
- 调查阶段不产生代码改动。
- 与既有结论冲突时先停下报告，不自行扩大范围。
- 并行仅限文件不重叠、配置源不重叠、无共享契约变更的任务。
