# 0017 · 错误码两张表之间没有强制映射，`LlmError` 产出表外的码

- 严重度：中
- 状态：待修
- 证据：`src/shared/engine.ts`（6 个）、`src/shared/ipc.ts:1-21`（17 个）、
  `src/main/llm/deepseek.ts:15`（`code: string`）

## 现象

存在两张错误码表：

| 表 | 条目数 | 位置 |
|---|---|---|
| 引擎码 | 6 | `src/shared/engine.ts` ↔ `backend/app/core/errors.py` |
| IPC 码 | 17 | `src/shared/ipc.ts` |

**没有映射层**：所有 `ipc/*.ts` 的 `toResult()` 都是

```ts
code: e.code ?? 'INTERNAL'
```

直接透传。引擎的 6 个码碰巧是 IPC 17 个的子集，所以现在能过。

## 问题 1：`LlmError` 产出 5 个表外的码

```ts
export class LlmError extends Error {
  readonly code: string   // ← 不是 ErrorCode
```

它实际产出：`SERVER_ERROR`、`BAD_REQUEST`、`TIMEOUT`、`ABORTED`、`AUTH_FAILED`。
其中**前四个不在** `src/shared/ipc.ts` 的 17 个里。

## 问题 2：`Result` 的类型留了后门

```ts
{ ok: false; code: ErrorCode | string; message: string }
```

那个 `| string` 让 TypeScript 放过了所有未声明的码。**错误码表在类型层面没有约束力。**

## 影响

- 当前**无功能性影响**：渲染层不按 `code` 分支，只显示 `message`。
- 但一旦要做「429 自动重试」「AUTH_FAILED 跳设置页」「NO_API_KEY 拦截」，就必须知道完整码集。
- 现在没有任何机制能回答"到底有哪些码会到达渲染层"。

## 修复方向

1. `LlmError.code` 改为 `ErrorCode`，把缺的 4 个码补进 `src/shared/ipc.ts`
   （或明确降级为 `NETWORK` / `INTERNAL`）。
2. `Result.code` 去掉 `| string`。
3. 写一条覆盖两张表的单元测试：引擎的 6 个码必须全部能在 IPC 表中找到。
4. （可选）`engine.manifest` 之外再加一个 `engine.errorCodes`，把引擎码也纳入自检。

## 与 Slice 5 的关系

`engine.manifest` 只比对**方法名**，不比对码表与签名。
错误码是同一类跨层契约，但当前完全没有守卫。
