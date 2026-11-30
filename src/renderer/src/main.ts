import './styles/theme.css'
import './styles/controls.css'

import { createApp } from 'vue'
import App from './App.vue'

const app = createApp(App)

/**
 * 全局错误兜底。
 *
 * 为什么在有了 ErrorBoundary 之后还需要它：
 *   边界只能捕获「它的子孙组件」在渲染/生命周期里的错误。
 *   以下三种它挡不住，只能靠全局 handler：
 *     ① 边界自身崩了
 *     ② 事件处理器里的同步异常（onClick 里 throw）
 *     ③ watch 回调、异步 setup 里的未捕获异常
 *
 * 处理方式分两档：
 *   开发期 → 完整打出来 + 让 Vite 的 overlay 继续显示（便于定位）
 *   生产期 → 只打一条精简日志，不弹窗吓用户（数据已经加载失败时，
 *            再叠一个弹窗只会更糟）
 *
 * 注意：这里不吞错（不 return 任何东西），Vue 仍会把错误标记为已处理，
 * 但不要靠它恢复界面 —— 恢复是 ErrorBoundary 的职责。
 */
app.config.errorHandler = (err, _instance, info) => {
  const e = err as Error
  const message = e?.message ?? String(err)

  // 统一格式，方便在终端里 grep
  console.error('[vue:global]', message, '| info:', info)

  if (import.meta.env.DEV && e?.stack) {
    console.error(e.stack)
  }
}

/**
 * 未捕获的 Promise 拒绝。
 *
 * 最常见来源：IPC 调用没 await 或没 catch（比如 void loadProfiles() 内部抛错）。
 * 不处理的话浏览器只会在 DevTools 里给一行 warning，终端完全看不到 ——
 * 而开发期我们恰恰是通过终端日志排查问题。
 */
window.addEventListener('unhandledrejection', (event) => {
  const reason = event.reason
  const message = reason instanceof Error ? reason.message : String(reason)
  console.error('[vue:unhandled]', message)
})

app.mount('#app')
