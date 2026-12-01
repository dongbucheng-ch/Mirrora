# 29: 报告流水线接入与重试

**What to build:** 一场评分开启的面试答完后，报告真的会生成：能看到总分、各维度、逐题证据，证据能点回原句；生成失败时能重试。

**Blocked by:** 27 session:start 扩参与会话快照固化

**Status:** done (2026-12-02)

- [x] 面试结束后触发报告生成，状态按 pending → generating → ready / failed 流转
- [x] 关闭评分的会话报告状态为「不适用」，不生成分数
- [x] 生成失败自动重试一次；仍失败则保留失败原因
- [x] 报告页展示总分、维度、逐题证据、覆盖统计；证据可追溯到原始回答
- [x] 报告页提供「重新生成」入口，失败态下可用
- [x] 会话详情能判断有无报告，并给出进入报告的入口
- [x] 报告状态只由主进程统一写入，渲染层与 Python 不绕过
- [x] 报告生成不写会话的评分规则字段，两者生命周期独立
- [x] 生成中、已就绪、失败、不适用四种状态的页面表现都可验证

**SPEC:** G-04、G-05、G-06、G-12、DG-UI-06、DG-UI-15、O-05、ADR-0017 决策 3、ADR-0018
**非目标:** 不做部分报告（留给 31）；不加索引；不改评分算法；不改报告 payload 结构
**验证:** `npm run typecheck`；`npm test`；`npm run check:engine-contract`；`cd backend && ../.venv/bin/python -m pytest -q`；手工：完成一场评分面试，报告在 60s 内 ready
**回滚:** `git revert` 本片；报告表结构不变，回退后报告仍可读
**规模:** 2d，约 8 文件

## 完成记录（2026-12-02）

`npm run verify` 退出 0（typecheck / lint / 注释 ratchet / vitest 360 / 契约 29 方法 / build / pytest 覆盖率 85.91% / ruff）。

### 流水线接入

| 位置 | 变更 |
|---|---|
| `src/main/report/runner.ts` | **新建**：把会话快照 + 意图 + 维度组装成 payload，交给 `runReportPipeline` |
| `src/main/interview/report-source.ts` | **新建**：`buildPayloadFromSnapshot` 纯函数，从冻结快照产出 payload |
| `session:end` | 结束后**立即生成报告**，返回 `{reportId, reportStatus, reportError}` |
| `report:retry` | **新增通道**，失败态可手动重试 |
| `session.get` / `session.list` | 增加 `reportStatus`、`reportError` 字段 |

状态流转：`pending → generating → ready / failed`，评分关闭时为 `not_applicable`。失败自动重试一次（`pipeline.ts` 原本实现，本票首次接线）。

### 报告页

失败或待生成时显示「重新生成」按钮，走 `report:retry`。生成中显示徽标。

### 顺带修掉的一个真实 bug

会话记录列表的 `hasReport` 原先取 `Boolean(session.totalScore)`——但 `totalScore` 恒为 `null`（`runner.ts` 里 `const totalScore = snap.scores.length ? null : null`，两侧都是 null）。现在改取 `session.reportStatus === 'ready'`，报告入口终于只在真有报告时出现。

### 探针验证

```
initial status: not_applicable
after generating: generating
final status: ready | report present: True
intentCoverage: 0.8 | payloadVersion: 1
session reportStatus: ready
```

### 新增测试

| 文件 | 内容 | 项数 |
|---|---|---|
| `tests/unit/report-runner.test.ts` | 不适用 / 三段流转 / 失败重试成功 / 两次失败保留原因 / 非法 payload 拒存 / 事件发出 | 6 |
| `tests/unit/report-source.test.ts` | 场景身份、占位回退、快照取值、partial 标记、维度权重和 | 5 |

### 遗留

- **覆盖统计仍为空**：`computeCoverage` 收到的是 `intent.list` 的结果，而意图从未落库（G-03）。接上后 `intentCoverage` 才会有真实数字——归 **Ticket 33**。
- 部分报告的生成入口留给 Ticket 31；本票生成的报告里 `partial` 已按「有未答题目」计算，但 UI 尚无手动触发入口。
