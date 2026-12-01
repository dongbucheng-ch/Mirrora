# 0020 · `chunksByTurn` 丢掉 `kind`，`qaHit` 永远算不出来

- 严重度：中
- 状态：**已修**（2026-12-02，Ticket 35）
- 证据：`src/main/interview/runner.ts:554-557`、`src/main/interview/scorer.ts:42-44`

## 现象

会话运行期把每题的检索片段存进内存，但只保留 `id` 与 `text`：

```ts
state.chunksByTurn.set(
  built.turn.id,
  built.chunks.slice(0, 6).map((c) => ({ id: c.id, text: c.text }))
)
```

而判定「本题是否命中题库」的函数读的是 `kind`：

```ts
function hasQaChunk(baseline: ScoreBaseline): boolean {
  return baseline.baseChunks.some((c) => (c as { kind?: string }).kind === 'qa')
}
```

`kind` 在存入时已被丢弃，读出来恒为 `undefined`，`hasQaChunk` 恒返回 false。

## 影响

- `TurnScore.qaHit` 恒 false，即使该题的 `baseChunks` 确实包含 qa 片段。
- ADR-0031 的 `qaCoverage = 有 qaHit 的主问题数 / 已完成主问题数` 因此恒为 0 或 N/A。
- 该 bug 被上游问题掩盖：`computeCoverage` 目前没有任何调用方（G-03 / Ticket 33），所以报告里还看不到错误数值。

## 修复方向

`map` 时保留 `kind`：

```ts
.map((c) => ({ id: c.id, kind: c.kind, text: c.text }))
```

同时把 `ScoreBaseline.baseChunks` 与 `evidence.validate` 的 `baseChunks` 契约类型从 `{id, text}` 扩为 `{id, kind?, text}`，否则 `(c as { kind?: string })` 这种绕过类型的写法会一直留着。

## 修复

`chunksByTurn` 与 `evidence.validate` 的 `baseChunks` 现在都携带 `kind`，`hasQaChunk` 能真正读到 `kind='qa'`。同一批改动里 `qaByTurn`／`matchQa` 整套死接口一并删除，评分基准改为直接读检索到的 qa 片段。

## 关联

- ADR-0031 QA coverage 口径
- 记录：`docs/records/qa-material-design.md` §1.2 B-2
- 依赖：修好后仍需 Ticket 33 才能让覆盖统计进入报告
