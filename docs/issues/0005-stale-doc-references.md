# 0005 · 注释大量引用不存在的文档

- 严重度：中
- 状态：本次清除
- 证据：清扫前全仓 127 处 `docs/0X` 引用；`ls docs/` 无 00–20 系列；无 `native/` 目录

## 现象

注释引用 `docs/01`–`docs/17`、`docs/03-接口契约.md`、`native/apple-speech/main.swift`
等路径，全部不存在。`README.md` 已声明「历史施工图（docs/00-20）已废止」。

`AGENT.md`「容易踩的坑」#4、#5 也引用 `native/apple-speech/main.swift` 与旧模块名。

## 处置

- 源码注释已随 ADR-0003 全部删除。
- `AGENT.md` 坑章节保留事实描述，但不再声称代码内注释可作依据。
- 相关「为什么」已迁入 ADR-0004 / 0011 / 0014。

## 遗留

`AGENT.md` 仍引用 `docs/03 §3.5`、`docs/04` 等编号（例如「坑」#17 的 `DEC-011`）。
这些编号无对应文件，须在 `AGENT.md` 重写时改为 ADR 编号。
