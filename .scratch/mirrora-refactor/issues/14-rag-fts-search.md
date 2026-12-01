# 14: 本地 FTS5 索引与两路检索

**What to build:** 提问与评分能按关键词检索到原文并保留来源路径；中文分词命中、标题命中优先。

**Blocked by:** 13 Markdown 解析与结构化切片

**Status:** done (2026-12-01)

- [x] FTS5 虚表与索引元数据表建立，旧切片标记待重建
- [x] jieba 预分词写入，与原文同一事务同步
- [x] 两路召回 + 融合，返回可追溯来源字段
- [x] 特殊字符（`C++`、`.NET`、`3.5`）不报错
- [x] 标题权重影响排序；打包产物 FTS5 自检失败即报错

**SPEC:** D-04、D-45～D-49、T1–T5、Q8、Q17；ADR-0025
**非目标:** 不引入向量检索或外部 RAG；不做知识图谱；题库只读
**验证:** `cd backend && ../.venv/bin/python -m pytest -q tests/test_rag_fts.py`；`npm run check:engine-contract`
**回滚:** `git revert`；索引虚表可整体删除重建，旧检索路径仍可用
**规模:** 2d，约 12 文件
