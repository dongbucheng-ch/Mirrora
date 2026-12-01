# 0019 · 两路检索是同一条路跑两遍，RRF 融合没有发生

- 严重度：中
- 状态：待修
- 证据：`backend/app/retrieval/service.py:29-31`

## 现象

`search_chunks` 声称做「多路召回 + RRF 融合」，实际两次调用参数完全相同：

```python
route_a = fts_rank(conn, profile_id=profile_id, query=query, limit=top_k)
route_b = fts_rank(conn, profile_id=profile_id, query=query, limit=top_k)
fused = fuse([route_a, route_b])[:top_k]
```

本机实测 `route_a == route_b` 为 True。`fuse` 把同一份名次累加两次，每条 chunk 的 RRF 分数正好翻倍：

```
fused（重复累加）: chunk:1 -> 0.032787   chunk:2 -> 0.032258
单路（正确）:      chunk:1 -> 0.016393   chunk:2 -> 0.016129
```

排序不变，但分数是虚的。

## 违反的裁定

ADR-0025 决策 4 要求：Route A 走标题/heading，Route B 走 body/code，RRF `k=60` 融合。当前两条路都是全文检索，**融合没有发生**，标题权重（决策 3 的 `title=3.0`）也没有独立生效。

## 影响

- 检索质量：ADR-0025 的标题优先排序实际未实现，标题命中的 chunk 与正文命中同等对待。
- 可观测性：日志/调试里看到的 RRF 分数不是真实融合分数，调权重时会被误导。
- 尚无功能依赖「两路必须不同」，所以没有用户可见的报错，属于静默降级。

## 修复方向

1. `fts_rank` 增加列范围参数：Route A 只查 `title`/`heading_path` 列，Route B 只查 `body`/`code` 列。
2. 两路各自 `limit=top_k`，再用 `fuse` 融合。
3. 补一条测试：构造「标题命中但正文不命中」的语料，断言 Route A 有结果、Route B 无结果，且融合后该 chunk 排第一。

## 关联

- ADR-0025 决策 3/4
- 记录：`docs/records/qa-material-design.md` §1.3 D-1
