# 0001 · `asr.start()` 二次调用会覆盖中继回调

- 严重度：高
- 状态：已修（2026-12-01）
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

## 修复记录（2026-12-01）

删除 `src/main/voice/asr.ts` 中 `start()` 内的第二处赋值：

```ts
events = evts
```

保留开头那一处合并：

```ts
events = { ...events, ...evts }
```

`child` 已存在时函数在合并后立即 return，因此回调只增不减；`child` 为空时也不再被覆盖回单次调用的 `evts`。

### 回归测试

新增 `tests/unit/asr-events-merge.test.ts`：

1. 把 `MIRRORA_ASR_PATH` 指向不存在的路径，`start({ onPhase })` 失败——此时 `events` 里已合并进 `onPhase`。
2. 把 `MIRRORA_ASR_PATH` 指向一个假协议脚本，`start({ onTranscript })` 成功。
3. 断言 `onPhase` 收到 `ready`、`onTranscript` 收到转写文本。

**双向验证**：临时把 `events = evts` 加回去，该测试立即失败（`onPhase` 未被调用）；
删除后再跑，恢复通过。

| 项 | 结果 |
|---|---|
| `npm test` | 35 通过（原 34 + 本测试 1） |
| `npm run lint` | 0 error |
| `npm run typecheck` | 0 error |
