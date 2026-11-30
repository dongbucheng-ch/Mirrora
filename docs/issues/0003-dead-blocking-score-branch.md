# 0003 · 阻塞式评分分支为死代码

- 严重度：低
- 状态：已修（2026-11-30，Slice 4）
- 证据：删除前：`runner.ts` 的 `runScoring` / `advanceAfterScore` / `maybeFollowup`；现已全部移除

## 现象

`case 'score'` 分支无任何调用方派发（全仓无 `type: 'score'` 的 effect 生产点）。
保留理由是「兼容旧快照（断点恢复到 scoring 态）」，但断点恢复本身并未实现
（`SessionSnapshot` 无持久化与恢复入口）。

## 修复方向

确认无恢复入口后删除该分支，并把 `SessionEffect` 联合类型中的对应成员一并移除。
若将来实现断点恢复，应由恢复逻辑直接构造状态，而非保留一个不可达的副作用分支。
