# 15: 检索质量评估基线（Golden Corpus）

**What to build:** 检索参数改动前后能跑同一套语料与查询，看到 nDCG/MRR/Recall 是否退化。

**Blocked by:** 14 本地 FTS5 索引与两路检索

**Status:** done (2026-12-01)

- [x] 12 篇人工语料与 30 条查询，覆盖五类查询
- [x] 每条查询标注相关等级 0/1/2
- [x] 按查询输出 nDCG@6、MRR@6、Recall@6 并按类型与总体汇总
- [x] 基线文件与配置文件分离，语料校验和可验证
- [x] 相对基线退化超过 epsilon 时失败，基线不自动覆盖

**SPEC:** Q26、Q34、Q35、Q41、Q47、Q51、Q54、Q58；ADR-0025
**非目标:** 不使用真实用户资料；不设主观绝对阈值；不自动改写基线
**验证:** `cd backend && ../.venv/bin/python -m pytest -q tests/test_rag_eval.py`
**回滚:** `git revert`；评估不参与运行时
**规模:** 1.5d，约 8 文件（语料不计行数）
