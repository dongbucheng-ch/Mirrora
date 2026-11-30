# ADR-0014 · 桌面外壳：权限、开发期身份与启动顺序

- 状态：已采纳
- 日期：2026-11-30
- 代码：`src/main/index.ts`、`src/main/env.ts`、`scripts/ensure-dev-app.sh`

## 决策

### D1 `IS_DEV` 不能直接用 `app.isPackaged`

`.dev-app/mirrora.app` 在 Electron 看来是已打包应用，`app.isPackaged === true`。后果：
窗口走 `loadFile` 而非 dev server（页面空白）、引擎走 PyInstaller 分支起不来、
渲染层 console 转发失效。正确判据：`!!process.env['ELECTRON_RENDERER_URL'] || !app.isPackaged`。

`tts.ts` 曾自行定义 `const IS_DEV = !app.isPackaged`，属同类缺陷，见 `docs/issues/0008`。

### D2 主进程音频权限必须显式放行

Electron 默认拒绝 `media` 权限（只放行 clipboard-read 之类），`getUserMedia` 抛
`NotAllowedError`。Info.plist 的 `NSMicrophoneUsageDescription` 只解决系统 TCC，解决不了
Electron 自己的权限门。

`request` 与 `check` 两个 handler 都要设：Chromium 在 `getUserMedia` 与 `enumerateDevices`
/ 预检时分别调用。只设一个会出现「能看到设备列表但录不了音」。热允许的权限严格限定为 `media`。

开发期 bundle id 为 `com.dongbucheng.mirrora.dev`；`ensure-dev-app.sh` 重建 bundle 时签名
变化，TCC 记录可能失效，用户会看到系统重新询问，这是正常行为。

### D3 macOS 启动时主动申请麦克风

`getUserMedia` 也会触发系统弹窗，但那时用户已经点了「按住说话」，弹窗打断交互。启动时问一次。
仅 macOS 有 `systemPreferences.askForMediaAccess`。

### D4 启动预热与自检

启动时预热 ASR 与 TTS（模型加载数秒；失败尽早暴露），失败不阻断启动——界面禁用 PTT 并显示原因。
`ping → db.migrate` 见 ADR-0011 D8。

### D5 开发期 console 转发走 preload 通道

Electron 44 把 `webContents.on('console-message')` 参数改为单个 event 对象，旧签名拿不到
message 且静默失效。改用 preload 注入的 `window.api.__engineLog`（渲染层 console 在
electron-vite 终端里看不到，没有这条通道只能靠猜）。

### D6 开发期 Dock 图标

`npm run dev` 跑的是 node_modules 里的 Electron 官方二进制，`CFBundleName=Electron`、
`IconFile=electron.icns`，只在 electron-builder 打包时才读项目图标。dev 模式下运行时改图标
（`app.dock.setIcon`）。**只能改图标，改不了名字**（CFBundleName 是二进制自带的）。

`app.setAppUserModelId` 与 `electron-builder.yml` 的 `appId` 保持一致，否则 Windows 通知/任务栏分组错乱。

### D7 子进程退出清理

退出前必须收掉 Python 与语音子进程，否则留僵尸。引擎给 1 s 体面退出再强杀。

## 后果

- 见 `docs/issues/0008`、`docs/issues/0002`（硬编码路径）。
