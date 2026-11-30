# 0008 · `tts.ts` 自定 `IS_DEV` 判据错误

- 严重度：高
- 状态：待修
- 证据：`src/main/voice/tts.ts:30`、`src/main/env.ts:22`

## 现象

`env.ts` 明确记录：`.dev-app/mirrora.app` 在 Electron 看来是已打包应用，`app.isPackaged`
为 `true`，故不能用它判断开发期，正确判据是 `!!process.env['ELECTRON_RENDERER_URL'] || !app.isPackaged`。

但 `tts.ts:30` 自行定义：

```ts
const IS_DEV = !app.isPackaged
```

`ttsScriptPath()`（`:51`）在其为 false 时优先找 `process.resourcesPath/tts-local/main.py`。
开发期该路径下没有资源（真实路径在仓库 `resources/`），于是回退到向上查找——目前能工作，
但依赖了「先找错、再兜底」的路径。

## 影响

非崩溃性，但与 `env.ts` 的结论直接冲突，且是「注释写着正确做法、代码另写一套」的典型案例。
`asr.ts` 已正确复用 `IS_DEV`（`:30`），两个语音模块判据不一致。

## 修复方向

改为 `import { IS_DEV } from '../env'`，删除本地定义。
