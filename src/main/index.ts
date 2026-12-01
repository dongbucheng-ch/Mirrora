import { app, shell, BrowserWindow, ipcMain, systemPreferences } from 'electron'
import { join } from 'path'
import { electronApp, optimizer } from '@electron-toolkit/utils'
import { IS_DEV } from './env'
import icon from '../../resources/icon.png?asset'
import { registerEngineIpc } from './ipc/engine'
import { registerDocIpc } from './ipc/doc'
import { registerDialogIpc } from './ipc/dialog'
import { registerInterviewIpc } from './ipc/interview'
import { registerLlmIpc } from './ipc/llm'
import { registerVoiceIpc } from './ipc/voice'
import { registerWorkspaceIpc } from './ipc/workspace'
import { registerReportIpc } from './ipc/report'
import { flushPersistence, markAllInterrupted } from './interview/runner'
import { normalizeStrandedSessions } from './interview/normalize'
import * as asr from './voice/asr'
import * as tts from './voice/tts'
import * as engine from './engine/client'
import { dbPath } from './engine/paths'

let mainWindow: BrowserWindow | null = null

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1120,
    height: 800,
    minWidth: 760,
    minHeight: 580,
    show: false,
    titleBarStyle: process.platform === 'darwin' ? 'hidden' : 'default',
    trafficLightPosition: { x: 12, y: 13 },
    autoHideMenuBar: true,
    backgroundColor: '#0c0c0d',
    title: 'mirrora',
    ...(process.platform === 'linux' ? { icon } : {}),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false
    }
  })

  mainWindow.on('ready-to-show', () => {
    mainWindow?.show()
  })

  mainWindow.webContents.setWindowOpenHandler((details) => {
    shell.openExternal(details.url)
    return { action: 'deny' }
  })

  setupMicrophonePermission(mainWindow)

  mainWindow.webContents.session.setPermissionRequestHandler((_wc, permission, callback) => {
    const allowed = permission === 'media' || permission.startsWith('media')
    if (!allowed) {
      console.warn('[permission] 拒绝', permission)
    }
    callback(allowed)
  })

  mainWindow.webContents.session.setPermissionCheckHandler(
    (_wc, permission) => permission === 'media' || permission.startsWith('media')
  )

  if (IS_DEV) {
    mainWindow.webContents.on('did-finish-load', () => {
      void mainWindow?.webContents.executeJavaScript(
        `(function(){
           if (window.__consoleHooked) return; window.__consoleHooked = true;
           var orig = console.log;
           console.log = function(){
             try {
               if (window.api && window.api.__engineLog) {
                 window.api.__engineLog(Array.prototype.map.call(arguments, function(a){
                   try { return typeof a === 'object' ? JSON.stringify(a) : String(a) }
                   catch(e){ return String(a) }
                 }).join(' '));
               }
             } catch(e) {}
             orig.apply(console, arguments);
           };
         })();`
      )
    })

    mainWindow.webContents.on('did-fail-load', (_e, code, desc, url) => {
      console.error('[main] 渲染层加载失败', code, desc, url)
    })
  }

  const startView = process.env['MIRRORA_START_VIEW']

  if (IS_DEV && process.env['ELECTRON_RENDERER_URL']) {
    const baseUrl = process.env['ELECTRON_RENDERER_URL']
    const target = startView ? `${baseUrl}?view=${startView}` : baseUrl
    void mainWindow.loadURL(target)
  } else {
    void mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }

  mainWindow.on('closed', () => {
    mainWindow = null
  })
}

function isFilled(win: BrowserWindow): boolean {
  return process.platform === 'darwin' ? win.isSimpleFullScreen() : win.isFullScreen()
}

function setFilled(win: BrowserWindow, on: boolean): void {
  if (process.platform === 'darwin') {
    win.setSimpleFullScreen(on)
  } else {
    win.setFullScreen(on)
  }
}

function setupMicrophonePermission(win: BrowserWindow): void {
  const ses = win.webContents.session

  ses.setPermissionRequestHandler((_wc, permission, callback) => {
    const allowed = permission === 'media' || permission.startsWith('media')
    if (!allowed) console.warn('[permission] 拒绝', permission)
    callback(allowed)
  })

  ses.setPermissionCheckHandler(
    (_wc, permission) => permission === 'media' || permission.startsWith('media')
  )
}

function registerWindowIpc(): void {
  ipcMain.handle('window:fillScreen', (e, on: boolean) => {
    const win = BrowserWindow.fromWebContents(e.sender)
    if (!win) return { ok: false, on: false }
    try {
      setFilled(win, on)
      return { ok: true, on: isFilled(win) }
    } catch (err) {
      console.error('[window:fillScreen]', err)
      return { ok: false, on: isFilled(win) }
    }
  })

  ipcMain.handle('window:getFillScreen', (e) => {
    const win = BrowserWindow.fromWebContents(e.sender)
    return { on: win ? isFilled(win) : false }
  })
}

function setDevDockIcon(): void {
  if (process.platform !== 'darwin' || app.isPackaged) return

  const iconPath = join(__dirname, '../../resources/icon.png')
  try {
    app.dock?.setIcon(iconPath)
  } catch (err) {
    console.warn('[main] Dock 图标设置失败：', err)
  }
}

app.whenReady().then(() => {
  electronApp.setAppUserModelId('com.dongbucheng.mirrora')

  setDevDockIcon()

  app.on('browser-window-created', (_, window) => {
    optimizer.watchWindowShortcuts(window)

    const notify = (): void => {
      window.webContents.send('window:fillScreenChanged', isFilled(window))
    }
    window.on('enter-full-screen', notify)
    window.on('leave-full-screen', notify)
    if (process.platform === 'darwin') {
      window.on('resize', () => {
        setTimeout(notify, 80)
      })
    }
  })

  ipcMain.on('debug:rendererLog', (_e, line: string) => {
    console.log('[renderer]', line)
  })

  if (process.platform === 'darwin') {
    const status = systemPreferences.getMediaAccessStatus('microphone')
    console.log('[permission] 麦克风状态:', status)
    if (status !== 'granted') {
      void systemPreferences.askForMediaAccess('microphone').then((ok) => {
        console.log('[permission] 麦克风授权:', ok ? '已允许' : '被拒绝')
      })
    }
  }

  if (process.platform === 'darwin') {
    const status = systemPreferences.getMediaAccessStatus('microphone')
    console.log('[permission] 麦克风状态:', status)
    if (status === 'not-determined') {
      void systemPreferences.askForMediaAccess('microphone').then((ok) => {
        console.log('[permission] 麦克风授权:', ok ? '已允许' : '被拒绝')
      })
    } else if (status === 'denied') {
      console.warn(
        '[permission] 麦克风被系统拒绝。请到 系统设置 → 隐私与安全性 → 麦克风 里勾选 mirrora'
      )
    }
  }

  registerWindowIpc()

  registerEngineIpc()
  registerDocIpc()
  registerDialogIpc()
  registerInterviewIpc()
  registerLlmIpc()
  registerVoiceIpc()
  registerWorkspaceIpc()
  registerReportIpc()
  createWindow()

  if (process.env['MIRRORA_PROBE_SCRIPT']) {
    const w = BrowserWindow.getAllWindows()[0]
    if (w) {
      w.webContents.on('did-finish-load', () => {
        setTimeout(() => {
          void w.webContents
            .executeJavaScript(process.env['MIRRORA_PROBE_SCRIPT'] as string)
            .then((r) => console.log('[__v]', r))
            .catch((e) => console.log('[__v] err', String(e)))
        }, 2600)
      })
    }
  }

  void (async () => {
    try {
      await asr.start('zh_CN', {
        onPhase: (phase, msg) => console.log('[asr] phase:', phase, msg ?? ''),
        onError: (m) => console.error('[asr] error:', m)
      })
      console.log('[asr] 预热完成')
    } catch (err) {
      console.error('[asr] 预热失败:', (err as Error).message)
    }
  })()

  void (async () => {
    try {
      await tts.start({
        onPhase: (phase, msg) => console.log('[tts] phase:', phase, msg ?? ''),
        onError: (m) => console.error('[tts] error:', m)
      })
      console.log('[tts] 预热完成 engine=' + (tts.engineName() ?? '?'))
      tts.prime()
    } catch (err) {
      console.error('[tts] 预热失败:', (err as Error).message)
    }
  })()

  void (async () => {
    try {
      await engine.call('ping', {})
      const { userVersion } = await engine.call('db.migrate', { dbPath: dbPath() })
      console.log(`[main] engine 就绪，schema v${userVersion}`)

      await normalizeStrandedSessions()

      const mismatch = await engine.verifyContract()
      if (mismatch) {
        console.error(
          '[main] 引擎契约不一致！\n' +
            `  TS 声明但 Python 未注册：${mismatch.onlyInTs.join(', ') || '（无）'}\n` +
            `  Python 注册但 TS 未声明：${mismatch.onlyInPython.join(', ') || '（无）'}\n` +
            '  修改 src/shared/engine.ts 的 ENGINE_METHODS 或 backend 的 @method 注册'
        )
      } else {
        console.log('[main] 引擎契约一致')
      }
    } catch (err) {
      console.warn('[main] engine 不可用：', (err as Error).message)
    }
  })()

  app.on('activate', function () {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

let quitting = false

app.on('before-quit', (event) => {
  if (quitting) return
  event.preventDefault()
  quitting = true

  void (async () => {
    try {
      markAllInterrupted()
      await flushPersistence()
    } catch (err) {
      console.warn('[main] 退出前保存会话失败', (err as Error).message)
    }
    tts.shutdown()
    asr.shutdown()
    await engine.stop()
    app.quit()
  })()
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})
