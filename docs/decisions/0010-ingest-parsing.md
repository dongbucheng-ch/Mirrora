# ADR-0010 · 文档入库：解析、切片与事务边界

- 状态：已采纳
- 日期：2026-11-30
- 代码：`backend/app/ingest/{parser,chunker,service,repository}.py`、`src/main/ipc/doc.ts`

## 决策

### D1 解析器按扩展名分派，失败不静默

支持 txt / md / pdf / docx。空文本不等于成功：可能是扫描件、纯图片 PDF、加密后
只渲染不提取，必须向上报「无有效文本」。新增格式须同步 `SUPPORTED_SUFFIXES`
与解析分支（测试断言两者一致）。

TXT/MD 优先 UTF-8，回退 GBK（国内简历与历史文档常见）。

PDF 单页解析失败（异常字体/损坏对象）不影响其它页；加密、损坏、改后缀非 PDF
都会落到统一失败路径。DOCX 按 body 原始顺序遍历段落与表格，避免分别拼接后错序；
表格摊平为「每行一行，单元格用 ` | ` 分隔」，整行空跳过。

### D2 切片：段落 → 句子 → 贪心装箱 + Overlap

- 段落边界：连续两个以上换行；
- 句子边界：中文 `。！？；`；英文 `.!?` 仅在后面有空白时切，避免误切 `3.5` / `example.com`；
- 装箱超过长度限制时先保存，新 chunk 取上一 chunk 末尾作为上下文（Overlap），
  unit 过长时自动缩小 overlap；
- 最后一个 chunk 不触发溢出，需单独提交。

### D3 归一化在解析层完成

见 ADR-0008 D8（兼容字符折叠）。不能用 `text.strip()`：会把 `"  缩进"` 变成
`"缩进"`，破坏 Markdown 代码块与列表层级。

### D4 慢操作在事务外，写库在事务内

解析与切片（慢）在事务外；写库（快）在事务内。失败时 `_record_failure` 记录状态。
事务显式 `BEGIN` / `COMMIT`（`isolation_level=None`）。

### D5 `doc:ingest` 串行处理

并发入库会让同一 profile 的 chunks 交错写库，且进度事件无法区分属于哪个文件。
契约 `req.paths` 是数组，引擎方法一次只吃一个 path，由 Node 侧串行循环。

契约返回 `{ jobIds }`，用 `documentId` 充当 `jobId`（同步执行，无独立任务队列）。

## 后果

- 入库是长任务，Node 侧用 `LONG_TIMEOUT_MS`（300 s）。
- `qa` 类型解析未实现，见 `docs/issues/0004`。
