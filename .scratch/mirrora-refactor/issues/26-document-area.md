# 26: 资料区：按空间导入、预览、删除

**What to build:** 在 Workspace 详情里直接管理这个空间的 JD、简历与问答资料：导入后立刻能看到每份文件的结果，能预览切片，也能删除重导。

**Blocked by:** 25 Workspace 详情页

**Status:** ready-for-agent

- [ ] 资料区嵌入 Workspace 详情，不再依赖独立资料页
- [ ] 导入以 `workspaceId` 表达归属；兼容层内部继续维护 profile 镜像
- [ ] `doc.ingest` 落库时必须写 `documents.workspace_id`：当前只写 `profile_id`，新导入资料全部 `workspace_id IS NULL`，只能靠 Ticket 23 的归属回退兜住（评审发现，2026-12-01）
- [ ] 多选文件导入时，每份文件的结果独立回报：成功的可点进去，失败的单独列出原因
- [ ] 部分成功不得整体报失败：已入库的文件结果必须可见，重试不会造成重复
- [ ] 资料列表展示类型、文件名、解析状态、来源路径
- [ ] 支持预览已入库的切片
- [ ] 支持删除单份资料，删除前二次确认并说明将删除的切片数
- [ ] 问答材料类型本轮置灰，并明确说明「尚未实现，正在设计」，不得伪装成可用
- [ ] 导入进度、失败、空状态齐全
- [ ] 原有独立资料页的能力全部在新位置可用，无功能丢失
- [ ] 资料区归属取自当前打开的 Workspace，不再读全局 `activeProfileId`；切换空间即切换资料归属（G-11）

**SPEC:** G-07、G-11、G-21、U-UI-02、U-UI-11、DG-UI-16、J4–J5、ADR-0017 Q49
**非目标:** 不做在线编辑资料；不改切片与索引算法；不实现问答材料解析（留给 24 设计后另立票）
**验证:** `npm run typecheck:web`；`npm test`；`npm run check:engine-contract`；`cd backend && ../.venv/bin/python -m pytest -q`；手工：导入 2 个文件其中 1 个损坏，两份结果都能看到
**回滚:** `git revert` 本片；资料数据不受影响
**规模:** 2d，约 8 文件
