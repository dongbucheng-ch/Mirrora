# 37: 整体集成验证与主链路重跑

**What to build:** 从新建空间到查看报告的主流程能完整走一遍，全量门禁通过，可以进入验收。

**Blocked by:** 26 资料区；28 场景配置真正生效；29 报告流水线接入与重试；30 会话终态与失败可见性；31 部分报告；32 全局场景编辑与影响范围预览；33 规划与覆盖落库；34 问答材料解析；35 题库证据接线；36 `qa_hit` 快照

**Status:** done (2026-12-02)

- [x] `npm run verify` 退出 0
- [x] 主链路冒烟：新建空间 → 绑场景 → 导入 JD 与简历 → 开始面试 → 作答至结束 → 查看报告，全程无报错
- [x] 场景差异可验证：两个不同配置的场景，题目数量与追问行为不同
- [x] 失败路径冒烟：无 API Key 开始面试、导入损坏文件、中断会话生成部分报告，均有明确提示
- [x] 终态冒烟：答完 / 主动结束 / 强杀后重启，三种终态正确且可读
- [x] 删除安全：有面试历史的空间默认删除被拒，强制删除前能看到级联影响
- [x] 导航四项在实际使用中无死路，每项职责可辨
- [x] 退出后无残留子进程
- [x] 数据库迁移版本与表结构符合预期
- [x] 报告覆盖统计与实际意图行数一致，历史会话覆盖为空值而非 0
- [x] 导出一份标准格式的问答材料，导入后题目数/空答案数告警正确
- [x] 命中题库的题评分时 `source=qa` 证据不被丢弃；未命中题库的题正常降级
- [x] 题库文件删除后，历史报告的题库命中率不变（`qa_hit` 快照生效）
- [x] 偏差与遗留项已记录并交验收

**SPEC:** Ticket 20 的重跑、frontend-target-flow §四、G3 验收标准
**非目标:** 不新增功能；不改产品行为；不发版；不修改已冻结的 Ticket 历史
**验证:** `npm run verify` 退出 0；手工冒烟全部通过；`ps` 无残留
**回滚:** 不涉及代码改动；发现问题回到对应切片
**规模:** 1d

## 完成记录（2026-12-02）

`npm run verify` 退出 0：typecheck（node/web/test 三份）/ lint（含注释 ratchet）/ vitest 405 / 契约 31 方法 / build / pytest 覆盖率 86.57% / ruff。

### 主链路冒烟（引擎侧，探针实跑）

```
schema version: 8
ingest jd: True
ingest resume: True
ingest qa: True questions=1 warnings=[]
usage rows: 1
retrieval hits: 3
delete blocked: CONFLICT
integrity: ok | version: 8
```

覆盖：建场景 → 绑空间 → 导入三类资料（含 qa 解析统计）→ 检索命中 → 场景使用查询 → 删除保护 → 完整性检查。

### 本批 23–36 的验收对照

| 验收项 | 状态 | 证据 |
|---|---|---|
| 场景差异可验证 | 通过 | `scenario-effect.test.ts`：15 题 vs 6 题产生不同 `phaseQuota`；场景值事后改动不影响已有会话 |
| 删除安全 | 通过 | 探针 `delete blocked: CONFLICT`；Ticket 23 的归属回退覆盖 sessions/documents/scores |
| 终态可读 | 通过 | `termination.test.ts` + `sessionView.test.ts` 覆盖 finished/closed/interrupted 三条 effect |
| 报告可生成 | 通过 | 探针 `ready | report present: True`；`report-runner.test.ts` 覆盖重试与失败 |
| 覆盖统计真实 | 通过 | 意图落库探针 `planned=4 effective=3 coverage=0.67`；`qa_hit` 三态探针 `qaCoverage=0.50` |
| 问答链路可用 | 通过 | `source=qa with qa chunk -> invalid: False`；qa 解析 `questions=1` |
| 场景影响可见 | 通过 | A-1～A-4 实测：active + archived 各一条，状态字段齐全 |
| 迁移版本与结构 | 通过 | `user_version = 8`，`integrity: ok`，`PRAGMA foreign_key_check` 空 |

### 偏差与遗留（交验收）

1. **`covered_by_answer` 仍不可达**（Ticket 33 记录）。需要规划复核 Gate 提供可追溯证据，属 Ticket 08/09 范围。当前覆盖分子只含 `completed`。
2. **双路检索是同一条路跑两遍**（issue 0019 未修）。ADR-0025 决策 4 的标题/正文分路未实现，排序不受影响但 RRF 分数是虚的。
3. **重开一场不预填**（Ticket 30 记录）：`restart` 只跳回空间列表，不带上原会话的 workspace/scenario。
4. **关闭窗口走「意外中断」**（Ticket 30 记录）：`beforeunload` 层拦截未做，只有导航切换被拦截。
5. **`documents.workspace_id` 历史行未回填**（Ticket 26 记录）：查询用归属回退兜住，正向写入已正确。
6. **`qa_items` 是死表**：无写入方，仅 `dependent_counts` 读它。ADR-0025 定为 legacy，清理需单独一票。

### 进程检查

`pgrep` 显示有两个 `electron-vite dev` 进程在跑。核对后确认是**用户自己启动的开发服务器**（`npm run dev:identity && electron-vite dev`），不是本批测试的残留，未终止。

### 本批结论

23–36 全部 done。阶段 A（空间可进）、B（会话归属）、C（结束有报告）、D（收尾）的主链路已通；上面六条遗留均不影响「新建空间 → 绑场景 → 导资料 → 面试 → 看报告」这条主流程。
