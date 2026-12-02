# 0022 · 出错状态的会话既结束不了也挡着新面试

- 严重度：高
- 状态：**已修**（2026-12-02）
- 证据：`src/main/interview/termination.ts:3`、`src/main/interview/machine.ts:48`、`src/renderer/src/pages/InterviewPage.vue:390`

## 现象

首题准备失败（缺 API Key、引擎未就绪、资料为空）时：

1. `prepareFirstTurn` 派发 `ERROR`，会话进入 `error` 状态
2. 渲染层拿到 `session:error`，但没存下 `sessionId`（失败分支直接 return）
3. 「结束面试」按钮的 `v-if="sessionId"` 为假 → **按钮不显示，用户无法结束**
4. 而 `error` 不在 `TERMINAL_STATES` 里 → `activeSessionId()` 认为它仍活跃 → **新面试一律被 `BAD_STATE` 挡住**

用户看到：红条「还有一场面试没有结束，请先结束它再开始新的面试」，界面上却没有结束按钮。死锁。

## 根因

`error` 被设计成「可恢复」的中间态（`machine.ts` 的 `action.recoverable ? 'error' : 'failed'`），但终态列表没有它，渲染层也没有恢复路径。

## 修复

1. **`isSettledState`**：新增「已了结」= 终态 + `error`。`activeSessionId()` 与 `markAllInterrupted()` 改用它。
2. **`session:start` 前清扫**：`abandonSettledSessions()` 把已了结的 runner 从内存表删除，不依赖用户手动结束。
3. **`error` 可被结束**：`machine.reduce` 增加从 `error` 出发的 `FINISH`/`CLOSE`/`INTERRUPT` 分支。
4. **渲染层不再靠 `sessionId` 判断能否离开**：启动失败时置 `failed`，HUD 显示「本场未能开始」并提供「离开并清理」。

## 关联

- `docs/records/frontend-target-flow.md` J8
- Ticket 30（终态与失败可见性）
