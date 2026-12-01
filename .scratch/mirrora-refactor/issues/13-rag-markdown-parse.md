# 13: Markdown 解析与结构化切片

**What to build:** 导入的 Markdown 被解析成带标题层级、内容类型与字符区间的切片，原文仍可回指。

**Blocked by:** 03 工作区通道与工作区页面

**依赖核查（2026-12-01）:** 现有 ingest 服务与仓储全部以 `profile_id` 为归属键（`backend/app/ingest/service.py:41,51-52,75,104,122-146,159-171`；`repository.py:13-14,35,46,52-57,73-84,95`），`doc.ingest` 契约参数也是 `profileId`（`src/shared/engine.ts:114-122`）。本片要把归属改为 `workspace_id`，因此必须先有 02 建好的工作区表与镜像规则；03 提供通道与页面承载导入入口。结论：维持 13 ← 03，不改到 02。
**不依赖 04 的依据:** 资料解析只写 `documents`/`chunks`，不读写 `sessions`/`turns`，与会话持久化无交集。

**Status:** done (2026-12-01)

- [x] 迁移给切片与文档补标题路径、内容类型、字符区间、来源路径等列
- [x] Markdown 按标题层级/段落/列表/代码块切分，保留字符区间
- [x] 目录递归导入保留相对路径，越界路径被拒
- [x] 导入→更新→删除→重导一致，不留孤儿
- [x] 失败文件有回报，不写半成品

**SPEC:** D-03、D-43、D-44、O-04 D、T4；ADR-0019、ADR-0025
**非目标:** 不做检索；不改题库兼容；不做界面
**验证:** `cd backend && ../.venv/bin/python -m pytest -q tests/test_markdown.py tests/test_chunker.py`
**回滚:** 删迁移文件 + `git revert`；旧切片读取路径保持
**规模:** 1.5d，约 8 文件
