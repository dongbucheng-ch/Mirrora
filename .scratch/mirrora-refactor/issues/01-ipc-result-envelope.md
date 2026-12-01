# 01: 统一 IPC 结果信封并锁定通道契约

**What to build:** 所有渲染层调用都拿到同一个 `{ok,data} | {ok:false,code,message}` 信封；任何一个通道在 main 或 preload 任一侧缺失时测试立刻失败。

**Blocked by:** None (can start immediately)

**Status:** done (2026-12-01)

- [x] 各 `ipc/*` 域不再各写一份结果包装，只有一处实现
- [x] 渲染层任何调用都不会收到抛出的异常
- [x] 通道契约测试覆盖 preload 的 invoke/send/on 与 main 注册
- [x] 信封测试覆盖成功、带错误码、无错误码、非 Error 抛出
- [x] `docs/baseline/contracts.md` 的通道计数与实现一致

**SPEC:** D-23、Q20、Q21、E-02
**非目标:** 不新增业务通道；不改 handler 业务逻辑；不引入 schema 库
**验证:** `npm test -- ipc-result ipc-channels` 全绿；`npm run typecheck`、`npm run lint:ci` 通过
**回滚:** `git revert` 本片，各域恢复本地包装，行为不变
**规模:** 0.5d，约 10 文件
