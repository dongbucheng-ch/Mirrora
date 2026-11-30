# 0013 · `preload/index.d.ts` 手工维护，与实现无类型绑定

- 严重度：中
- 状态：已修（2026-12-01）
- 证据：修复前 `src/preload/index.d.ts`（166 行手写镜像）

## 现象

`src/preload/index.ts` 是真正的实现：一个 `api` 对象，通过 `contextBridge.exposeInMainWorld('api', api)` 暴露。
`src/preload/index.d.ts` 是它的**手写镜像**，重复声明：

- `RendererApi` 接口（逐方法手写签名，166 行）
- `PublicLlmConfig` / `LlmConfigInput` / `SessionEventPayload`
- `declare global { interface Window { api: RendererApi } }`

两者没有任何类型绑定——改 `index.ts` 的方法签名不会让 `index.d.ts` 报错。Slice 3 已让它从
`src/shared/engine.ts` 导入契约类型，但 `RendererApi` 本身仍是手写的第二份真相。

## 修复记录（2026-12-01）

采用**推导**方案：类型从实现对象反推，不再手写。

| 文件 | 变化 |
|---|---|
| `src/preload/index.ts` | `const api = {` → `export const api = {` |
| `src/preload/index.d.ts` | **删除**（166 行） |
| `src/preload/global.d.ts` | **新增 11 行** |

`global.d.ts` 全文：

```ts
import type { ElectronAPI } from '@electron-toolkit/preload'
import type { api } from './index'

export type RendererApi = typeof api

declare global {
  interface Window {
    electron: ElectronAPI
    api: RendererApi
  }
}
```

`tsconfig.web.json` 的 `include` 是 `src/preload/*.d.ts`，`global.d.ts` 命中，渲染层照旧拿到 `window.api` 的类型。

### 为什么是 `global.d.ts` 而不是保留 `index.d.ts`

同目录下 `.d.ts` 会遮蔽同名 `.ts`：若保留 `index.d.ts` 并写 `import type { api } from './index'`，
TypeScript 会解析到 `index.d.ts` 自身，形成自引用。改名后 `./index` 明确指向实现。

### 门禁自测

在 `SessionsPage.vue` 顶部临时插入 `window.api.nonExistentMethod`：

```
error TS2339: Property 'nonExistentMethod' does not exist on type
'{ setFillScreen(...): ...; ... 43 more ...; settingsTestKey(...): ... }'
```

类型推导生效——错误信息里列出了实现对象的真实方法集。移除探针后恢复通过。

| 项 | 结果 |
|---|---|
| `npm run typecheck`（node + web + test） | 0 error |
| `npm run lint` | 0 error / 7 warning |
| `npm test` | 35 通过 |
| `npm run build` | exit 0 |

### 顺带消除的重复

`PublicLlmConfig`、`LlmConfigInput`、`SessionEventPayload` 此前在 `index.ts` 与 `index.d.ts` 各有一份。
删除 `index.d.ts` 后只剩 `index.ts` 一份，且 `RendererApi` 通过 `typeof api` 自动引用它们。

### 仍未覆盖

`preload/index.ts` 里的 `// @ts-ignore (define in dts)` 两处在非隔离模式下继续存在，
它们指向的正是 `global.d.ts` 里的全局声明，现在与推导类型一致。
