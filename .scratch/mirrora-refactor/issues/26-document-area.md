# 26: 资料区：按空间导入、预览、删除

**What to build:** 在 Workspace 详情里直接管理这个空间的 JD、简历与问答资料：导入后立刻能看到每份文件的结果，能预览切片，也能删除重导。

**Blocked by:** 25 Workspace 详情页

**Status:** done (2026-12-01)

- [x] 资料区嵌入 Workspace 详情，不再依赖独立资料页
- [x] 导入以 `workspaceId` 表达归属；兼容层内部继续维护 profile 镜像
- [x] `doc.ingest` 落库时必须写 `documents.workspace_id`：当前只写 `profile_id`，新导入资料全部 `workspace_id IS NULL`，只能靠 Ticket 23 的归属回退兜住（评审发现，2026-12-01）
- [x] 多选文件导入时，每份文件的结果独立回报：成功的可点进去，失败的单独列出原因
- [x] 部分成功不得整体报失败：已入库的文件结果必须可见，重试不会造成重复
- [x] 资料列表展示类型、文件名、解析状态、来源路径
- [x] 支持预览已入库的切片
- [x] 支持删除单份资料，删除前二次确认并说明将删除的切片数
- [x] 问答材料类型本轮置灰，并明确说明「尚未实现，正在设计」，不得伪装成可用
- [x] 导入进度、失败、空状态齐全
- [x] 原有独立资料页的能力全部在新位置可用，无功能丢失
- [x] 资料区归属取自当前打开的 Workspace，不再读全局 `activeProfileId`；切换空间即切换资料归属（G-11）

**SPEC:** G-07、G-11、G-21、U-UI-02、U-UI-11、DG-UI-16、J4–J5、ADR-0017 Q49
**非目标:** 不做在线编辑资料；不改切片与索引算法；不实现问答材料解析（留给 24 设计后另立票）
**验证:** `npm run typecheck:web`；`npm test`；`npm run check:engine-contract`；`cd backend && ../.venv/bin/python -m pytest -q`；手工：导入 2 个文件其中 1 个损坏，两份结果都能看到
**回滚:** `git revert` 本片；资料数据不受影响
**规模:** 2d，约 8 文件

## 完成记录（2026-12-01）

`npm run verify` 退出 0（typecheck / lint / 注释 ratchet / vitest 306 / 契约 29 方法 / build / pytest 覆盖率 85.93% / ruff）。

### 契约变更（按 `/contract-change` 双侧同步）

`workspaceId` 取代 `profileId` 作为资料归属入参，覆盖三个引擎方法：

| 方法 | 变更 |
|---|---|
| `doc.ingest` | `profileId` → `workspaceId`；落库同时写 `documents.workspace_id` 与 `profile_id`（后者为兼容镜像） |
| `doc.ingestFolder` | 同上；逐文件结果追加 `qaCount` |
| `doc.list` | 按 `workspace_id = ? OR (workspace_id IS NULL AND profile_id = ?)` 查询，兼容未回填的历史行 |
| `retrieval.search` | `profileId` → `workspaceId` |

同步位置：`src/shared/engine.ts`、`backend/app/ingest/{service,handlers,repository,folder}.py`、`backend/app/retrieval/handlers.py`、`src/main/engine/doc.ts`、`src/main/ipc/doc.ts`、`src/preload/index.ts`、`docs/baseline/contracts.md`。

### 逐文件结果（G-21）

旧实现：多选文件里只要有一份失败，整个调用返回首个错误，已入库的文件结果被丢弃，用户重试会造成重复。

新实现：`doc:ingest` 返回 `{ items: DocIngestItem[] }`，每份文件一条独立结果：

```ts
type DocIngestItem =
  | { path; ok: true; documentId; chunkCount; qaCount; charCount }
  | { path; ok: false; message }
```

部分成功不再整体报失败；`text.invalidateLexicon` 只在至少一份成功时触发。

### 资料区

新建 `components/workspace/DocumentArea.vue`，直接嵌在详情页里：

- 类型选择 + 选择文件 / 导入文件夹
- 导入结果逐行展示（导入中 / 已入库 N 切片 / 失败原因），可清除
- 按 JD / 简历 / 问答材料分组，显示切片数、字数、状态、来源路径
- 预览已入库切片（可滚动）
- 删除前二次确认，文案含将删除的切片数
- 问答材料在类型下拉里 `disabled`，并明确说明「尚未接入出题与评分」，可导入但不影响面试

### 三个决定

1. **删除独立的 `RagPage`，能力并入 `DocumentArea`。** 票要求「原有独立资料页的能力全部在新位置可用，无功能丢失」。保留两份会让「资料归属哪个空间」出现两个事实源——上一票已把 `RagPage` 改成按空间挂载，但它仍是顶层文件；本票把能力搬进详情页后它就成了重复实现。

2. **`doc.list` 用归属回退查询，而不是一次性回填。** 历史行 `workspace_id` 为空、只有 `profile_id`。回填需要新迁移；本票用 `workspace_id = ? OR (workspace_id IS NULL AND profile_id = ?)` 让新旧都能读到，把回填留给真正需要时再做。Ticket 23 的删除检查用的是同一条判定，两处一致。

3. **失败记录也写归属。** `mark_failed` 原先只写 `profile_id`，导致解析失败的文件在工作区列表里看不到。现在同样写 `workspace_id`，失败项在资料区可见并显示原因——这正是「部分成功可见」的另一半。

### 新增测试

| 文件 | 内容 |
|---|---|
| `tests/unit/document-area.test.ts` | 分组、四态、逐文件结果（成功+失败并列）、运行中计数 |
| `backend/tests/test_handlers.py` | 落库归属、未知工作区 NOT_FOUND、跨工作区隔离、失败记录归属 |

后端测试从 409 增至 413，前端从 298 增至 306。