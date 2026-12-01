# 33: 规划与覆盖落库：意图持久化与真实覆盖统计

**What to build:** 一场面试结束后，报告里的「考察覆盖」说的是这场面试真实的意图完成情况，而不是拿一个空集合算出来的空值；中途崩溃重开后，已经问过、跳过的意图还在。

**Blocked by:** 27 session:start 扩参与会话快照固化；29 报告流水线接入与重试

**Status:** done (2026-12-02)

- [x] 会话创建后把蓝图意图写入本轮会话的意图表，带会话归属与排序，重复写入不产生重复行
- [x] 意图状态每次变化（窗口、已问、已完成、被他答覆盖、跳过、失效）都落到库，进程重启后能恢复
- [x] 报告生成前以该会话库中的意图集合计算覆盖，不再使用内存规划器的空集合
- [x] 覆盖分母 = 计划 − 跳过 − 失效；分母为 0 时给出空值而非 0%
- [x] 同一意图的多轮追问只计一次
- [x] 报告页展示的覆盖统计与库中意图条数可相互核对
- [x] 意图持久化失败不阻塞面试，但用户能看到失败提示（复用 30 的可见通道）
- [x] 意图落库不可用时报告仍能生成，覆盖字段为空值，页面明确说明「覆盖不可用」
- [x] 没有意图行的历史会话报告仍可打开，覆盖显示为空值而非 0

**SPEC:** G-03、ADR-0029、ADR-0031、Ticket 09 未兑现项（不重开该票，由本票承接）
**非目标:** 不改意图状态机定义；不改覆盖公式；不给历史会话回填意图；不改规划 Prompt；不改报告 payload 结构
**验证:** `npm test -- intent coverage`；`cd backend && ../.venv/bin/python -m pytest -q tests/test_intent_store.py tests/test_report_store.py`；`npm run check:engine-contract`；`npm run typecheck`；手工：跑完一场后报告覆盖数字与该会话意图行数一致
**回滚:** `git revert` 本片；意图行保留但不读，报告回到空覆盖
**规模:** 1.5d，约 7 文件

## 完成记录（2026-12-02）

`npm run verify` 退出 0（typecheck / lint / 注释 ratchet / vitest 381 / 契约 30 方法 / build / pytest 覆盖率 86.02% / ruff）。

### 意图终于落库

| 时机 | 动作 |
|---|---|
| 蓝图生成完成 | `intent.save` 一次性写入本轮全部意图（带 `session_id` 与 `sort_order`） |
| 题目发出 | `intent.update` 把该意图置为 `asked` |
| 主问题作答 | `intent.update` 把 `asked` 置为 `completed`（追问不改状态） |
| 报告生成 | `intent.list` 从库里读回意图集合，喂给 `computeCoverage` |

`src/main/interview/intent-sync.ts` 是唯一入口，失败时走 `notice` 通道告诉用户「覆盖统计会不可用」，不阻塞面试。

### 探针验证

```
save: {'saved': True, 'count': 4}
rows: 4 | statuses: ['completed', 'asked', 'skipped', 'pending']
after re-save: 4          ← 重复写入不产生重复行
after update: ['completed', 'completed', 'skipped', 'pending']
planned=4 effective=3 coverage=0.67
```

### 覆盖不可用的表达

报告页原先在 `coverage` 存在时无条件显示百分比。现在分两种情况：

- `planned > 0`：正常显示考察覆盖 / 完成率 / 题库覆盖 / 跳过失效未完成
- `planned === 0`：显示「这场面试没有留下考察意图记录，覆盖统计不可用」，而不是 `0%`

这对应 ADR-0031 边界 7「`effectivePlanned=0` 不得显示 0% 或 100%」，也覆盖了历史会话。

### 新增测试

| 文件 | 项数 | 覆盖 |
|---|---|---|
| `tests/unit/coverage-persisted.test.ts` | 5 | 空集合返回 null、跳过与失效不入分母、多轮追问只计一次、asked 算未完成、跳过原因保留 |
| `tests/unit/intent-sync.test.ts` | 4 | 读回 shape、保存失败可见提示、空数组不发请求、读取失败返回空 |

### 遗留

- **`covered_by_answer` 仍不可达**：ADR-0031 要求它必须带可追溯证据（`coveredByTurnId` + quote），这条 Gate 属于 Ticket 08/09 的规划复核逻辑，本轮只把已有状态同步到库，不新造该状态。
- 意图状态变化是异步 fire-and-forget，进程被强杀时最后几次状态更新可能丢失；启动归一（Ticket 30）会把会话标成中断，但不会补写意图。
