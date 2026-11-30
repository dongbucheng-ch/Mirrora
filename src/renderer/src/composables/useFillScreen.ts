import { ref, onMounted, onBeforeUnmount } from 'vue'

export function useFillScreen() {
  const filled = ref(new URLSearchParams(location.search).get('filled') === '1')
  let off: (() => void) | undefined

  async function toggle(): Promise<void> {
    const next = !filled.value
    const r = await window.api.setFillScreen(next)
    filled.value = r.on
  }

  onMounted(async () => {
    try {
      const s = await window.api.getFillScreen()
      filled.value = s.on
    } catch {}
    off = window.api?.onFillScreenChange?.((on) => {
      filled.value = on
    })
  })

  onBeforeUnmount(() => {
    off?.()
  })

  return { filled, toggle }
}
