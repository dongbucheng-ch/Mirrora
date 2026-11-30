# 0008 · `tts.ts` 自定 `IS_DEV` 判据错误

- 严重度：高
- 状态：已修（2026-12-01）
- 证据：修复前 `src/main/voice/tts.ts:6` 的 `const IS_DEV = !app.isPackaged`；现为 `src/main/voice/tts.ts:6` 的 `import { IS_DEV } from '../env'`

## 现象

`env.ts` 明确记录：`.dev-app/mirrora.app` 在 Electron 看来是已打包应用，`app.isPackaged`
为 `true`，故不能用它判断开发期，正确判据是 `!!process.env['ELECTRON_RENDERER_URL'] || !app.isPackaged`。

但 `src/main/voice/tts.ts:6` 自行定义：

```ts
const IS_DEV = !app.isPackaged
```

`ttsScriptPath()`（`src/main/voice/tts.ts:22`）在其为 false 时优先找 `process.resourcesPath/tts-local/main.py`。
开发期该路径下没有资源（真实路径在仓库 `resources/`），于是回退到向上查找——目前能工作，
但依赖了「先找错、再兜底」的路径。

## 影响

非崩溃性，但与 `env.ts` 的结论直接冲突，且是「注释写着正确做法、代码另写一套」的典型案例。
`src/main/voice/asr.ts:5` 已正确 `import { IS_DEV } from '../env'`，两个语音模块判据不一致。

## 修复方向

改为 `import { IS_DEV } from '../env'`，删除本地定义。

## 修复记录（2026-12-01）

删除 `src/main/voice/tts.ts` 第 6 行的本地定义：

```ts
const IS_DEV = !app.isPackaged
```

改为：

```ts
import { IS_DEV } from '../env'
```

`env.ts` 不 import `voice/` 下任何模块，无循环依赖。
`app` 仍被 `ttsScriptPath()` 与引擎路径查找使用，导入保留。

验证：`npm run typecheck` 0 error、`npm run lint` 0 error、`npm test` 34 通过。
