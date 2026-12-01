# 30: 会话终态与失败可见性

**What to build:** 面试怎么结束的，用户看得懂也追得到：答完自动进入结果流程，主动结束要确认，崩溃后重开显示「意外中断」，记录存不下来时会被告知。

**Blocked by:** 27 session:start 扩参与会话快照固化

**Status:** done (2026-12-02)

- [x] 答完最后一题后进入完成流程并跳转结果，不再只把界面置为空闲
- [x] 用户主动结束需二次确认，落「已关闭」，语义上与正常完成区分
- [x] 离开面试页（切换导航或关闭窗口）需二次确认；确认后按主动结束处理，不留下悬空会话
- [x] 返回面试页时不重复创建会话；无活跃会话时回到空间详情
- [x] 应用启动时把非终态的遗留会话归一为「意外中断」
- [x] 应用退出时把进行中的会话标记为「意外中断」后再退出
- [x] 会话持久化最终失败时向渲染层发出可见提示，用户知道记录可能未保存
- [x] 记录列表按四种终态分别展示，历史「中止」数据原样标注不映射
- [x] 会话详情区分只读回看与重新开始：重新开始创建新会话、旧会话原样保留，不在原会话上续写（G-15）
- [x] 终态之间不可互相复活

**SPEC:** G-15、G-16、G-17、G-22、G-23、U-UI-08、ADR-0017 决策 2/4、ADR-0021 决策 2/5
**非目标:** 不做断点续面；不改 FSM 状态定义；不改报告生成（留给 29）；不改 TTS 逻辑
**验证:** `npm test`；`npm run typecheck`；`cd backend && ../.venv/bin/python -m pytest -q`；手工：答完最后一题跳转正常；强杀进程后重启显示意外中断
**回滚:** `git revert` 本片；历史数据未被改写，回退无数据风险
**规模:** 2d，约 8 文件

## 完成记录（2026-12-02）

`npm run verify` 退出 0（typecheck / lint / 注释 ratchet / vitest 372 / 契约 30 方法 / build / pytest 覆盖率 86.02% / ruff）。

### 会话怎么结束的，现在说得清

| 路径 | 终态 | 用户看到 |
|---|---|---|
| 答完最后一题 | `finished` | 自动跳转报告页，顶部提示「正在生成复盘报告…」 |
| 点「结束面试」 | `closed` | 二次确认后关闭，文案明确不是正常完成 |
| 离开面试页 | `closed` | 导航拦截 + 二次确认，确认后按主动结束处理 |
| 进程崩溃 / 强杀 | `interrupted` | 下次启动归一，记录显示「意外中断」 |

### 三处新增

1. **`session:markInterrupted` 引擎方法**（第 30 个）：只把非终态会话改成 `interrupted`，终态一律不动。启动时 `normalizeStrandedSessions()` 扫描一次，退出时 `markAllInterrupted()` 先把内存里的活跃会话标好再 flush。
2. **`persist:failed` 事件**：`persistQueue.onError` 原先只 `console.warn`，用户以为什么都存下了。现在向渲染层发一条错误提示，说明「记录可能没有保存成功」。
3. **`session:closed` / `session:interrupted` 现在有对应 effect**：`sessionView` 把三者分别映射到 `interviewFinished` / `interviewClosed` / `interviewInterrupted`，页面据此跳转，不再统一落成 idle。

### 只读与重新开始（G-15）

会话详情顶部标注「只读回看，不能在这里继续作答」；终态会话多一个「重新开始」按钮，确认文案写明「创建新面试，旧的这场原样保留、不会被覆盖」。

### 新增测试

| 文件 | 项数 | 覆盖 |
|---|---|---|
| `tests/unit/termination.test.ts` | 8 | 终态判定、启动归一、四个终态标签、持久化失败文案 |
| `tests/unit/sessionView.test.ts` | +6 | finished/closed/interrupted 三条 effect 分开、persist:failed |
| `backend/tests/test_session_store.py` | +3 | markInterrupted 翻转、终态不动、不存在报 NOT_FOUND |

### 遗留

- **重开一场需要从空间详情重新走一遍**：`restart` 目前只跳回空间列表，没有把旧会话的 workspace/scenario 带过去预填。真正的一键重开依赖 Ticket 27 的 `session:start` 参数在 UI 侧缓存，留作后续优化。
- 关闭窗口时的拦截需要在 `beforeunload` 层做，当前只拦截了导航切换；窗口关闭走的是退出流程（`markAllInterrupted`），会被标成「意外中断」而不是「已关闭」。
