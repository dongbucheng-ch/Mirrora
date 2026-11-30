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
    // macOS：隐藏系统标题栏，手动摆红绿灯。
    // 'hidden' 而不是 'hiddenInset' —— 只有前者能精确控制 trafficLightPosition。
    titleBarStyle: process.platform === 'darwin' ? 'hidden' : 'default',
    // 实测对齐参数（像素测量反推）：
    //   macOS 的 trafficLightPosition 指的是【红灯左上角】，不是圆心
    //   VS Code：红灯左边缘 11pt、上边缘 10.3pt、直径 13pt、间距 46pt
    //   三个按钮总宽 = 13*3 + 10*2 = 59pt，右边缘 ≈ 70pt
    trafficLightPosition: { x: 12, y: 13 },
    // 关闭系统圆角以外的默认阴影，纯内容区由 CSS 决定
    autoHideMenuBar: true,
    backgroundColor: '#0c0c0d',
    // 窗口标题：影响 macOS 窗口菜单、Windows 任务栏、以及 Cmd+Tab 切换器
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

  /*
   * 麦克风权限。
   *
   * ── 为什么必须显式处理 ──────────────────────────────────────
   *   Electron 的默认行为：没有设置 setPermissionRequestHandler 时，
   *   主进程只允许少数"安全"权限（如 clipboard-read），
   *   media（麦克风/摄像头）一律拒绝。
   *   所以 getUserMedia() 会抛 NotAllowedError，界面上就是
   *   "无法打开麦克风"。Info.plist 里有 NSMicrophoneUsageDescription
   *   只解决系统 TCC 那一层，解决不了 Electron 自己的权限门。
   *
   * ── 为什么只放行 media，不放行别的 ───────────────────────────
   *   这个应用只需要麦克风。geolocation / notifications / midi 等
   *   一律拒绝 —— 权限面越小越好，将来审计也容易。
   *
   * ── 开发环境为什么还要额外处理 ──────────────────────────────
   *   .dev-app/mirrora.app 的 bundle id 是 com.dongbucheng.mirrora.dev，
   *   系统 TCC 按 bundle id 记授权。scripts/ensure-dev-app.sh 每次重建
   *   那个 bundle 时，签名变了，TCC 记录可能失效 —— 用户会看到系统弹窗
   *   重新询问，这属于正常行为。
   */
  mainWindow.webContents.session.setPermissionRequestHandler((_wc, permission, callback) => {
    // media 在 Electron 里会细分出 audio / video，统一放行 media 及其子项
    const allowed = permission === 'media' || permission.startsWith('media')
    if (!allowed) {
      console.warn('[permission] 拒绝', permission)
    }
    callback(allowed)
  })

  /*
   * setPermissionCheckHandler 是同步版，Chromium 在某些路径上会用它
   * 而不是 request handler（例如 enumerateDevices）。
   * 两个都设才能覆盖全部情况 —— 只设一个的话会出现
   * "能拿到设备列表但无法录音"这种半通不通的状态。
   */
  mainWindow.webContents.session.setPermissionCheckHandler(
    (_wc, permission) => permission === 'media' || permission.startsWith('media')
  )

  // 开发期：把渲染进程的 console 转发到主进程终端。
  //
  // 为什么不用 webContents.on('console-message')：
  //   Electron 44 把该事件的参数改成了单个 event 对象，
  //   旧签名 (event, level, message) 拿不到 message，会静默失效。
  //   这里改用 preload 注入的 window.api.__engineLog（见 preload/index.ts）。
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

  // MIRRORA_START_VIEW 用于开发期直达某个页面（如 MIRRORA_START_VIEW=rag），
  // 省得每次手动点。不影响正常启动。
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

/* ==========================================================
   填充屏幕（不是全屏）

   setFullScreen(true)       → macOS 新建 Space，切走当前桌面，菜单栏消失
   setSimpleFullScreen(true) → 铺满当前显示器，留在原 Space，顶边唤出菜单栏
                               这是"填充"的语义
   其他平台统一用 setFullScreen，行为等价，没有可选项。
   ========================================================== */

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

/**
 * 麦克风权限（Electron 层 + 系统层）。
 *
 * ── 为什么必须显式处理（这是"无法打开麦克风"的根因）──────────
 *   Electron 的默认行为：没有 setPermissionRequestHandler 时，
 *   主进程只放行少数"安全"权限（clipboard-read 之类），
 *   media（麦克风/摄像头）一律拒绝。
 *   所以 getUserMedia 抛 NotAllowedError，界面上就是"无法打开麦克风"。
 *
 *   Info.plist 里的 NSMicrophoneUsageDescription 只解决系统 TCC 那一层，
 *   解决不了 Electron 自己的权限门 —— 两关都得过。
 *
 * ── 为什么 request 和 check 两个 handler 都要设 ──────────────
 *   Chromium 在不同路径上分别调用它们：
 *     request handler → getUserMedia 真正要音频流时
 *     check handler   → enumerateDevices / 预检时
 *   只设 request 的话会出现"能看到设备列表但录不了音"这种半通状态。
 *
 * ── 为什么只放行 media ─────────────────────────────────────
 *   这个应用只需要麦克风。geolocation / midi / notifications 一律拒绝 ——
 *   权限面越小，将来审计越容易。
 *
 * ── 开发环境的特殊情况 ─────────────────────────────────────
 *   .dev-app/mirrora.app 的 bundle id 是 com.dongbucheng.mirrora.dev，
 *   系统 TCC 按 bundle id 记授权。scripts/ensure-dev-app.sh 重建 bundle 时
 *   签名会变，TCC 记录可能失效 —— 用户会看到系统弹窗重新询问，这是正常的。
 */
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

/**
 * 开发期给 Dock 设置项目图标。
 *
 * 为什么需要：`npm run dev` 跑的是 node_modules 里的 Electron 官方二进制，
 * 它的 Info.plist 写死了 CFBundleName=Electron、IconFile=electron.icns。
 * 项目自己的 build/icon.icns 只在 electron-builder 打包时才被读取，
 * 所以 dev 模式下 Dock 显示的是 Electron 默认图标。
 *
 * 注意：**只能改图标，改不了名字**。
 * Dock 里显示的进程名来自 CFBundleName，那是二进制自带的，
 * 除非去改 node_modules/electron/.../Info.plist（会被 npm install 覆盖）。
 */
function setDevDockIcon(): void {
  if (process.platform !== 'darwin' || app.isPackaged) return

  // dev 时 __dirname 是 out/main/，往上两级是项目根
  const iconPath = join(__dirname, '../../resources/icon.png')
  try {
    app.dock?.setIcon(iconPath)
  } catch (err) {
    // 图标缺失不该影响启动
    console.warn('[main] Dock 图标设置失败：', err)
  }
}

app.whenReady().then(() => {
  // 与 electron-builder.yml 的 appId 保持一致，否则 Windows 通知/任务栏分组会错乱
  electronApp.setAppUserModelId('com.dongbucheng.mirrora')

  setDevDockIcon()

  app.on('browser-window-created', (_, window) => {
    optimizer.watchWindowShortcuts(window)

    // 用户可能用系统手势 / 快捷键退出填充，必须回报给渲染层，
    // 否则标题栏图标会和真实状态不一致
    const notify = (): void => {
      window.webContents.send('window:fillScreenChanged', isFilled(window))
    }
    window.on('enter-full-screen', notify)
    window.on('leave-full-screen', notify)
    if (process.platform === 'darwin') {
      // simpleFullScreen 不走 enter/leave-full-screen，只能靠 resize 兜底
      window.on('resize', () => {
        // 用 requestAnimationFrame 之外的微延时，避开 resize 风暴
        setTimeout(notify, 80)
      })
    }
  })

  // 开发期调试通道：渲染层 console.log → 主进程终端
  ipcMain.on('debug:rendererLog', (_e, line: string) => {
    console.log('[renderer]', line)
  })

  /*
   * macOS：申请系统麦克风权限。
   *
   * 为什么要主动问：
   *   getUserMedia 也会触发系统弹窗，但那时用户已经点了"按住说话"，
   *   弹窗盖上来会打断交互，体验很差。
   *   启动时问一次，用户之后按住说话就是顺畅的。
   *
   * 为什么只在 macOS：
   *   Windows/Linux 没有 systemPreferences.askForMediaAccess，
   *   系统级授权在首次 getUserMedia 时自动处理。
   */
  if (process.platform === 'darwin') {
    const status = systemPreferences.getMediaAccessStatus('microphone')
    console.log('[permission] 麦克风状态:', status)
    if (status !== 'granted') {
      void systemPreferences.askForMediaAccess('microphone').then((ok) => {
        console.log('[permission] 麦克风授权:', ok ? '已允许' : '被拒绝')
      })
    }
  }

  /*
   * macOS：启动时先申请一次麦克风授权。
   *
   * 为什么不等到用户按住说话才问：
   *   那时弹窗会盖在正在进行中的交互上，体验很差。
   *   启动时问一次，之后按住说话就是顺畅的。
   *
   * 为什么只在 macOS：
   *   Windows/Linux 没有 systemPreferences.askForMediaAccess，
   *   系统级授权在首次 getUserMedia 时自动处理。
   */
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
  createWindow()

  // __v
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

  /*
   * 启动时预热 ASR。
   *
   * 为什么不等面试页挂载再预热：
   *   ① 模型加载要几秒，等用户按住说话才开始会很卡
   *   ② 预热失败要尽早暴露在终端，而不是等用户操作时才发现
   *   ③ asr-local 是长驻子进程，与页面生命周期无关
   *
   * 失败不阻断启动 —— 界面会禁用 PTT 并显示原因。
   */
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

  /*
   * 启动时预热 TTS。
   *
   * 与 ASR 一样，不为失败重试、不阻断启动 ——
   *   没有 GPT-SoVITS 时降级到 say，两者都没有就静音（
   *   speak() 返回 spoken=false，runner 走 600ms 兜底，麦克风照常解锁）。
   *
   * 为什么也要预热：GPT-SoVITS 首次读权重 1-3 秒，
   * 等出第一题再启动，首题延迟会多出三四秒，体感上像"面试官在卡顿"。
   */
  void (async () => {
    try {
      await tts.start({
        onPhase: (phase, msg) => console.log('[tts] phase:', phase, msg ?? ''),
        onError: (m) => console.error('[tts] error:', m)
      })
      console.log('[tts] 预热完成 engine=' + (tts.engineName() ?? '?'))
      // 把首帧初始化（g2pw 多音字 + BERT 特征）也付掉：
      // 否则第一题要等 20 秒以上才有声音，稳态只要 4 秒。
      tts.prime()
    } catch (err) {
      console.error('[tts] 预热失败:', (err as Error).message)
    }
  })()

  // 启动自检：ping → db.migrate → 就绪
  //
  // 为什么启动时就要 migrate：
  //   引擎的所有方法都假设表已存在（Python 侧不自动建表 ——
  //   那是显式的 db.migrate 职责）。如果不在这里跑，
  //   用户第一次点"上传资料"会得到 no such table: profiles。
  /**
   * 自检顺序不能反：
   *   ping 确认进程活着 → migrate 确认表结构就绪。
   * migrate 失败不该阻塞 UI（用户可以进设置页看错误），
   * 但必须打日志，否则后续所有操作都会莫名失败。
   */
  void (async () => {
    try {
      await engine.call('ping', {})
      const { userVersion } = await engine.call('db.migrate', { dbPath: dbPath() })
      console.log(`[main] engine 就绪，schema v${userVersion}`)
    } catch (err) {
      console.warn('[main] engine 不可用：', (err as Error).message)
    }
  })()

  app.on('activate', function () {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('before-quit', () => {
  asr.shutdown()
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

// 退出前必须收掉 Python 子进程，否则会留僵尸
app.on('before-quit', () => {
  void engine.stop()
})
