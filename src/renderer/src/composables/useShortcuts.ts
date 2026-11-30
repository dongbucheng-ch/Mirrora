import { onMounted, onBeforeUnmount } from 'vue'
import { view, openSettings, startNew, go } from '../router'

/**
 * 全局快捷键。
 *
 * 接后端后这些应该走主进程的 globalShortcut 或 Menu accelerator，
 * 当前在渲染层监听，只在本窗口聚焦时生效 —— 足够 v1 使用。
 */
export function useShortcuts(opts: { toggleFill: () => void }) {
  function onKey(e: KeyboardEvent): void {
    const mod = e.metaKey || e.ctrlKey

    if (mod && e.key === ',') {
      e.preventDefault()
      openSettings()
      return
    }
    if (mod && e.key === 'n') {
      e.preventDefault()
      startNew()
      return
    }
    if (mod && e.shiftKey && (e.key === 'f' || e.key === 'F')) {
      e.preventDefault()
      opts.toggleFill()
      return
    }
    // Esc 只从非面试页退回列表：面试中按 Esc 应该由面试页自己处理
    if (e.key === 'Escape' && view.value !== 'interview' && view.value !== 'setup') {
      e.preventDefault()
      go('sessions')
    }
  }

  onMounted(() => window.addEventListener('keydown', onKey))
  onBeforeUnmount(() => window.removeEventListener('keydown', onKey))
}
