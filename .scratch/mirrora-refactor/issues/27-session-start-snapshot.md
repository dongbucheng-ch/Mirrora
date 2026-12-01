# 27: session:start 扩参与会话快照固化

**What to build:** 从空间详情开始面试时，这场面试知道自己属于哪个空间、用的哪个场景、这一轮是否评分；这些信息在创建那一刻就定下来，之后改全局设置不影响它。

**Blocked by:** 25 Workspace 详情页

**Status:** done (2026-12-02)

- [x] `session:start` 接收 `workspaceId`、`scenarioId`、`scoringEnabled`
- [x] 创建会话时写入场景快照（场景 id、版本、配置）与生效配置（含评分是否开启）
- [x] 生效配置由统一的解析入口产出，各模块只读这一个结果，不各自计算
- [x] 评分规则在会话创建时固化：即便会话尚未开始，之后改全局默认值也不影响它
- [x] 已有活跃会话时拒绝新建，返回明确错误码与文案
- [x] 会话归属以 `workspaceId` 表达，`profileId` 仅在兼容层写入
- [x] 场景不存在、资料不足、缺少 API Key 等前置失败返回可区分的原因，不统一成一句话
- [x] preload 类型与主进程入参同步；通道契约测试覆盖新增参数
- [x] 面试页展示本轮生效配置：场景名与版本、总题数、本轮是否评分；取值来自会话快照，不读全局设置（G-13）
- [x] 旧调用路径（若仍存在）在编译期报错而非运行期静默失败

**SPEC:** G-01、G-13、G-19、G-02、DG-UI-09、DG-UI-16、U-UI-10、U-UI-17、ADR-0017 决策 1/3、ADR-0024 决策 4/5
**非目标:** 不让场景配置影响出题（留给 28）；不改报告生成（留给 29）；不加索引
**验证:** `npm run typecheck`；`npm test`；`npm run check:engine-contract`；`cd backend && ../.venv/bin/python -m pytest -q`；手工：创建会话后查库，快照与生效配置非空
**回滚:** `git revert` 本片；新字段可空，旧数据可读
**规模:** 2d，约 8 文件
## 完成记录（2026-12-02）

`npm run verify` 退出 0（typecheck / lint / 注释 ratchet / vitest 329 / 契约 29 方法 / build / pytest 覆盖率 85.91% / ruff）。

### 契约变更（按 `/contract-change` 双侧同步）

| 位置 | 变更 |
|---|---|
| `session:start` | `profileId` → `workspaceId`，新增 `scenarioId`、`scoringEnabled`；返回 `{sessionId, effectiveConfig}` |
| `SessionPersist` | 新增 `scenarioSnapshot`、`effectiveConfig`（写入 `sessions.scenario_snapshot` / `effective_config`） |
| `session.get` 读回 | 增加 `scenarioId`、`scenarioSnapshot`、`effectiveConfig`；损坏 JSON 读回 `null` 而不是抛错 |

### 统一解析器

新建 `src/shared/interview-config.ts`，实现 ADR-0024 决策 4 的 `resolveEffectiveConfig`：

- **Scenario 提供默认值**，preset 只是相对档位（`quick=1x`、`standard=1.5x`），不再写死 8/15
- followup 按 `-1 / 0 / +1` 调整深度，下限 0
- 场景缺失或字段非法时确定性回退，不抛错
- 全场唯一入口：除定义与测试外只有 `ipc/interview.ts` 一处调用

### 前置校验拆成纯函数

`src/main/interview/start-preflight.ts` 三个判定函数，各自返回 `{code, message}` 或 `null`：

| 判定 | 错误码 |
|---|---|
| 缺少 JD | `NO_JD` |
| 缺少简历 | `NO_RESUME` |
| 还有资料在解析 | `BAD_STATE` |
| 有资料解析失败 | `PARSE_FAILED` |
| 未绑定场景 | `BAD_STATE` |
| 已有活跃会话 | `BAD_STATE` |

10 项单测覆盖。错误码经 `toResult` 原样透传到渲染层，不再统一成一句话。

### 面试页 HUD（G-13）

顶部新增状态栏，全部取自 `session:start` 返回的 `effectiveConfig`，不读全局设置：场景名与版本、共 N 题、本轮评分开启 / 本轮不评分。`total` 也从这里取，不再按 preset 硬编码 8/15。

### 一个顺带修掉的重复源

`FollowupLevel` 原先同时定义在 `main/interview/types.ts` 与（本票新增的）`shared/interview-config.ts`。提到 `shared/engine.ts` 单点定义，`types.ts` 改为再导出。

### 遗留（不属本票）

- **场景配置还不影响出题**：`plannedTurns` 现在取自 `effectiveConfig.question_count`，但 planner 的 `SEGMENT_QUOTA` 与出题 Prompt 仍按 preset 走，需要 Ticket 28 接上。
- 单活跃校验用的是内存里的 runner 表，进程重启后自然清空——持久化层面的归一留给 Ticket 30。

