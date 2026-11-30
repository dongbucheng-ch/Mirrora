import { onMounted, onBeforeUnmount } from 'vue'
import { view, openSettings, startNew, go } from '../router'

export function useShortcuts(opts: { toggleFill: () => void }): void {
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
    if (e.key === 'Escape' && view.value !== 'interview' && view.value !== 'setup') {
      e.preventDefault()
      go('sessions')
    }
  }

  onMounted(() => window.addEventListener('keydown', onKey))
  onBeforeUnmount(() => window.removeEventListener('keydown', onKey))
}
