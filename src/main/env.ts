/**
 * 开发期判定。
 *
 * 为什么不能直接用 @electron-toolkit/utils 的 is.dev：
 *   它的实现是 `dev: !app.isPackaged`。
 *   而本项目的 npm run dev 通过 ELECTRON_EXEC_PATH 启动
 *   .dev-app/mirrora.app/Contents/MacOS/mirrora —— 一个完整的 .app bundle。
 *   在 Electron 看来那就是"已打包"，于是 app.isPackaged === true，
 *   is.dev === false。
 *
 *   后果（实测）：
 *     ① 窗口走 loadFile(../renderer/index.html) 而不是 dev server）→ 页面空白
 *     ② engine/client 走 PyInstaller 分支 → 找不到 mirrora-engine，引擎起不来
 *     ③ 渲染层 console-message 转发不生效 → 排查时看不到任何日志
 *
 * 正确判据：有没有 VITE dev server 的 URL。
 *   有 → 开发期（electron-vite 注入 ELECTRON_RENDERER_URL）
 *   无 → 打包后
 */
import { app } from 'electron'

export const IS_DEV: boolean = !!process.env['ELECTRON_RENDERER_URL'] || !app.isPackaged

/** 打包产物路径（PyInstaller）。开发期返回 null。 */
export const PACKAGED_ENGINE: string | null = process.env['MIRRORA_ENGINE_PATH'] ?? null
