import './styles/theme.css'
import './styles/controls.css'

import { createApp } from 'vue'
import App from './App.vue'

const app = createApp(App)

app.config.errorHandler = (err, _instance, info) => {
  const e = err as Error
  const message = e?.message ?? String(err)

  console.error('[vue:global]', message, '| info:', info)

  if (import.meta.env.DEV && e?.stack) {
    console.error(e.stack)
  }
}

window.addEventListener('unhandledrejection', (event) => {
  const reason = event.reason
  const message = reason instanceof Error ? reason.message : String(reason)
  console.error('[vue:unhandled]', message)
})

app.mount('#app')
