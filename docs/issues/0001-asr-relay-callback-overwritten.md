# 0001 · `asr.start()` 二次调用会覆盖中继回调

- 严重度：高
- 状态：待修
- 证据：`src/main/voice/asr.ts:61`（合并）、`:69`（覆盖）

## 现象

`start()` 先把回调合并进模块级 `events`：

```ts
events = { ...events, ...evts }
if (child) return
```

`child` 为空时继续执行，第 69 行又把 `events` 赋回 `evts`：

```ts
events = evts
```

启动预热（`src/main/index.ts:232`）只传 `onPhase`/`onError`；`src/main/ipc/voice.ts:41`、`:46`、`:66`
随后用包含 `onTranscript` 的完整 `asrRelay` 再调一次 `start()`。

- 若此时 `child` 已存在：第 191 行不执行，回调保留 → 正常。
- 若预热仍在进行（`child` 已赋值但 `ready` 未到，spawn 之后、ready 等待返回之前）：
  第二次调用不早退，第 191 行把 `events` 覆盖成仅含 `onPhase`/`onError` 的对象 →
  `onTranscript` 永久丢失，**实时字幕不再上屏**。

## 影响

与删除前（`7f4654c`）该处注释自述的「合并而不是覆盖，覆盖写会让字幕永远收不到」直接矛盾。
注释描述的正确行为只在不触发重入时成立。

## 修复方向

删除第 191 行的 `events = evts`；`start()` 成功后仍应将本次 `evts` 合并进已有 `events`。
补一条重入测试：先 `start({onPhase})` 不 await，再 `start({onTranscript})`，断言两者都在。
