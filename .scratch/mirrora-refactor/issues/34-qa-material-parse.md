# 34: 问答材料解析：标题即问题

**What to build:** 导入一份问答材料 Markdown 后，系统能说清楚「这份文件里有几道题、哪几道没写答案、哪几道重复了」，并把没写成标题的文件明确标出来，而不是静默入库。

**Blocked by:** None (can start immediately)

**Status:** done (2026-12-02)

- [x] `kind=qa` 的文档导入时，把最内层标题识别为问题，其下内容识别为该题的答案
- [x] 上级标题视为分类，不计为问题；只统计其后没有任何子标题的最内层标题
- [x] 导入结果回报解析统计：题目数量、空答案数量、重复问题数量
- [x] 空答案与重复问题只计数与告警，不阻断文档入库
- [x] 完全不含标题的文件仍然入库（chunks 照常可检索），但导入结果必须带一条告警说明「未检测到标题，问答可能混装在同一片段」
- [x] 重复判定为归一化后比较：去首尾空白、去内部连续空白、统一小写
- [x] 问题文本剥离常见前缀（`1. `、`问题：`、`Q: `、`问：`）与尾部冒号后再入库
- [x] 非 `kind=qa` 的导入不受影响，统计字段为空或不出现
- [x] `ingest/qa.py` 从 0 字节空文件变为承担该解析的实现，且被 `service.py` 实际调用
- [x] `IngestResult` 的提示字段与 `profile.qaCount`（文档数）语义不再冲突：解析统计用独立字段名，不复用 `qaCount`
- [x] 多题文件与单题文件等价处理，不强制一题一文件

**SPEC:** ADR-0033 决策 1/2、`docs/records/qa-material-design.md` §二/§三、U-UI-16、DG-UI-13
**非目标:** 不改 `evidence.validate`；不改评分 Prompt；不改 `chunksByTurn`；不加数据库列；不改检索；不动前端
**验证:** `cd backend && ../.venv/bin/python -m pytest -q tests/test_qa_parse.py`；`npm run check:engine-contract`；`npm run lint:py`；手工：导入一份无标题的问答文件，导入结果里能看到告警
**回滚:** `git revert` 本片；`qa.py` 回到空文件，导入行为回到「只切 chunks 不解析」
**规模:** 0.5d，约 4 文件

## 完成记录（2026-12-02）

`npm run verify` 退出 0（typecheck / lint / 注释 ratchet / vitest 387 / 契约 30 方法 / build / pytest 覆盖率 86.49% / ruff）。

### `ingest/qa.py` 从 0 字节变成解析器

`parse_qa_markdown(text)` 返回 `QaParseResult`：

| 字段 | 含义 |
|---|---|
| `question_count` | 识别出的题目数 |
| `empty_answer_count` | 标题下没有内容的题数 |
| `duplicate_count` | 归一化后重复的题数 |
| `questions` | 去重后的问题文本 |
| `warnings` | 给用户看的告警 |

规则：最内层标题才是问题（其下有同级或更高级标题的都算分类）；代码块里的 `#` 不算标题；问题文本剥离 `1. `、`问题：`、`Q: `、`问：` 前缀与尾部冒号。

### 探针输出

```
questions: 3 | empty: 0 | dup: 1
warnings: ['1 道题重复']
list: ['缓存击穿怎么办？', '缓存穿透怎么办？']
no heading -> 0 ['未检测到标题，问答可能混装在同一片段']
```

### 字段命名避开了 qaCount 冲突

票面要求解析统计不复用 `qaCount`。新增的是 `questionCount` / `emptyAnswerCount` / `duplicateCount` / `warnings`，`qaCount` 保持原义（问答对数量，当前恒 0），`profile.qaCount`（文档数）也没动。

### 新增测试

`backend/tests/test_qa_parse.py`，9 项：叶子标题、父标题不算问题、空答案计数、重复计数、无标题告警、代码块内标题忽略、前缀剥离、空文件、单题文件。

