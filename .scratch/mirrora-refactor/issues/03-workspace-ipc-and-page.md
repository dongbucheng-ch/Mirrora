# 03: 工作区通道与工作区页面

**What to build:** 用户能在界面创建工作区、绑定场景、在列表看到它并进入查看。

**Blocked by:** 02 Workspace 与 Scenario 建表、回填与引擎方法

**Status:** done (2026-12-01)

- [x] 新建工作区并绑定场景后列表可见
- [x] 进入工作区能看到其资料与会话入口
- [x] 删除有依赖的工作区被拒，提示明确
- [x] preload 白名单同步，通道契约测试通过

**SPEC:** D-30、O-09、Q12；ADR-0017
**非目标:** 不改面试页；不做场景编辑器；不改资料页
**验证:** `npm test -- ipc-channels`；`npm run typecheck:web`
**回滚:** `git revert` 本片；通道与页面移除后不影响已有数据
**规模:** 1d，约 7 文件
