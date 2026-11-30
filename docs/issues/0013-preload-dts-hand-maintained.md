# 0013 · `preload/index.d.ts` 手工维护，与实现无类型绑定

- 严重度：中
- 状态：待修（Slice 3 的已知折中）
- 证据：`src/preload/index.d.ts`（190 行）、`src/preload/index.ts`（约 330 行）

## 现象

`preload/index.ts` 是真正的实现，通过 `contextBridge.exposeInMainWorld('api', api)` 暴露 47 个方法。
`preload/index.d.ts` 是它的**手写镜像**：重复声明 `RendererApi` 接口与 `Window.api` 全局。

两者没有任何类型绑定——`index.d.ts` 里的 `RendererApi` 不是从 `index.ts` 的 `api` 对象推导出来的。
改 `index.ts` 的方法签名不会让 `index.d.ts` 报错。

## 为什么 Slice 3 没删它

`tsconfig.web.json` 的 `include` 含 `src/preload/*.d.ts`。渲染层正是通过它拿到 `window.api` 的类型。
仓库里没有生成器，删掉等于让渲染层立刻失去 `window.api` 的全部类型。

Slice 3 做的是折中：保留文件，但让它从 `src/shared/engine.ts` 导入契约类型
（`DocumentMeta` / `ProfileSummary` / `DocProgressEvent` / `DocKind`），
不再自己声明第二份。`RendererApi` 接口本身仍是手写的。

这是对 AD-1「`preload/index.d.ts` 要么生成，要么删除」的**已知偏离**。

## 修复方向

二选一：

1. **生成**：从 `index.ts` 的 `api` 对象用 `typeof` 推导类型，生成或直接导出。
   最省事的做法是不再需要 `.d.ts`：把 `RendererApi` 写成
   `export type RendererApi = typeof api`，由 `index.ts` 自己导出，
   渲染层通过 `tsconfig` 的 `paths` 或 `declare global` 拿到。
2. **删除**：若渲染层能通过其他路径获得类型（例如把 `api` 定义抽到 `src/shared/api.ts` 并两侧导入），
   则删掉 `.d.ts` 与相应的 `include` 条目。

方案 1 更安全：不改变渲染层的类型获取方式，只把「手写镜像」换成「从实现推导」。

## 顺带记录

同一类问题在 `src/shared/engine.ts` 里已解决：`EngineMethods` 是手写的方法表，
但配套的 `method_manifest()` 启动自检从未被调用（issue 0006）。两者合起来说明：
**这个项目的跨层契约缺少「实现即真相」的机制**，全靠人手同步。
