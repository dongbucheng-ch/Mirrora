# 28: 场景配置真正生效

**What to build:** 选一个 15 分钟 15 题、追问深度 3 的场景，面试就是 15 题、追问深度 3；换一个 15 分钟 6 题的场景，题目数量随之改变。场景不再只是列表里的一个名字。

**Blocked by:** 27 session:start 扩参与会话快照固化

**Status:** done (2026-12-02)

- [x] 出题数量、时长、追问深度来自会话固化的生效配置，不再使用写死的默认值
- [x] 场景的目标、考察维度、追问规则进入出题与追问的 Prompt
- [x] 会话中途不重新读取全局设置或场景当前值，只读自己创建时的快照
- [x] 修改全局预设档位映射后，已有会话的生效配置不变
- [x] 两个配置差异明显的场景分别创建会话，题目数量与追问行为可区分
- [x] 解析入口为纯函数，配置缺失或非法时有确定性回退，不导致面试卡死
- [x] 解析逻辑有单元测试，覆盖默认值、覆盖档位、缺失字段、非法值

**SPEC:** G-20、ADR-0024 决策 1–7、ADR-0017 决策 1
**非目标:** 不改 Prompt 的评分口径；不改 TTS；不做场景编辑器 UI（留给 32）；不改题面流式事件
**验证:** `npm test`；`npm run typecheck`；`cd backend && ../.venv/bin/python -m pytest -q`；手工：两个不同配置场景各跑一场，题数符合配置
**回滚:** `git revert` 本片；回退后回到写死默认值的行为
**规模:** 1.5d，约 6 文件

## 完成记录（2026-12-02）

`npm run verify` 退出 0（typecheck / lint / 注释 ratchet / vitest 349 / 契约 29 方法 / build / pytest 覆盖率 85.91% / ruff）。

### 场景配置真正生效的三条链路

| 链路 | 旧 | 新 |
|---|---|---|
| 题数 | `SEGMENT_QUOTA[preset]` 写死 8/15 | `effectiveConfig.question_count` → `deriveQuota()` 按权重分配到 5 个阶段 |
| 追问深度 | `FOLLOWUP_POLICY[level].maxDepth` 写死 0/1/3 | `effectiveConfig.follow_up_depth`（场景值 + 档位偏移） |
| 出题/追问 Prompt | 只有阶段与题号 | 追加场景简报：名称、考察目标、评分维度、追问策略、最大追问层数 |

### 新增纯函数

- `deriveQuota(questionCount, focusPhases)`：把题数按阶段权重（intro 1 / resume_deep 3 / jd_skill 3 / behavior 2 / closing 1）分配，总和恒等于题数；小于阶段数时只填前 N 个阶段，不无中生有。8 项单测。
- `readScenarioTeaching(scenarioSnapshot)`：从场景 config 读出 objectives / dimensions / difficulties，并按关键词推导重点阶段。8 项单测。
- `effectiveConfigLabel(config)`：一行摘要，UI 与日志共用。

### 冻结验证

`tests/unit/scenario-effect.test.ts` 直接证明票面要求：

- 15 题/深度 3 与 6 题/深度 1 两个场景产生不同题数与深度
- 差异一路传到快照的 `phaseQuota`
- 场景值事后从 8 题改成 20 题，已有会话的 `plannedTurns` 与 `effectiveConfig` 不变

### 顺带修掉的第三处重复源

`Phase` 类型原先定义在 `main/interview/types.ts` 与 `renderer/types.ts` 两处。提到 `shared/engine.ts` 单点定义，两处改为再导出。（`FollowupLevel` 已在 Ticket 27 合并。）

### 遗留

- `PlanningCoordinator` 的 `dimensions` 现在取场景值，但 planner 内部仍用确定性蓝图兜底，LLM 蓝图未接（属 Ticket 08 范围，不阻塞本票验收）。
