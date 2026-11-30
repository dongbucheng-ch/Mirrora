# 0015 · `decideFollowup` 的 `score` 参数永远为 `null`，两条规则不可达

- 严重度：低
- 状态：待修
- 证据：`src/main/interview/planner.ts:74-140`、`src/main/interview/machine.ts:338-343`

## 现象

```ts
export function decideFollowup(args: {
  turn: Turn
  score: TurnScore | null
  level: FollowupLevel
  consecutiveFollowups: number
}): FollowupDecision
```

函数内部有两条依赖 `score` 的规则：

| 规则 | 条件 | 行为 |
|---|---|---|
| `scoredWell` | `avg >= policy.minScoreToSkipFollow` | 不追问 |
| `lowScore` | `0 < avg < 2.5` | 追问 |

但唯一调用方 `decideWithoutScore` 固定传 `score: null`：

```ts
const decision = decideFollowup({
  turn,
  score: null,
  ...
})
```

因此 `avg` 恒为 `null`，这两条规则**永远不会命中**。

## 影响

- 函数签名暗示"评分会影响追问"，实际不会。
- `FOLLOWUP_POLICY` 里的 `minScoreToSkipFollow`（`gentle: 0` / `standard: 3.5` / `pressure: 5.0`）是死配置。
- 读者会以为调 `scoreOneTurn` 就能让追问更聪明，实际评分结果是旁路写入 `snapshot.scores`，不回流到决策。

## 为什么 Slice 4 没删它

Slice 4 的 AD-2 只针对 effect 层的死路径（`kind:'score'` 及其执行链）。
这里删 `score` 参数会改变 `decideFollowup` 的公开签名，影响它的调用方与未来"评分驱动追问"的可能性，属于独立决策。

## 修复方向

二选一：

1. **删掉 `score` 参数与两条规则**，同时删 `minScoreToSkipFollow` 配置。函数变纯结构判定。
2. **保留并接上**：让 `commitAnswer` 在评分已完成时把 `snapshot.scores` 里对应的那一条传进去。
   但当前评分默认关闭，且是 `void` 并发旁路，时序上不保证评分先于决策完成——这条路径本身有问题。
