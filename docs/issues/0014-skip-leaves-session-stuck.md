# 0014 · `SKIP` 把会话推进到 `scoring` 后无人能推出来

- 严重度：中
- 状态：待修
- 证据：`src/main/interview/machine.ts:211-226`（SKIP 转移）、`src/main/ipc/interview.ts:172-180`

## 现象

`SKIP` 的转移是：

```ts
return {
  next: { ...snapshot, turns, state: 'scoring' },
  effects: [{ kind: 'stopListen' }]
}
```

`stopListen` 是空实现（`src/main/interview/runner.ts` 里直接 return），所以这次转移**不产生任何后续动作**。

而 `scoring` 状态下，reducer 只接受 `FOLLOWUP`（`src/main/interview/machine.ts:157`）与几个无状态守卫的事件（`NEXT_TURN` / `FINISH` / `ABORT` / `ERROR`）。
`FOLLOWUP` 的生产者只有 `followupByRule` effect，那是 `commitAnswer` 在规则追问判定命中时产出的——`SKIP` 走不到那里。

结果：**会话停在 `scoring`，不会自动进入下一题，也不会结束。**

## 影响

- 会话卡死，用户只能手动结束（`FINISH`）或重开。
- 当前渲染层**零调用** `sessionSkip`（全仓 grep 只有 `preload` 与 `ipc` 两处定义），所以这是一个**尚未暴露的缺陷**——UI 上没有入口。

## 为什么现在记录

Slice 4 删除了 `SCORED` action 和 `afterScore`，`scoring` 状态的生产者从 3 个降到 2 个（`SKIP` 与规则追问）。
原来 `scoring` 至少还有一条"评分完成后由 `SCORED` 推进"的路径，虽然那条路本身是死的。现在 `SKIP` 的终点更明确了。

## 修复方向

二选一：

1. **删除 `SKIP`**：UI 没有入口，IPC 有但无人调用，删掉 action、IPC handler、preload 方法。
2. **修好 `SKIP`**：转移目标改成 `asking` 并产出 `nextTurn`，与 `commitAnswer` 的非追问分支一致。

方向 2 更符合"跳过一题继续下一题"的直觉，但需要 `SKIP` 也处理配额判定（跳过是否计入配额）。
