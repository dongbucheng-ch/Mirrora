# 前端目标流程 · 用户旅程、信息架构与状态矩阵

- 状态：**Design 已收口（2026-12-01）**，作为 Plan 输入基线；具体实现约束见 [`frontend-plan-decisions.md`](./frontend-plan-decisions.md)
- 日期：2026-12-01（修订 4，Design 收口）
- 依赖：[`frontend-business-reconstruction.md`](./frontend-business-reconstruction.md)
- 原则：业务决定页面；后端能力不足登记为 Design Gap，不在前端模拟成功
- 权威：ADR-0017 已裁定内容不重新讨论，仅检查一致性

## 〇、本轮裁定落点

| 编号 | 裁定 | 对本文件的约束 |
|---|---|---|
| U-UI-02 | `workspaceId` 唯一业务主标识，`profileId` 仅历史兼容 | 所有页面与 IPC 入参以 `workspaceId` 表达；`profileId` 只在兼容层出现 |
| U-UI-03 | 本轮不定义「偏技术/偏结构」映射 | 场景创建不含该选项；不展示任何伪装的难度语义 |
| U-UI-04 | 批准删除 `SessionsPage`/`SetupWizard`，保留其有效能力 | 「资料库」「从简历模板开始」必须有承接入口 |
| U-UI-05 | 批准四项收敛，但每入口须写明职责/归属/操作 | §二 逐入口列表 |
| U-UI-06 | 不允许 Workspace 内无提示编辑全局 Scenario | §二、J3：查看/切换可内联，编辑必须跳全局入口并提示影响 |
| U-UI-07 | 部分报告入口在 Workspace 详情内的会话记录详情页 | J9、§二 |
| U-UI-08 | `finished`=答完；`closed`=主动结束；不得用 idle 替代业务终态 | J8 |
| U-UI-09 | 有 Session/Report 默认 CONFLICT，force 需二次确认 | J13 |
| U-UI-10 | 会话级快照，全局设置只作新建默认值 | J6 |
| U-UI-11 | 问答库保留为产品能力，先补 Design | J4：置灰 + 说明，不展示虚假可用 |
| U-UI-12 | 模板入口并入 Workspace 创建流程 | J2 |
| U-UI-13 | 新增只读 `scenario.usage`，用于编辑前影响提示 | J3c、§五 |
| U-UI-14 | 部分报告门槛：≥1 题有答案且评分开启 | J9 |
| U-UI-15 | 简历模板：内置结构化模板 + 用户填写，不联网，归属新 Workspace | J2 |
| U-UI-16 | 问答材料：Markdown 导入 + 内部结构化存储 | J4 |
| U-UI-17 | Session 创建即固化评分配置，仅新 Session 用新默认值 | J6 |
| U-UI-18 | 存在任何 Session/Report 即 CONFLICT，不限终态（FSM 无 `draft`） | J13 |

## 一、目标用户旅程

每条旅程固定十项：入口与操作 / 前置条件 / 前端校验 / Main IPC / 后端状态 / 持久化 / 成功反馈 / 失败反馈 / 取消行为 / 页面后续。

### J1 首次使用

- **入口与操作**：启动 → 首页；看到空状态「还没有面试空间」+「新建面试空间」
- **前置条件**：无
- **前端校验**：无
- **Main IPC**：`workspace:list`
- **后端状态**：无变化
- **持久化**：无
- **成功反馈**：空状态文案 + 主操作按钮
- **失败反馈**：引擎不可用 → `AsyncState` 错误 + 重试
- **取消行为**：无
- **页面后续**：点按钮进入 J2

### J2 创建面试空间

- **入口与操作**：首页「新建面试空间」→ Dialog；三种起点：空白 / 导入已有资料 / **从简历模板开始**（U-UI-12）；填名称 →（可选）绑定场景 → 创建
- **前置条件**：无
- **前端校验**：名称 2–24 字；模板起点需填目标岗位
- **模板起点细节（U-UI-15）**：
  - 使用**应用内置**结构化模板，不联网获取
  - 表单字段：个人经历、教育背景、项目经历、技能
  - 提交时拼装为 Markdown，作为 `resume` 资料归属新 Workspace
  - 字段可空；**至少一项去空白后非空**（个人经历/教育背景/项目经历/技能）才生成简历资料
  - 全空时仍创建 Workspace，但**不生成空白 Resume/Document**（P-UI-04）
  - 全空创建后，详情页资料区显示「暂无简历」并提供导入/模板补充入口
  - 不创建 Profile 业务对象；仅在兼容层写 mirror
- **Main IPC**：`workspace:save`（name, scenarioId）→ 成功后 `doc:ingest`（模板 Markdown, kind=`resume`）
- **后端状态**：插入 `workspaces` 行；同事务写同 id mirror profile
- **持久化**：`workspaces` + `profiles`（mirror）；模板资料写 `documents`（kind=`resume`）
- **成功反馈**：Dialog 关闭，列表出现新空间，提示「已创建」
- **失败反馈**：Dialog 内保留输入并显示真实错误（名称重复/场景不存在）；若 Workspace 已创建但模板导入失败，明确提示「空间已创建，简历未导入」，提供「重试导入 / 稍后到资料区补充」，不静默
- **取消行为**：关闭 Dialog，无副作用；已导入的模板资料不写库
- **页面后续**：进入该 Workspace 详情（J3/J4）

### J3 绑定 / 切换 / 编辑场景

三条路径必须区分（U-UI-06）：

**J3a 查看当前绑定**（Workspace 详情内联）
- 入口：详情「场景」区；显示名称、版本、关键配置摘要
- Main IPC：`workspace:list`（含 `scenarioId`）+ `scenario:get`
- 失败：显示「未绑定场景」+ 去选择

**J3b 选择 / 切换**（Workspace 详情内联，Dialog）
- 入口：详情「更换场景」
- 前端校验：必须显式选择或显式「不绑定」；不得靠省略字段隐式解绑（G-24）
- Main IPC：`workspace:save`（`id`, `name`, `scenarioId`，**三字段完整传**）
- 后端状态：`workspaces.scenario_id` 更新
- 持久化：`workspaces`；mirror profile 名称不变（属 G-24 的一部分，目标为同步）
- 成功反馈：显示新绑定 + 明示「只影响之后新建的会话，历史会话保留创建时的场景快照」
- 失败反馈：内联错误 + 重试
- 取消行为：不提交，保持原绑定
- 页面后续：留在详情；「开始面试」使用新场景

**J3c 编辑场景**（全局操作，不在 Workspace 内静默完成）
- 入口：详情「编辑场景（影响全局）」→ 跳全局 Scenario 编辑入口（Ticket 32）
- 前置条件：进入前必须展示影响范围，数据来自 `scenario.usage`（U-UI-13 裁定新增，Plan 阶段定契约）
  - 输入 `scenarioId`，输出引用该场景的 Workspace 列表及必要信息
  - **只读**：不得通过该接口修改 Workspace 或 Scenario
  - **必须包含已归档 Workspace**（P-UI-03）：归档不改变引用关系，遗漏会让影响范围失真
  - 每条结果带 `status`，列表按「使用中 / 已归档」分区或标注；计数文案含归档项
  - 编辑成功后仅可**刷新**使用情况，**不得自动修改**其他 Workspace 的绑定关系
  - 已绑定但未开面的 Session 不受影响：创建时已固化 `scenario_snapshot`（与 U-UI-17 同款语义）
- 前端校验：必须勾选「我知道此修改影响 N 个空间」
- Main IPC：`scenario:save`（带 `id`）
- 成功反馈：版本 +1，返回原 Workspace 并刷新展示
- 失败反馈：内联错误
- 取消行为：返回详情，不改动
- 页面后续：历史会话**不受影响**（读快照）
- **本轮不实现**：能力缺口登记 Ticket 32；在此之前详情内只提供「更换」，不提供编辑

### J4 导入资料

- **入口与操作**：Workspace 详情 →「资料」区 → 选类型（JD / 简历 / 问答材料）→ 选文件或文件夹 → 导入
- **前置条件**：Workspace 已存在且被选中
- **前端校验**：类型必选；文件非空
- **Main IPC**：`doc:ingest`（多选文件，逐文件串行）/ `doc:ingestFolder`
- **后端状态**：`documents` 插入/替换（按 `source_path`），切片入库，FTS 索引更新
- **持久化**：`documents` + `chunks` + `chunks_fts`；失败行 `status=failed` 落库
- **成功反馈**：列表出现条目，显示类型/文件名/解析状态；`doc:progress` 驱动进度
- **失败反馈**：**每份失败文件单列原因**（依赖 G-21 修复）；当前多选只暴露首个错误
- **取消行为**：已完成的文件保留，未开始的跳过；不做回滚（导入是逐文件的）
- **页面后续**：全部 ready 后可 J6
- **问答材料（`qa`）**：本轮**置灰**并说明「问答材料导入尚未实现，正在设计」（U-UI-11 / DG-UI-10）。不得展示为可用
  - 目标格式（U-UI-16）：**用户友好的 Markdown 导入** + **内部结构化存储**
  - 具体 Markdown 结构（Q/A 标记方式）与解析规则由 Ticket 24 的 Design 阶段定义 → **已交付**：`qa-material-design.md`（DRAFT 待批）。推荐「标题即问题」，不支持 `Q:/A:` 行内方言
  - 实测修正：该链路**入库与检索已可用**（qa chunks 落库、FTS 命中、`kind` 进 Prompt），断路在消费侧（`matchQa: undefined`、`chunksByTurn` 丢 `kind`、`source=qa` 证据必丢、`qaCoverage` 无调用方）。因此置灰理由应写作「尚未接入出题与评分」，不是「尚未实现」

### J5 管理资料

- **入口与操作**：资料区 → 列表项操作：预览切片 / 删除 / 重导（同一 `source_path` 覆盖）
- **前置条件**：资料存在
- **前端校验**：删除需二次确认，展示将删除的切片数
- **Main IPC**：`doc:preview`、`doc:delete`、`doc:ingest`（重导）
- **后端状态**：`documents.status` 变化；删除清 `chunks` 与 FTS
- **持久化**：对应表
- **成功反馈**：列表刷新；预览展开切片
- **失败反馈**：内联错误 + 重试
- **取消行为**：取消删除或无操作
- **页面后续**：停留资料区
- **模板生成的简历**：当前不支持在线编辑；只能删除后重新生成（R2-5）

### J6 配置本轮面试并创建会话

- **入口与操作**：Workspace 详情「开始面试」→ Dialog：确认场景、确认资料就绪、本轮覆盖项（preset / 追问档位 / **评分开关默认取全局设置**）
- **前置条件**：已绑定场景；JD ≥1、简历 ≥1 且全部 `ready`；无其他 active Session
- **前端校验**：
  - 场景未绑定 → 禁用「开始」并给出去绑定的入口
  - 资料不齐 → 列出缺什么
  - 已有 active Session → 提示「先结束当前面试」，提供跳转
  - 评分开关**只在本轮覆盖**，不写回全局
- **评分固化（U-UI-17）**：
  - Session 创建时即把实际评分配置写入 `effective_config`（含 `scoringEnabled` 及相关有效配置）
  - 即便会话仍处于 `created`、尚未开始面试，也不受之后全局默认值变化影响
  - 只有新创建的 Session 才读取新的全局默认值
  - 不评分的会话不能在后续报告中凭空产生评分
- **Main IPC**：`session:start`（`workspaceId`, `scenarioId`, `preset`, `followupLevel`, `scoringEnabled`）
  - **依赖 Ticket 27 扩参**；在此之前只能传 `profileId`
- **后端状态**：`created → preparing`；写入 `scenario_snapshot` 与 `effective_config`（ADR-0017 #3、ADR-0024、U-UI-17）。注：当前 FSM 无 `draft` 态，`created` 窗口极短（`startSession` 立即 `START`），故「创建即固化」是可落地表述
- **持久化**：`sessions` 行（含快照）；后续每次关键节点 `session.save`
- **成功反馈**：进入面试页，显示「准备中」
- **失败反馈**：停留在 Dialog，**显示真实错误码与文案**（`NO_API_KEY` / 资料不足 / 已有活跃会话 / 场景不存在）
- **取消行为**：不创建 Session，无持久化副作用
- **页面后续**：J7

### J7 进行面试

- **入口与操作**：面试页；听题 → 按住说话 → 松手提交 → 下一题
- **前置条件**：Session `preparing` 且 FSM 推进
- **前端校验**：PTT 仅在 `listening` 可用；播报中锁定；ASR 未就绪时禁用并说明
- **Main IPC**：`session:pttDown`、`session:answer`、事件流 `session:event`
- **后端状态**：`preparing → asking → listening → transcribing → evaluating → asking …`
- **持久化**：出题、答案提交、评分各触发 `session.save`（单队列串行）
- **成功反馈**：逐题推进；展示题号/总数、阶段、本轮是否评分
- **失败反馈**：ASR 空 → 回 `listening` + 提示重说；TTS 失败 → 静默降级 + 提示；出题失败 → 显示真实原因
- **取消行为**：用户点「结束面试」→ J8 主动结束路径
- **页面后续**：答完 → J8a；主动结束 → J8b

### J8 结束面试（三路径必须区分，U-UI-08）

**J8a 正常答完（`finished`）**
- 触发：答完最后一题，FSM 自动 `FINISH`
- Main IPC：无（Main 自发），事件 `session:finished`
- 后端状态：`finished`，`terminationReason='completed'`
- 持久化：最终 `session.save`；此后启动报告流水线（Ticket 29）
- 成功反馈：**进入完成结果流程**——跳报告页；报告生成中时显示 `generating` 并允许稍后查看
- 失败反馈：报告生成失败 → 进入会话详情，显示失败原因与「重新生成」
- 取消行为：用户可离开报告页回 Workspace 详情
- 页面后续：J9
- **禁止**：Renderer 把状态设为 `idle` 就结束（当前 `sessionView.ts:212-216` 即如此，G-16）

**J8b 用户主动提前结束（`closed`）**
- 触发：点「结束面试」→ 二次确认弹窗，文案明确「本轮标记为已关闭，不是正常完成」
- Main IPC：`session:close`
- 后端状态：`closed`，`terminationReason='user'`
- 持久化：最终 `session.save`
- 成功反馈：回 Workspace 详情，历史列表出现「已关闭」
- 失败反馈：提示并保留会话
- 取消行为：关闭弹窗，继续面试
- 页面后续：J10

**J8c 意外中断（`interrupted`）**
- 触发：进程崩溃 / 强制退出；下次启动归一（Ticket 30，当前未实现 G-23）
- 成功反馈：历史列表显示「意外中断」，可查看或重新开始
- 页面后续：J11

**J8d 离开面试页**
- 触发：导航切换 / 关闭窗口
- 必须：拦截 + 二次确认；确认后按「主动结束」处理（`session:close`）
- 当前：无拦截（G-17）

### J9 查看报告（完整 / 部分）

- **入口与操作**：
  - 完整报告：Workspace 详情 → 历史会话 → 会话详情 →「查看报告」；或 J8a 后直达
  - 部分报告：Workspace 详情 → 历史会话 → 会话详情（U-UI-07）
- **前置条件**：`report_status = ready`；部分报告需**评分开启且 ≥1 题有答案**（U-UI-14）
- **前端校验**：`not_applicable` 时隐藏「生成」并说明「本轮未开启评分」
- **Main IPC**：`report:get`；生成/重试 `report:retry`（**Ticket 29 新增**）
- **后端状态**：`pending → generating → ready / failed`
- **持久化**：`reports` 行 + `sessions.report_status`
- **成功反馈**：
  - 完整报告：总分、维度、逐题证据可回溯原句、覆盖统计
  - 部分报告：顶部明确「阶段性报告」，显示「分析 N 题 / 共 M 题」，**不参与排名比较**
- **失败反馈**：`failed` → 显示 `report_error` + 「重新生成」；生成中 → 进度态
- **取消行为**：离开页面不影响后台生成；返回时按 `report_status` 重新拉取
- **页面后续**：回会话详情或 Workspace 详情

**会话详情内的部分报告交互（U-UI-07 裁定）**：
1. 打开已结束/已中断且无报告的 Session
2. 展示已完成问答数量与会话状态
3. 满足条件时显示「生成阶段性报告」（条件：评分开启 且 ≥1 题有答案，U-UI-14）
4. 用户主动触发
5. 报告标记 `partial`，明确展示分析问答数量
6. 不满足评分条件时不展示评分结果
7. 阶段性报告不参与完整报告的排名与比较

> 部分报告一旦生成，**不能再补生成完整报告**（会话已终态且未走完整流程）；失败可重试 `report:retry`（R2-6、R2-7）

### J10 查看历史

- **入口与操作**：Workspace 详情「历史面试」；或全局「记录」页（跨空间）
- **前置条件**：无
- **前端校验**：无
- **Main IPC**：`session:list`（`workspaceId` 可选）
- **后端状态**：只读
- **持久化**：无
- **成功反馈**：按更新时间倒序；四终态分别展示（已完成 / 已关闭 / 意外中断 / 失败）；历史 `aborted` 原样标注
- **失败反馈**：三态 + 重试
- **取消行为**：无
- **页面后续**：点进 J9 或 J11

### J11 中断 / 终态会话的处理

- **入口与操作**：历史项 →「查看」或「重新开始」
- **前置条件**：Session 处于终态
- **前端校验**：查看为只读，无作答入口
- **Main IPC**：`session:get`（查看）；`session:start`（重新开始，新 id）
- **后端状态**：重新开始创建新 Session，旧 Session 不动
- **持久化**：新 `sessions` 行
- **成功反馈**：查看显示完整逐轮；重新开始进入 J7
- **失败反馈**：真实错误码
- **取消行为**：返回列表
- **页面后续**：J7 或停留

### J12 重新开启一轮

同 J11 的「重新开始」，也可从 Workspace 详情直接「开始面试」（J6）。历史保留，不清空。

### J13 删除数据

**J13a 删除资料**：二次确认 → `doc:delete` → 列表刷新。无级联。

**J13b 删除 Workspace**（U-UI-09 裁定）
1. 用户点删除
2. Main IPC `workspace:delete`（不带 force）
3. 后端**独立**检查关联：资料、问答、**Session、Report**——（U-UI-18）只要存在**任何** Session 即算关联，不区分状态（含 `created`/`preparing`/`asking`/`finished`/`closed`/`interrupted`/`failed`）；存在 Report 同样算关联
4. 无关联 → 删除成功
5. 有关联 → 返回 `CONFLICT`，附关联计数
6. 前端展示级联影响：N 份资料、N 个会话、N 份报告、N 条评分
7. 用户二次确认 → `workspace:delete`（`force=true`）
8. 后端再次独立校验并级联

- 取消行为：任何一步取消都不删除
- 失败反馈：内联错误
- 页面后续：列表刷新

## 二、目标页面信息架构

### 导航：四项，逐项定义（U-UI-05）

| 入口 | 业务实体归属 | 业务职责 | 数据归属 | 可执行操作 | 不可做 |
|---|---|---|---|---|---|
| **空间** | Workspace | 业务工作主体；所有资料的容器、所有会话的归属 | Workspace、Document、Session（本空间） | 新建/改名/删除空间；进入详情；导入/管理资料；绑定/切换场景；开始面试；查看本空间历史 | 不直接编辑全局 Scenario；不展示其他空间的资料 |
| **面试** | Session | 当前唯一 active Session 的实时操作台 | Main 内存中的 FSM 快照（只读展示） | 听题、作答、结束面试 | 不创建 Session（由空间详情创建）；不改 FSM |
| **记录** | Session | 跨空间的历史会话检索与只读回看 | 已持久化的 Session / Turn / Score / Report | 列表、筛选、只读回看、重新开始、查看报告 | 不修改历史；不续面 |
| **设置** | 全局 | 应用级配置 | `interview-settings.json`、LLM 配置、localStorage | 模型/Key、评分与追问**默认值**、代理、快捷键、主题 | 不改已创建 Session 的评分规则（U-UI-10） |

**领域关系不被导航反向改变**：Scenario 不进入导航（它不是工作对象，是共享配置）；报告不进入导航（它是 Session 的子结果，从会话详情进入）。

### 页面树

```
应用
├── 空间（列表）
│   ├── 新建空间 Dialog：空白 / 导入已有资料 / 从简历模板开始
│   └── 空间详情
│       ├── 概览：场景绑定、资料就绪、最近会话
│       ├── 资料区：导入 / 列表 / 预览 / 删除
│       ├── 场景区：查看绑定 / 切换（内联）/ 编辑（跳全局入口，Ticket 32）
│       ├── 开始面试 Dialog → 创建 Session
│       └── 历史面试：本空间会话列表
│           └── 会话详情（只读）
│               ├── 逐轮问答回看
│               ├── 查看报告 → 报告页
│               └── 生成阶段性报告（条件满足时）
├── 面试（当前 Session）
├── 记录（跨空间历史）
│   └── 会话详情（同上）
└── 设置
```

### 页面职责

| 页面 | 归属实体 | 职责 | 只读 | 实现方式 |
|---|---|---|---|---|
| 空间列表 | Workspace | 列出、新建、进入、删除 | 否 | 页面 |
| 空间详情 | Workspace | 概览 + 资料区 + 场景区 + 历史区 + 开始面试 | 否 | 页面（分区） |
| 资料区 | Document | 导入、列表、预览、删除 | 否 | 空间详情内嵌 |
| 场景区 | Scenario（引用） | 查看绑定、切换；编辑跳全局 | 否 | 内嵌 + Dialog |
| 面试页 | Session | 实时问答 | 否 | 独立页面 |
| 记录列表 | Session | 跨空间历史 | 否 | 页面 |
| 会话详情 | Session | 逐轮回看 + 报告入口 | **是** | 页面 |
| 报告页 | Report | 分数/维度/证据/覆盖 | **是** | 页面 |
| 设置 | 全局 | 应用配置 | 否 | 页面 |

### 相对现状的调整

| 变化 | 业务理由 | 承接入口（U-UI-04） |
|---|---|---|
| **删除** `SessionsPage` | 它是欢迎页，不是业务页面；把 Profile 当 Session（G-08） | 「资料库」→ 空间详情资料区；「从简历模板开始」→ 新建空间 Dialog（U-UI-12） |
| **删除** `SetupWizard` | 3 步被空间详情取代；走 Profile 体系与 Workspace/Scenario 不对齐（G-10） | 资料准备 → 空间详情资料区；面试配置 → 开始面试 Dialog；命名 → 新建空间 Dialog |
| 空间详情**合并**资料/场景/历史 | 三者归属同一 Workspace | — |
| 导航 6 → 4 | 语义重叠（G-09） | 空间/面试/记录/设置 |
| 资料页**降级**为区块 | 资料归属空间（U-UI-02/Q4） | — |

## 三、页面与后端能力映射

| 页面 | 操作 | Main IPC | 后端方法 | 状态来源 | 成功反馈 | 失败处理 | 现状 |
|---|---|---|---|---|---|---|---|
| 空间列表 | 列表 | `workspace:list` | `workspace.list` | 引擎 | — | AsyncState + 重试 | 可用 |
| 空间列表 | 新建 | `workspace:save` | `workspace.save` | 返回值 | 提示 + 刷新 | 弹窗内错误 | 可用 |
| 空间列表 | 删除 | `workspace:delete` | `workspace.delete` | 返回值 | 刷新 | `CONFLICT` → 级联确认 | **缺 sessions/reports 检查**（G-18） |
| 空间详情 | 概览 | `workspace:list` + `doc:list` | 同上 | 组合 | — | 分区三态 | 页面未实现 |
| 资料区 | 导入 | `doc:ingest` / `doc:ingestFolder` | `doc.ingest*` | 返回值 + `doc:progress` | 刷新 | 逐文件原因 | **用 profileId**（G-07）；多选只报首个错误（G-21） |
| 资料区 | 预览 | `doc:preview` | `doc.preview` | 返回值 | 展开切片 | 内联错误 | 通道有，页面无调用方 |
| 资料区 | 删除 | `doc:delete` | `doc.delete` | 返回值 | 刷新 | 内联错误 | 可用 |
| 场景区 | 查看/切换 | `workspace:save`（完整三字段） | `workspace.save` | 返回值 | 显示新绑定 + 影响提示 | 内联错误 | **无页面**；改名陷阱 G-24 |
| 场景区 | 编辑（全局） | `scenario:save` | `scenario.save` | 返回值 | 版本 +1 | 内联错误 | **无页面**；缺 `scenario.usage`（DG-UI-14） |
| 开始面试 | 创建 | `session:start` | Main 内部 | 返回值 | 跳面试页 | **真实错误码** | **缺 3 参数**（G-01）；无后端校验（G-19） |
| 面试页 | 作答 | `session:pttDown`、`session:answer` | Main | `session:event` | 逐题推进 | notice + 回退 | 可用 |
| 面试页 | 主动结束 | `session:close` | Main | 返回值 | 回详情 | 提示 | 可用，但无「完成」路径 |
| 面试页 | 正常完成 | — | Main 自发 | `session:finished` | 跳报告 | — | **不跳转**（G-16） |
| 面试页 | 离开 | — | — | — | — | — | **无拦截**（G-17） |
| 记录列表 | 列表 | `session:list` | `session.list` | 引擎 | — | 三态 + 重试 | 可用 |
| 会话详情 | 回看 | `session:get` | `session.get` | 引擎 | 逐轮展示 | 三态 + 重试 | 可用；不含 `report_status` |
| 会话详情 | 重新开始 | `session:start` | Main | 返回值 | 进面试 | 真实错误码 | **无入口** |
| 会话详情 | 阶段报告 | `report:retry`（新） | `report.*` | 返回值 | 报告页 | 内联错误 | **无通道**（DG-UI-06） |
| 报告页 | 查看 | `report:get` | `report.get` | 引擎 | 分数/证据 | 重试 | 可用；报告永不 ready（G-04） |
| 报告页 | 重新生成 | `report:retry`（新） | `report.*` | 返回值 | `generating` → `ready` | 显示 `report_error` | **无通道** |

**有通道无入口**：`doc:preview`、`session:snapshot`（Main 已注册，preload 未暴露）。

**有入口无能力**：阶段报告生成、全局场景编辑、问答材料导入。

## 四、页面状态矩阵

| 页面 | Initial | Loading | Empty | Error | Submitting | Success | Disabled | ReadOnly |
|---|---|---|---|---|---|---|---|---|
| 空间列表 | ✅ | ✅ | ✅ 无空间 | ✅ 可重试 | ✅ 新建中 | ✅ 提示 | ✅ 名称为空 | — |
| 空间详情 | ✅ | ✅ 分区 | ✅ 无资料/无场景/无历史 | ✅ 分区 | ✅ 导入中 | ✅ | ✅ 未绑场景禁用开始 | — |
| 资料区 | ✅ | ✅ | ✅ 无资料 | ✅ | ✅ 导入中 | ✅ | ✅ `qa` 置灰 | — |
| 场景区 | ✅ | ✅ | ✅ 未绑定 | ✅ | ✅ 切换中 | ✅ | ✅ 无可用场景 | — |
| 开始面试 Dialog | ✅ | — | — | ✅ 真实错误码 | ✅ 创建中 | ✅ 跳转 | ✅ 前置不满足 | — |
| 面试页 | ✅ 准备中 | ✅ 生成中 | — | ✅ notice | — | — | ✅ 播报中锁 PTT | — |
| 记录列表 | ✅ | ✅ | ✅ 无记录 | ✅ 可重试 | — | — | — | — |
| 会话详情 | ✅ | ✅ | ✅ 无问答 | ✅ 可重试 | ✅ 生成报告中 | ✅ | — | **✅** |
| 报告页（完整） | ✅ | ✅ `generating` | ✅ `not_applicable` | ✅ `failed` | ✅ 重试中 | ✅ | ✅ 评分关闭 | **✅** |
| 报告页（部分） | ✅ | ✅ | ✅ 不足 1 题 | ✅ | ✅ | ✅ 标注 `partial` | ✅ | **✅** |

### 异步任务与异常

| 场景 | 处理 | 依据 |
|---|---|---|
| 重复点击 | `submitting` 禁用 | — |
| 请求超时 | 30s `DEFAULT_TIMEOUT_MS`；长任务 300s | `client.ts:41-43` |
| 后端拒绝 | 显示 `code` + `message` | 本轮已修真实原因透传 |
| Sidecar 崩溃 | 最多重启 3 次 | `client.ts:41` |
| 页面离开面试 | **必须**二次确认 → `session:close` | ADR-0017 #7；现状 G-17 |
| 迟到响应 | `generation`/epoch 丢弃 | `runner.ts:351` |
| 持久化失败 | 4 次尝试（50/150/400ms）；仍失败只 `console.warn` | G-22，目标补 `persist:failed` |
| 应用重启 | 非终态归一 `interrupted` | ADR-0021 决策 2；现状 G-23 |
| 报告生成中离开 | 后台继续；返回按 `report_status` 拉取 | — |
| 导入中离开 | 已完成文件保留；返回列表重新拉取 | — |

### 面试页状态维度

| 维度 | 状态 | 权威 |
|---|---|---|
| 面试 FSM | `preparing/asking/listening/transcribing/evaluating/finished/closed/interrupted/failed` | **Main** |
| 题面生成 | `streamStart → delta* → start(全文) → done(status)` | Main（ADR-0030） |
| TTS 合成 | `tts:started/tts:finished` | Main + Sidecar（ADR-0028） |
| 播放 | `ttsPlaybackDone` | Renderer 上报 |
| ASR | `asrPhase/asrTranscript` | Main 转发 |

Renderer 只展示，不改 FSM；**不得用本地 idle 表达业务终态**（U-UI-08）。

## 五、IPC / 业务契约差异

| 契约 | 现状 | 目标 | 类型 | 依赖 |
|---|---|---|---|---|
| `session:start` | `profileId, preset, followupLevel, withVoice` | + `workspaceId`、`scenarioId`、`scoringEnabled` | 扩参 | Ticket 27 |
| `doc:ingest` / `doc:list` / `retrieval:search` | `profileId` | `workspaceId`（兼容层内部映射） | 改参 | Ticket 26，U-UI-02 |
| `doc:ingest` 返回 | 只返回 `jobIds` 或首个错误 | 逐文件 `{ok, documentId?, reason?}[]` | 改返回 | G-21 |
| `report:retry` | 无 | 新增 | 新增 | Ticket 29 |
| `session:get` | 不含 `report_status` | 返回 `reportStatus` / `reportError` / `reportPartial` | 扩返回 | DG-UI-15 |
| `session:end` | `report-${id}` 占位，renderer 无调用方 | 真实 `reportId` + `reportStatus`；由 `finished` 流程消费 | 修正 | Ticket 27/29 |
| `session:finished` 事件 | `reportId: report-${id}` | 真实 id；renderer 收到后进入完成流程 | 修正 + 接线 | G-16 |
| `workspace:save` | `scenarioId` 省略即解绑；改名不更新 mirror profile 名称 | 显式区分「不改」与「解绑」；改名同步 mirror | 修正 | G-24 |
| `scenario:usage` | 无 | 新增只读方法：输入 `scenarioId`，输出引用该场景的 Workspace 列表；不改任何绑定 | 新增（U-UI-13 已裁定，契约 Plan 定） | Ticket 32 |
| `session:snapshot` | Main 已注册，preload 未暴露 | 暴露用于漏事件重同步 | 复用 | — |
| `doc:preview` | 通道有，页面无调用方 | 资料区预览 | 复用 | — |

## 六、当前页面 → 目标页面迁移

| 当前 | 目标 | 动作 | 能力承接 |
|---|---|---|---|
| `WorkspacesPage.vue` | 空间列表 | 调整：进入 → 空间详情（当前跳记录页） | — |
| — | 空间详情（新） | 新增：概览 + 资料 + 场景 + 历史 + 开始面试 | 承接 `RagPage` 与 `SetupWizard` 的能力 |
| `SessionsPage.vue` | — | **删除** | 「资料库」→ 空间详情资料区；「从简历模板开始」→ 新建空间 Dialog |
| `SetupWizard.vue` | — | **删除** | 资料准备 → 资料区；面试配置 → 开始面试 Dialog；命名 → 新建空间 Dialog |
| `RagPage.vue` | 空间详情 · 资料区 | 拆分降级 | 导入/列表/预览/删除全部保留 |
| `SessionRecordsPage.vue` | 记录列表 + 会话详情 | 保留，补四终态、重新开始、报告入口、阶段报告 | — |
| `InterviewPage.vue` | 面试页 | 保留，补场景/题号/评分状态；完成跳转；离开拦截 | — |
| `ReportPage.vue` | 报告页 | 保留，补重试、`partial` 展示 | — |
| `SettingsPage.vue` | 设置 | 保留，评分/追问标注为「新建会话默认值」 | — |

## 七、Ticket 影响

| Ticket | 状态 | 影响 | 说明 | 承接票 |
|---|---|---|---|---|
| 02 Workspace/Scenario 建表与引擎 | done | **需补** | `dependent_counts` 加 sessions/reports（G-18）；`workspace:save` 部分更新语义（G-24） | 23 |
| 03 工作区通道与页面 | done | **需补做** | 只有「进入记录页」，无空间详情、资料区、场景区、开始面试；「从简历模板开始」承接缺失 | 25、26 |
| 04 会话快照落库 | done | **需补** | payload 缺 `workspaceId`/`scenarioId`/`scenarioSnapshot`/`effectiveConfig`/`scoringEnabled`；启动归一未实现 | 27、30 |
| 05 会话列表与只读回看 | done | 微调 | 补重新开始、报告入口、阶段报告、四终态展示 | 30、31 |
| 06 面试生命周期收口 | done | **需补** | 「离开不再自动结束」成立，但未做二次确认、未 `close`、`finished` 不跳转（G-16/G-17） | 30 |
| 07 题面流式 | done | 无 | 契约不变 | — |
| 09 意图状态机与覆盖统计 | done | **需补** | 勾了「意图落库」，但主进程从不调 `intent.save`（G-03），覆盖恒为空 | 33 |
| 11 报告存储与流水线 | done | **需补** | 流水线接入；`partial` 生成 | 29、31 |
| 12 报告页 | done | 微调 | 重试、`partial` 展示 | 29、31 |
| 17 评分追问开关 | done | **需扩** | 作为新建默认值落快照（U-UI-10） | 27 |
| 18 资料导入向导 | done | **改锚点** | 向导删除后入口迁至资料区；`qa` 置灰 | 25、26 |
| 20 集成验证 | done | **重跑** | 流程变化后全量验收 | 34 |
| 21 端到端闭环 | done | 微调 | 新页面接 `AsyncState` | 34 |
| 22 设计令牌 | done | 无 | — | — |

## 八、新增 Ticket 必要性与依赖

| 编号 | 内容 | 必要性 | 依赖 | 类型 |
|---|---|---|---|---|
| 23 | Workspace 后端修正：部分更新语义、mirror 同步、删除依赖检查 | G-24、U-UI-18、ADR-0017 决策 1 | 无 | 实现 |
| 24 | 问答材料 Design 收口 | U-UI-11 / U-UI-16 | 无 | Design |
| 25 | 空间详情页 + 删除欢迎页与向导 + 导航收敛四项 | U-UI-04/05/06、G-09/10/11 | 23 | 前端 |
| 26 | 资料区：按空间导入、预览、删除、逐文件结果 | G-07、G-21、U-UI-02 | 25 | 前端 + 契约 |
| 27 | `session:start` 扩参 + 快照固化 + 单活跃校验 | G-01、G-19、ADR-0017 #3/#4 | 25 | 契约 + 实现 |
| 28 | 场景配置真正生效 | G-20、ADR-0024 | 27 | 实现 |
| 29 | 报告流水线接入 + `report:retry` | G-04/05/06/12、O-05 | 27 | 契约 + 实现 |
| 30 | 会话终态与失败可见性 | G-16/17/22/23、ADR-0017 #7/#8、ADR-0021 | 27 | 实现 + 前端 |
| 31 | 部分报告：会话详情手动生成 | U-UI-07 / U-UI-14 | 29 | 实现 + 前端 |
| 32 | 全局场景编辑 + 影响范围预览（含 `scenario.usage`） | U-UI-06 / U-UI-13、P-UI-02/03 | 25、27 | 前端 + 实现 |
| 33 | 规划与覆盖落库：意图持久化与真实覆盖统计 | G-03、ADR-0029、ADR-0031（承接 Ticket 09 未兑现项） | 27、29 | 实现 |
| 34 | 问答材料解析：标题即问题 | ADR-0033 决策 1/2、U-UI-16 | 无 | 实现（后端） |
| 35 | 题库证据接线：`source=qa` 可用、`qaHit` 可算 | ADR-0033、issue 0020/0021 | 无 | 实现 + 契约 |
| 36 | `qa_hit` 快照：落库与覆盖统计 | ADR-0033 决策 4、ADR-0031 | 35 | 迁移 + 实现 |
| 37 | 整体集成验证与主链路重跑 | Ticket 20 重跑 | 26、28、29、30、31、32、33、34、35、36 | 验证 |

依赖图：

```
23 ──> 25 ──┬──> 26 ──────────────────────┐
           ├──> 27 ──┬──> 28 ─────────────┤
           │        ├──> 29 ──┬──> 31 ──┤
           │        │         └──> 34 ──┤
           │        └──> 30 ────────────┤
           └──> 32（另需 27）────────────┴──> 37

34（无阻塞）      35（无阻塞） ──> 36（覆盖数字另需 33）

24（Design，独立，不阻塞任何票）
```

## 九、Grilling 压力测试结果

| # | 挑战 | 结论 | 证据 | 处置 |
|---|---|---|---|---|
| 1 | 业务实体混淆 | **存在** | `stores/sessions.ts:25` 把 Profile 当 Session；读路径仍收 `profileId` | U-UI-02 关闭；Ticket 27 收敛 |
| 2 | 用户无法完成的流程 | **存在** | 无空间详情，无法从空间开始面试；场景不能编辑 | Ticket 25 / 32 |
| 3 | 没有退出路径的流程 | **存在** | 离开面试无拦截（G-17）；`finished` 只设 idle（G-16） | Ticket 30 |
| 4 | 业务状态无法表达 | **存在** | `finished`/`closed` 在 UI 上无区别；`interrupted` 不可达 | U-UI-08 + Ticket 30 |
| 5 | 操作完成但无法确认 | **存在** | 报告永不 ready；`hasReport` 恒 false | Ticket 29 |
| 6 | 后端无能力支撑的 UI | **存在** | 阶段报告、全局场景编辑、问答材料 | 全部登记 Gap，不前移模拟 |
| 7 | 历史数据被新配置污染 | **风险** | 快照从不写；场景若可编辑则历史失去依据 | Ticket 27 先行，再开放编辑 |
| 8 | 错误的会话恢复语义 | **存在** | 返回面试页重建 Session，违反单活跃 | Ticket 27/30 |
| 9 | 报告与评分开关语义不一致 | **存在** | 全局开关无快照；`effective_config` 从不写 | U-UI-10 + Ticket 27 |
| 10 | 异步任务状态丢失 | **部分** | 导入失败会落库，但无重放；报告 `generating` 无超时兜底 | Ticket 29 |
| 11 | 页面间重复/不一致 | **存在** | 6 入口语义重叠 | U-UI-05 收敛为 4，逐项定义职责 |
| 12 | 高风险操作缺确认 | **存在** | 删除空间只查资料（G-18） | U-UI-09 + Ticket 23（后端）/ 25（确认交互） |

**额外发现**：

| # | 发现 | 影响 | 处置 |
|---|---|---|---|
| 13 | `session:end` 有实现无调用方 | `finished` 路径不可达 | G-16，Ticket 29（接入）/ 30（前端流程） |
| 14 | 问答库链路为空 | 产品能力缺失 | U-UI-11，DG-UI-10，Ticket 24（先 Design） |
| 15 | `session:get` 不返回 `report_status` | 会话详情无法判断有无报告 | DG-UI-15 |
| 16 | 场景切换无影响提示 | 用户误以为历史跟着变 | J3b 明示 |
| 17 | `workspace:save` 省略 `scenarioId` 即解绑 | 改名静默清空绑定 | G-24，Ticket 02 补 |
| 18 | 无 `scenario.usage` | 无法回答「谁在用这个场景」，U-UI-06 的影响提示无法实现 | U-UI-13 已裁定新增；DG-UI-14，Ticket 32 |
| 19 | Blueprint/Intent 从不落库（G-03） | 报告覆盖恒为空，Ticket 09 的「意图持久化」勾选项未兑现 | Ticket 33 承接，不重开 Ticket 09 |
| 20 | 会话详情无「重新开始」，且无法区分只读与重开（G-15） | 终态会话只能看不能重开 | Ticket 30 承接（依赖 27 的建会话契约） |

### Grilling 第二轮：对 U-UI-13～U-UI-18 的追问

裁定已定，这里只检验「落到页面是否还有洞」。

| # | 追问 | 结论 | 处置 |
|---|---|---|---|
| R2-1 | `scenario.usage` 返回的 Workspace 是否包含已归档的？ | 未定义。`workspaces.status` 有 `active`/`archived` 两值 | 建议返回全部并标注状态，纳 P-UI-03 |
| R2-2 | 编辑场景时若影响范围为 0 个 Workspace，是否还要提示？ | 应提示「当前无 Workspace 引用」，否则用户会以为提示失败 | J3c 已覆盖（展示列表，空则显示空态） |
| R2-3 | 场景编辑成功后，已绑定但未开始面试的 Session 是否受影响？ | 不影响：`created`/`preparing` 已固化快照（U-UI-17 同款语义） | J3c 增加说明 |
| R2-4 | 模板表单未填任何字段时能否创建？ | 允许创建空白 Workspace，但模板资料不生成（避免写入空简历） | J2 补充校验 |
| R2-5 | 模板生成的简历后续可否编辑？ | 不可在线编辑（当前无能力）。只能删除后重新生成 | J5 增加说明 |
| R2-6 | 部分报告生成后，能否再生成完整报告？ | 不能：会话已终态且未走完整报告流程 | J9 增加说明 |
| R2-7 | 部分报告生成失败后能否重试？ | 可以，走同一个 `report:retry` | J9 已覆盖 |
| R2-8 | 删除 Workspace 时，CONFLICT 的计数是否包含报告数？ | 应包含；报告通过 session 级联，但提示需独立列出 | J13 已列「N 份报告」 |
| R2-9 | 已归档 Workspace 是否计入删除依赖？ | 计入：归档不是删除，Session 仍存在 | 与 U-UI-18 一致 |
| R2-10 | 前端是否需要阻止「场景被删除后 Workspace 仍显示旧绑定」？ | `ON DELETE SET NULL` 会置空，页面需重新拉取 | J3a 增加「未绑定场景」处理（已覆盖） |

本轮追问引出的 P-UI-03 / P-UI-04 汇入 §十。

## 十、待裁定

**无。** U-UI-01～U-UI-18 均已由用户裁定并落入本文件与配套文件。

P-UI-01～P-UI-04 已全部裁定，详见 [`frontend-plan-decisions.md`](./frontend-plan-decisions.md)：

| 编号 | 裁定 | 对本文档的影响 |
|---|---|---|
| P-UI-01 | 维持「无 `draft` 状态」事实口径，按「创建即固化」落地 | J6 保持现表述 |
| P-UI-02 | **延后至 Plan 评估**，不提前新增 Schema；须评估查询方式、数据规模、索引收益/成本、是否需变更 | 不影响页面设计 |
| P-UI-03 | **批准包含 archived**，结果必须带 `status` | J3c 影响列表须含归档项并可见其状态 |
| P-UI-04 | **批准全空可创建，但不生成空白简历** | J2 保持现表述，并补「有效内容」判据 |

## 十一、交付自检

| 建议文档（任务 §十一） | 实际位置 |
|---|---|
| `frontend-business-reconstruction.md` | 配套文件 |
| `frontend-user-journeys.md` | 本文件 §一 |
| `frontend-information-architecture.md` | 本文件 §二 |
| `frontend-backend-capability-matrix.md` | 本文件 §三 + 配套文件 §四 |
| `frontend-current-target-gap.md` | 配套文件 §六–§八；本文件 §六 |
| `frontend-ticket-impact.md` | 本文件 §七–§八 |

| # | 任务 §十二 汇报项 | 落点 |
|---|---|---|
| 1–3 | 业务模型 / 实体关系 / 生命周期 | 配套文件 §二–§三 |
| 4 | 后端能力清单 | 配套文件 §四 |
| 5 | 前端页面清单 | 配套文件 §五 |
| 6 | 不匹配问题 | 配套文件 §六（G-01～G-24） |
| 7–9 | 目标旅程 / IA / 能力映射 | 本文件 §一–§三 |
| 10 | 状态与异常闭环 | 本文件 §四 |
| 11 | 契约差异 | 本文件 §五 |
| 12 | Grilling | 本文件 §九 |
| 13 | Ticket 影响 | 本文件 §七–§八 |
| 14 | 待裁定 | 本文件 §十（已清空） |

**本轮未修改任何业务代码**：`git status` 仅两份文档。
