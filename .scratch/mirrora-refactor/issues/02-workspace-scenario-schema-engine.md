# 02: Workspace 与 Scenario 建表、回填与引擎方法

**What to build:** 数据库里有工作区与场景两张表，历史档案按原 id 镜像为工作区；引擎能读写工作区，删除有依赖时返回冲突。

**Blocked by:** 01 统一 IPC 结果信封并锁定通道契约

**Status:** done (2026-12-01)

- [x] 迁移可重复执行，回填数量可校验，外键检查为空
- [x] 历史档案镜像为工作区且保留原 id，同 id 冲突字段有校验
- [x] 引擎新增工作区/场景方法，两侧方法名一致
- [x] 删除有依赖时返回冲突错误，显式强制才级联
- [x] profiles 保持只读兼容，旧外键不变

**SPEC:** D-30、D-42、Q12、Q22、Q30、Q49、Q57；ADR-0017
**非目标:** 不改会话表；不改界面；不做场景编辑器；不迁移历史会话
**验证:** `cd backend && ../.venv/bin/python -m pytest -q tests/test_migrate_002.py tests/test_workspace_handlers.py`；`npm run check:engine-contract`
**回滚:** 删迁移文件 + `git revert`；已迁移库的新表/列保留（无副作用）
**规模:** 1.5d，约 9 文件
