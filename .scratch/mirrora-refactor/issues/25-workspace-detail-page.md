# 25: Workspace 详情页：概览、场景切换与开始面试

**What to build:** 从空间列表点「进入」到达的是这个空间自己的详情页，能看到绑定的场景与资料准备情况，并且可以从这里开始面试或更换场景。

**Blocked by:** 23 Workspace 后端修正

**Status:** done (2026-12-01)

- [x] 新增 Workspace 详情页，替换「进入 → 跳记录页」的现状
- [x] 概览区展示：空间名称、绑定的场景（名称与版本）、资料就绪情况、最近一次会话
- [x] 场景区：查看当前绑定；可切换到别的场景；可显式解绑
- [x] 切换场景的确认文案明确「只影响之后新建的会话，历史会话保留创建时的场景快照」
- [x] 「开始面试」入口：场景未绑定、JD 缺失、简历缺失、资料未全部就绪时按钮禁用并说明缺什么
- [x] 没有可用场景时给出去创建场景的出口
- [x] 删除欢迎页与会话向导两个独立页面；「资料库」入口在详情页有承接位置，「从简历模板开始」在新建空间流程中有承接位置
- [x] 导航收敛为四项：空间、面试、记录、设置；每项的业务职责与数据归属在页面中可辨
- [x] 新建空间流程支持三种起点：空白 / 导入已有资料 / 从内置简历模板开始
- [x] 模板表单字段为个人经历、教育背景、项目经历、技能；使用内置模板，**不联网**
- [x] 模板表单全空时仍允许创建 Workspace，但**不生成空白简历资料**
- [x] 至少一项字段去空白后非空时才生成简历资料，成果归属新 Workspace
- [x] 全空创建后，详情页资料区显示「暂无简历」并提供导入/模板补充入口
- [x] Workspace 已创建但简历生成失败时明确提示，不回滚 Workspace，提供重试
- [x] 不创建 Profile 业务对象；仅在兼容层写 mirror
- [x] 空状态、加载态、错误态、提交态齐全，复用现有异步状态组件
- [x] 场景切换不得静默清空绑定：必须显式选择或显式解绑
- [x] 欢迎页删除后，其「档案列表」不再作为会话展示；`SessionStatus = draft/ready/finished` 这套 Profile 语义不得迁移到新页面（G-08）

**SPEC:** U-UI-04、U-UI-05、U-UI-06、U-UI-12、U-UI-15、P-UI-04、J1–J3、G-08、G-09、G-10、G-11、frontend-target-flow §二、frontend-business-reconstruction §六
**非目标:** 不在详情页内编辑全局场景（留给 32）；不做资料区（留给 26）；不改 `session:start` 契约（留给 27）
**验证:** `npm run typecheck:web`；`npm test`；`npm run lint:ci`；手工：建空间 → 进入详情 → 绑场景 → 开始面试按钮可见
**回滚:** `git revert` 本片；旧导航与页面恢复
**规模:** 2d，约 8 文件

## 完成记录（2026-12-01）

`npm run verify` 退出 0（typecheck / lint / 注释 ratchet / vitest 298 / 契约 29 方法 / build / pytest 覆盖率 85.90% / ruff）。

### 实际改动

| 类别 | 文件 |
|---|---|
| 新增页面 | `WorkspaceDetailPage.vue`（概览 / 场景区 / 开始面试 / 资料与历史入口） |
| 新增组件 | `WorkspaceCreateForm.vue`（三种起点 + 模板表单） |
| 新增纯函数 | `lib/workspaceReadiness.ts`（就绪判定，9 项单测）、`main/workspace/resume-template.ts`（模板渲染，6 项单测） |
| 新增 IPC | `workspace:createFromTemplate`（建空间 + 可选生成简历资料，同一次调用） |
| 删除 | `SessionsPage.vue`（欢迎页）、`SetupWizard.vue`（会话向导）、`stores/sessions.ts`、`stores/wizard.ts` |
| 重构 | 路由改为 6 视图（空间/详情/资料/面试/记录/报告/设置），导航收敛四项；`stores/documents.ts` 改按空间归属；`RagPage` 由顶层入口降为空间内的「资料」子视图 |

### 三个关键决定

1. **资料库入口保留，但改为空间内子视图。** 票要求「资料库入口在详情页有承接位置」。直接删掉会让能力消失；保留顶层入口又违反导航四项。做法是：`documents` 成为 `workspace` 的子视图，导航四项里不出现，从详情页「资料」链接进入，标题显示当前空间名。

2. **模板创建合并成一次 IPC，而不是「先建空间再导入」。** 否则中途失败会留下一个「空间已建但资料没生成」的中间态，前端要自己拼。现在 `workspace:createFromTemplate` 一次返回 `{workspace, document}`，资料失败时空间仍然保留并返回失败原因——正好对上 P-UI-04 的 B-5。

3. **就绪判定抽成纯函数。** 面试按钮的禁用原因（未绑场景 / 缺 JD / 缺简历 / 解析中 / 解析失败）是业务规则，不该长在模板里。`evaluateReadiness` 在 `lib/` 里，9 项单测覆盖，UI 只负责渲染 `missing` 文案。

### 顺带修掉

- `stores/sessions.ts` 把 Profile 当 Session（G-08）随文件删除一起消失；`SessionStatus`/`SessionDocs`/`InterviewSession` 三个派生类型一并从 `types.ts` 移除，`grep` 全仓已无引用。
- `interview` 的 preset 原先读会话对象的硬编码值，现在读用户设置，与「全局设置作为新建默认值」一致。
- `docs/baseline/contracts.md` 的通道计数同步更新（62→63 / 60→61）。

### 遗留（已登记，不属本票）

- 资料区的导入 / 预览 / 删除仍是 `RagPage` 原样能力，按空间挂载可用；逐文件结果与 `workspaceId` 契约留给 **Ticket 26**。
- 场景列表页的「新建场景」仍在空间列表页顶部，未迁移到独立场景管理页（留给 Ticket 32）。