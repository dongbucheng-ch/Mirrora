# mirrora 存量改造执行流程

- 版本：v1（2026-11-30）
- 适用：单人维护、无服务端、无可并行旧系统、有回滚需求的中小型存量项目
- 生命周期：Brainstorm → Design → Plan → Execute → Verify → Ship

---

## 一、总览

### 1.1 九步与生命周期

| # | 步骤 | 生命周期 | 产出 | 门禁 |
|---|---|---|---|---|
| 1 | 项目侦察 | **Brainstorm** | 架构地图、技术债清单、红黄绿信号 | — |
| 2 | 产品基线重建 | **Brainstorm** | 承诺清单、实现度对照、缺口清单 | — |
| 3 | 技术基线重建 | **Brainstorm** | 行为基线、契约清单、量化指标 | **G1** |
| 4 | 安全网 | **使能**（跨阶段） | CI、ratchet、不变量契约测试 | **G2** |
| 5 | 存量 Spec 基线化 | **Design** | 逐条现状 Spec（含状态标注） | — |
| 6 | 目标规格 | **Design** | 目标规格、差异说明、ADR | — |
| 7 | 切片计划与冻结 | **Plan** | 切片表、顺序、回滚点 | **G3** |
| 8 | 执行 | **Execute** | 逐片代码变更与验证记录 | **G4** |
| 9 | 交付 | **Ship** | 发版、文档重生成、复盘 | **G5** |

### 1.2 流程形态

```
Brainstorm              Design           Plan      Execute        Ship
┌──────────────┐   ┌──────────────┐  ┌───────┐  ┌────────┐  ┌────────┐
│ 1 侦察        │   │ 5 Spec 基线   │  │7 切片  │  │8 逐片   │  │9 交付   │
│ 2 产品基线    │→G1│ 6 目标规格    │→ │  计划  │→G3│  执行  │→G4│  发版   │→G5
│ 3 技术基线    │   └──────────────┘  └───────┘  └────────┘  └────────┘
└──────────────┘          ↑                          ↑
        ↓                 │                          │
   ┌─────────────────────────────────────────────────────┐
   │ 4 安全网（一次性使能，必须在设计之前建好）              │ → G2
   └─────────────────────────────────────────────────────┘
```

### 1.3 为什么是 9 步

- **步骤 7 独立成 Plan**：切片表是 Execute 的唯一输入，不能和规格混在一起。
- **步骤 9 独立成 Ship**：发版、文档重生成、复盘是三件事的组合，不是"执行完顺手做"。
- **步骤 4 不在生命周期内**：它是唯一的一次性准备工作，必须夹在"摸清现状"与"定方案"之间。先知道代码怎么跑（步骤 3），才能给不变量写测试；先有测试（步骤 4），才敢在设计阶段（步骤 5–6）说"这部分不能动"。

### 1.4 Verify 为什么不设独立步骤

**因为验证必须贯穿每一步，设成"最后的阶段"就等于把安全网建在改造之后。**

| 层级 | 位置 | 形式 |
|---|---|---|
| 单片验证 | 步骤 8 内部，每片必做 | 验证命令 + 输出 |
| 安全网自测 | G2 | 故意违规，CI 必须拦 |
| 试运行验收 | G4 | 样板切片端到端跑通 |
| 整体验收 | G5 | 全量检查 + 启动冒烟 |

---

## 二、Skill 分派总表

### 2.1 分派原则

1. **一步一个主 skill**，不叠加。多数 skill 会改写流程状态或产出文件，同时跑会互相覆盖。
2. **条件 skill 只在触发条件满足时用**，不作为默认步骤。
3. **调查阶段（1–3）只用只读 skill**。
4. **无合适 skill 的步骤如实标注**，不强套。

### 2.2 分派表

| # | 步骤名 | 生命周期 | 必用 skill | 条件 skill（触发时用） |
|---|---|---|---|---|
| 1 | 项目侦察 | **Brainstorm** | `mattpocock/skills:improve-codebase-architecture` | `mattpocock/skills:research` → 需要外部方案或竞品对比时 |
| 2 | 产品基线重建 | **Brainstorm** | **无对应 skill**（人工 + Explore 子代理） | `obra/superpowers:brainstorming` → 承诺条目含糊、需澄清意图时 |
| 3 | 技术基线重建 | **Brainstorm** | `mattpocock/skills:domain-modeling` | `mattpocock/skills:diagnosing-bugs` → 定位异常路径时 |
| 4 | 安全网 | **使能**（跨阶段） | `obra/superpowers:test-driven-development` | — |
| 5 | 存量 Spec 基线化 | **Design** | `github/spec-kit:/speckit-specify` | `mattpocock/skills:to-spec` → spec-kit 未装时替代 |
| 6 | 目标规格 | **Design** | `mattpocock/skills:grilling` | `mattpocock/skills:grill-with-docs` → 对文档而非对话施压（二选一） |
| 7 | 切片计划与冻结 | **Plan** | `mattpocock/skills:to-tickets` | — |
| 8 | 执行 | **Execute** | `mattpocock/skills:implement` | `mattpocock/skills:code-review` → 每片合并前 |
| 9 | 交付 | **Ship** | `mattpocock/skills:pr` | `obra/superpowers:finishing-a-development-branch` → 分支收尾<br>`mattpocock/skills:retro` → 复盘 |
| 全程 | — | — | — | `mattpocock/skills:wayfinder` → 单个会话装不下的决策地图 |

**合计 13 个 skill，其中必用 8 个。**

### 2.3 生命周期分布

| 生命周期 | 步骤 | 步数 |
|---|---|---|
| **Brainstorm** | 1、2、3 | 3 |
| **Design** | 5、6 | 2 |
| **Plan** | 7 | 1 |
| **Execute** | 8 | 1 |
| **Ship** | 9 | 1 |
| 使能（跨阶段） | 4 | 1 |

Brainstorm 占 3 步是存量项目的特征——必须先摸清三个基线（代码 / 产品 / 技术）才谈得上设计。新项目这里通常只有 1 步。

### 2.4 Skill 来源与核实数据

| 仓库 | Stars | Forks | 最近提交 | 提供 |
|---|---:|---:|---|---|
| [mattpocock/skills](https://github.com/mattpocock/skills) | 335,953 | 28,300 | 2026-11-30 | 27 个 skill |
| [obra/superpowers](https://github.com/obra/superpowers) | 330,262 | 29,430 | 活跃 | 15 个 skill |
| [github/spec-kit](https://github.com/github/spec-kit) | 153,026 | 13,747 | 2026-11-26 | `/speckit-*` 命令 |

> 数据经 GitHub API 核实，2026-11-30。

### 2.5 安装状态（2026-11-30 已核实）

| 资源 | 状态 |
|---|---|
| `superpowers@claude-plugins-official` v7.0.2 | ✅ 已启用（15 个 skill） |
| `mattpocock-skills@claude-plugins-official` v1.3.1 | ✅ 已安装并启用（27 个 skill） |
| `github/spec-kit` | ✅ 通过 `uvx` 运行，无需全局安装 |

**16 个流程 skill 逐个核实全部可用**：

| 分类 | Skill | 归属 |
|---|---|---|
| 必用 | `improve-codebase-architecture` | mattpocock/engineering |
| 必用 | `domain-modeling` | mattpocock/engineering |
| 必用 | `test-driven-development` | superpowers |
| 必用 | `grilling` | mattpocock/productivity |
| 必用 | `to-tickets` | mattpocock/engineering |
| 必用 | `implement` | mattpocock/engineering |
| 必用 | `pr` | mattpocock/engineering |
| 必用 | `/speckit-specify` | spec-kit |
| 条件 | `research`、`diagnosing-bugs`、`to-spec`、`grill-with-docs`、`code-review`、`retro`、`wayfinder` | mattpocock |
| 条件 | `brainstorming`、`finishing-a-development-branch` | superpowers |

> **命名空间说明**：`mattpocock/skills:<skill>` 与 `obra/superpowers:<skill>` 指来源仓库；实际调用用裸 skill 名（如 `grilling`）。

### 2.6 安装命令（供其他机器复现）

```bash
# 启用已下载的 superpowers
claude plugin enable superpowers@claude-plugins-official

# 安装 mattpocock 技能包（自更新）
claude plugin install mattpocock-skills@claude-plugins-official

# spec-kit：无需安装，直接用 uvx 运行
uvx --from git+https://github.com/github/spec-kit.git specify init --here

# 每个仓库执行一次：选择 issue tracker 与文档目录
/setup-matt-pocock-skills
```

> `mirrora` 无远端、无 issue tracker，在 setup 时须选**本地文件模式**，否则 `to-spec`、`to-tickets`、`wayfinder` 会在第一步卡住。

### 2.7 明确不用

| Skill | 原因 |
|---|---|
| `mattpocock/skills:implement-spec` | 面向整份规格一次性实现，与逐片推进冲突 |
| `obra/superpowers:subagent-driven-development`、`dispatching-parallel-agents` | 单人项目不需要并行编排 |
| `ask-matt`、`teach`、`handoff`、`wait-what`、`to-questionnaire`、`prototype`、`wizard` | 与本流程无关 |
| `bmad-*` 全家桶 | 需 `_bmad/` 工程根 + `bmad-facilitate`（本机均无），且会接管 ticket tree，与 `docs/` 冲突 |
| 任何写操作 skill 用于步骤 1–3 | 调查阶段必须只读 |

---

## 三、逐步执行

### 步骤 1 · 项目侦察

| 项 | 内容 |
|---|---|
| 生命周期 | Brainstorm |
| 主 skill | `mattpocock/skills:improve-codebase-architecture` |
| 条件 skill | `mattpocock/skills:research`（需外部方案对比时） |

**做什么**

1. 扫全仓：入口、模块、依赖方向、进程边界。
2. 统计体量：文件行数分布、超大文件（>500 行）、空目录。
3. 找技术债：死代码、重复定义、失效引用。
4. 打红黄绿：构建 / 类型 / 测试 / 依赖四维。

**纪律**：只描述，不设计。出现"建议改成……"即视为越界。

**产出**：`docs/records/step-1-recon.md` + `docs/baseline/`

---

### 步骤 2 · 产品基线重建

| 项 | 内容 |
|---|---|
| 生命周期 | Brainstorm |
| 主 skill | **无**（人工 + Explore 子代理） |
| 条件 skill | `obra/superpowers:brainstorming`（承诺含糊时） |

**做什么**

1. 逐段读 `README.md`、`AGENT.md`，提取可验证的承诺陈述。
2. 每条承诺给出验证方式（哪段代码 / 哪个命令能证明）。
3. 对照技术基线判定实现度：完全 / 部分 / 未实现 / 超出。
4. 产出缺口清单：承诺了没做的、做了没承诺的。

**为什么必须有**：技术基线知道"代码怎么跑"，不知道"产品该是什么"。缺了它，步骤 6 的规格只能靠猜。

**为什么没有合适 skill**：主流 skill 都是"推进决策"导向，而这一步是"核对既有承诺"。强套会引入流程开销而不产生价值。

**产出**：`docs/records/step-2-product-baseline.md`

---

### 步骤 3 · 技术基线重建

| 项 | 内容 |
|---|---|
| 生命周期 | Brainstorm |
| 主 skill | `mattpocock/skills:domain-modeling` |
| 条件 skill | `mattpocock/skills:diagnosing-bugs`（定位异常路径时） |

**做什么**

1. 行为基线：状态机全图、端到端时序、失败路径、关键常量。
2. 契约清单：IPC、stdio 协议、数据库 schema、Prompt 结构 + 重复定义。
3. 量化指标：构建 / 类型 / lint / 测试 / 依赖 / 大文件，**全部带命令与数字**。
4. 约束清单：已知陷阱、不可动约束。

**产出**：`docs/records/step-3-tech-baseline.md` + `docs/baseline/`

**门禁 G1**：产品基线、技术基线、量化指标三者齐备，每个结论可用命令或 `file:line` 复核。

---

### 步骤 4 · 安全网

| 项 | 内容 |
|---|---|
| 生命周期 | 使能（跨阶段） |
| 主 skill | `obra/superpowers:test-driven-development` |
| 条件 skill | — |

**做什么**

| 工作项 | 要求 |
|---|---|
| Lint 口径修正 | 补 `.venv` 等忽略项，避免基线失真 |
| CI 四件套 | lint / typecheck / build / pytest，一条命令可跑 |
| ratchet | 记录当前错误数，只降不升 |
| 不变量测试 | 只覆盖协议、持久化、解析、证据校验、时序约束 |

**关键纪律**：只给**不变量**写特征测试。即将被重定义的行为不要拍快照，否则等于把要拆的房子焊死。

**门禁 G2**：故意提交一次违规，CI 必须失败。

---

### 步骤 5 · 存量 Spec 基线化

| 项 | 内容 |
|---|---|
| 生命周期 | Design |
| 主 skill | `github/spec-kit:/speckit-specify` |
| 条件 skill | `mattpocock/skills:to-spec`（spec-kit 未装时替代） |

**做什么**

把"现在实际是什么行为"写成可验收条目：

| 字段 | 要求 |
|---|---|
| ID | `SPEC-001` 起 |
| 现状行为 | 一句话描述实际行为 |
| 证据 | `file:line` 或测试名 |
| **状态** | `已完成` / `未完成` / `缺陷` / `待定` / `死代码` |
| 验收方式 | 怎么验证这条行为存在 |

**核心原则**：意图查不出来没关系，只要现状被文档化成可验收条目，它就是基线。后续偏离基线的地方才是"要改"的部分。

**关键纪律**：半成品和缺陷不得被基线化成需求。凡 `TODO`、不可达路径、无入口分支、硬编码临时值，一律标 `未完成` 或 `缺陷`。

**产出**：`docs/records/step-5-spec-baseline.md`

---

### 步骤 6 · 目标规格

| 项 | 内容 |
|---|---|
| 生命周期 | Design |
| 主 skill | `mattpocock/skills:grilling` |
| 条件 skill | `mattpocock/skills:grill-with-docs`（与主 skill 二选一） |

**做什么**

1. 目标规格：目标/非目标、状态机、流程、数据、异常路径。
2. 差异说明：相对步骤 5 基线，每处偏离的理由。
3. ADR：每个"为什么这样定"，含被否决的方案。
4. **压力测试**：用 `grilling` 逐条质疑：
   - 每个状态是否必要？删掉会怎样？
   - 每条异常路径是否有恢复动作？
   - 每个"新增"是否有对应现状缺口？
   - 非目标是否真能不碰？

**为什么必须压力测试**：规格未经质疑就接受，等于把一个人的临时判断写进长期契约。

**产出**：`docs/records/step-6-target-spec.md` + `docs/decisions/`

---

### 步骤 7 · 切片计划与冻结

| 项 | 内容 |
|---|---|
| 生命周期 | Plan |
| 主 skill | `mattpocock/skills:to-tickets` |
| 条件 skill | — |

**做什么**

1. 把目标规格拆成切片，每片必须带：

| 字段 | 要求 |
|---|---|
| ID | `S-01` 起 |
| 目标 | 一句话，单一目的 |
| SPEC 条目 | 引用步骤 5 的 `SPEC-xxx` |
| 文件边界 | 明确目录/文件，禁止跨片 |
| 验证命令 | 一条可执行命令 + 期望结果 |
| 回滚方式 | `git revert` 或开关 |
| 依赖 | 前置切片 |
| 预估 | ≤ 1 天 |

2. 排序：契约与测试先行 → 状态机纯化 → 编排层 → IPC 适配 → 页面（UI 最后）
3. 限额：单片 < 400 行 / < 15 文件，超了拆。

**门禁 G3**：每片有验证命令与回滚点、映射到 SPEC 条目、无超限切片、规格已冻结。

---

### 步骤 8 · 执行

| 项 | 内容 |
|---|---|
| 生命周期 | Execute |
| 主 skill | `mattpocock/skills:implement` |
| 条件 skill | `mattpocock/skills:code-review`（每片合并前） |

**单片 SOP（七步）**

```
建分支 norm/<切片名>
  → 改动（限文件边界）
  → 本片验证命令
  → 自审 diff（无切片外改动）
  → PR（描述含验证命令与输出）
  → 评审
  → 合并 → 更新基线数字
```

**纪律**

- 一次只动一个 seam（Vue / Node / Python 不同时改）。
- 契约变更单独成片，不与其他改动混合。
- 无验证命令的切片不得开始。
- 子任务不得自行 merge / rebase / push。

**门禁 G4**：样板切片端到端通过，步骤可复用为后续模板。

---

### 步骤 9 · 交付

| 项 | 内容 |
|---|---|
| 生命周期 | Ship |
| 主 skill | `mattpocock/skills:pr` |
| 条件 skill | `obra/superpowers:finishing-a-development-branch`、`mattpocock/skills:retro` |

**做什么**

| 项 | 要求 |
|---|---|
| 发版 | 遵循 semver；`npm run build:mac` 产物可启动 |
| 启动冒烟 | 能起、sidecar 握手、完成一次完整面试 |
| **门禁自测** | 故意违规，CI 必须失败 |
| 文档重生成 | `AGENT.md` 描述章节手工重写；坑章节按步骤 5 状态更新；`README.md` 与实际对齐 |
| ADR 归档 | `docs/decisions/` |
| 复盘 | 基线 vs 现状数字对比，产出下一轮 Backlog |

> 单人项目没有"切换"概念——改完发版即切换。重构期不双写 `AGENT.md`，末期一次性重生成。

**门禁 G5**：全量验证 + 冒烟 + 文档重生成 + 门禁自测 + 复盘，五项齐备。

---

## 四、门禁速查

| 门禁 | 通过条件 | 阻塞后果 |
|---|---|---|
| **G1** | 产品基线 + 技术基线 + 量化指标齐备且可复核 | 无法定义目标 |
| **G2** | 故意违规能被 CI 拦住 | 后续改动静默回潮 |
| **G3** | 切片全带验证命令与回滚点、规格已冻结 | 范围失控 |
| **G4** | 样板切片端到端通过且步骤可复用 | 批量推进无模板 |
| **G5** | 全量验证 + 冒烟 + 文档重生成 + 门禁自测 + 复盘 | 交付不完整 |

---

## 五、记录规范

| 规则 | 要求 |
|---|---|
| 一步一记录 | `docs/records/step-N-*.md`，未开始也保留骨架 |
| 数字必须可复现 | 命令 + 日期 + 环境 |
| 结论必须可追溯 | `file:line` 或命令输出 |
| 基线冻结 | G1 确认后只增不改，修订以「补记」追加 |
| 决策进 ADR | 影响范围、契约、架构的选择写 `docs/decisions/` |
| 不双写 | 重构期只维护决策记录，`AGENT.md` 末期重生成 |

---

## 六、红线

1. **步骤 1–3 只读**：调查阶段不得改代码，也不得写"建议改成"。
2. **安全网不可后置**：没有 G2 不得进入步骤 8。
3. **半成品不进基线**：步骤 5 中 `未完成`、`缺陷`、`死代码` 必须显式标注。
4. **不给旧流程拍快照**：将被重定义的行为写新规格的测试，不写旧行为快照。
5. **规格必须被质疑**：步骤 6 未经压力测试不得冻结。
6. **一次只动一个 seam**：跨层改动不同时进行。
7. **契约变更单独评审**：IPC、stdio、SQLite schema、Prompt 结构不得藏在重构 PR 里。
8. **单片限额**：< 400 行 / < 15 文件。
9. **无验证不改动**：没有验证命令的切片不得开始。
10. **门禁必须自测**：故意违规要能被拦住，否则等于没有门禁。

---

## 七、AI 协作规则

- 一次只执行一个步骤或一个切片。
- 所有产出必须可复核（命令输出或 `file:line`）。
- 不修改范围外文件；不自行 `commit` / `push`。
- 调查阶段不产生代码改动。
- 与既有结论冲突时先停下报告，不自行扩大范围。
- 并行仅限文件不重叠、配置源不重叠、无共享契约变更的任务。

---

## 八、裁剪说明

| 场景 | 调整 |
|---|---|
| 无产品负责人 | 步骤 6 退化为"忠实记录现状 + 只做技术治理"；步骤 5 的状态标注权重提高 |
| 项目极小（< 3k 行） | 步骤 1、2、3 合并为一次盘点 |
| 已有 CI 与测试 | 步骤 4 压缩为"补 ratchet + 门禁自测" |
| 多人协作 | 恢复企业 Spec Workflow 与独立切换阶段，本版不适用 |
| 已有 issue tracker | `to-spec` / `to-tickets` 直接可用，无需本地文件模式 |

---

## 九、附：已评估但未采用的方案

### 9.1 BMad 全家桶

| 项 | 评估 |
|---|---|
| 优势 | 多 agent 分工（Winston 架构 / John 需求 / Sofia 拆票）、ticket tree、企业流程完整 |
| 阻塞 | 需 `_bmad/` 工程根 + `bmad-facilitate`（本机均未安装）；会接管规格/任务/记忆三处，与 `docs/` 冲突 |
| 结论 | 不采用。若采用需二选一：弃用 `docs/` 体系，或只借用其 `bmad-project-context` 刷新 AGENT.md |

### 9.2 mindfold-ai/Trellis

| 项 | 评估 |
|---|---|
| 优势 | `.trellis/spec` 版本化规格 + `tasks` + `workspace` 会话记忆；Finish 阶段把经验回写 spec |
| 阻塞 | 最近提交 2026-09-29，约 2 个月未更新；AGPL-3.0；接管 `.trellis/` 与 `docs/` 重叠 |
| 结论 | 暂不采用。其"经验回写"设计已由步骤 5 + 步骤 9 的文档重生成覆盖 |

### 9.3 十一阶段企业版流程

| 项 | 评估 |
|---|---|
| 优势 | 产品基线、存量 Spec 基线化、试运行、分阶段门禁（本版已吸收这四点） |
| 阻塞 | 第二部分（开发规范 + Agent Skills 适配 + 企业 Spec Workflow 冻结）对单人项目过重；"正式切换"在无旧系统并行时不成立 |
| 结论 | 已裁剪合并进本文流程 |
