# 04: 会话快照落库与串行持久化队列

**What to build:** 面试在创建、出题、作答、评分、结束时都会写进数据库；乱序完成的写入不会让状态回退。

**Blocked by:** 03 工作区通道与工作区页面

**Status:** done (2026-12-01)

- [x] 关键节点（创建/出题/作答/评分/结束）都会落库
- [x] 写入串行、执行时读最新快照、失败重试
- [x] 结束/关闭/失败时递增世代，异步结果不匹配则丢弃
- [x] 历史轮次主问题编号回填后无残留 0
- [x] 快照幂等：重复保存不产生重复行

**SPEC:** D-07、D-08、D-20、D-22、Q4、Q13、Q56；ADR-0017
**非目标:** 不做断点续面（Q7 已否决）；不改列表页；不实现规划
**验证:** `cd backend && ../.venv/bin/python -m pytest -q tests/test_migrate_003_session.py tests/test_session_store.py`；`npm run typecheck`
**回滚:** `git revert`；历史数据保留，新列留空不影响旧读取
**规模:** 2d，约 12 文件
