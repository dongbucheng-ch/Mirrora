# 11: 报告存储与生成流水线

**What to build:** 面试结束后报告按状态机生成并落库；结构化报告是唯一事实源，查询列由它派生；失败自动重试一次。

**Blocked by:** 09 意图状态机与覆盖统计；10 场景化评分 v2

**Status:** ready-for-agent

- [ ] 报告结构化数据为唯一事实源，查询列同事务派生
- [ ] 状态机：待生成 → 生成中 → 就绪/失败；失败自动重试一次
- [ ] 评分关闭时状态为"不适用"，不生成报告
- [ ] 报告覆盖与题库覆盖独立计算
- [ ] 共享 golden 样例作为跨语言契约基准

**SPEC:** D-09、D-21、D-24、D-39、D-50、Q4 B、Q5、Q45、Q46；ADR-0018
**非目标:** 不做报告页；不做导出/分享；不改评分规则
**验证:** `npm test -- report-pipeline report-golden`；`cd backend && ../.venv/bin/python -m pytest -q tests/test_migrate_005.py tests/test_report_store.py`
**回滚:** `git revert`；报告新列留空，旧读取路径不受影响
**规模:** 2d，约 13 文件
**拆分规则:** 本片暂不拆分；实施时若实际改动超过 400 行，必须按下述边界拆为两片，不得降低验收标准：
- 11a 报告表结构 + `report.save/get`（迁移、引擎、存储测试）
- 11b 报告生成流水线 + 状态机 + 重试（主进程、golden 契约测试）
