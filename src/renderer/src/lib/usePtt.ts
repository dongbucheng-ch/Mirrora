import { ref, readonly, onMounted, onBeforeUnmount, type Ref } from 'vue'

export function usePtt(opts: {
  locked: () => boolean
  onStart: () => void
  onCommit: () => void
  onCancel: () => void
  staticLevel?: number
}): {
  holding: Readonly<Ref<boolean>>
  level: Readonly<Ref<number>>
  heldMs: Readonly<Ref<number>>
  start: () => void
  end: (cancelled?: boolean) => void
} {
  const holding = ref(false)
  const level = ref(0)
  const heldMs = ref(0)

  let levelTimer: number | null = null
  let heldTimer: number | null = null

  function start(): void {
    if (holding.value || opts.locked()) return
    holding.value = true
    heldMs.value = 0
    opts.onStart()

    if (opts.staticLevel !== undefined) {
      level.value = opts.staticLevel
      return
    }

    levelTimer = window.setInterval(() => {
      const t = performance.now() / 1000
      const wave = (Math.sin(t * 7.3) + Math.sin(t * 3.1) + 2) / 4
      level.value = Math.min(1, Math.max(0.08, wave * (0.65 + Math.random() * 0.35)))
    }, 50)
    heldTimer = window.setInterval(() => {
      heldMs.value += 100
    }, 100)
  }

  function end(cancelled = false): void {
    if (!holding.value) return
    holding.value = false
    if (levelTimer) window.clearInterval(levelTimer)
    if (heldTimer) window.clearInterval(heldTimer)
    levelTimer = heldTimer = null
    level.value = 0

    if (opts.staticLevel === undefined && heldMs.value < 300) {
      opts.onCancel()
      return
    }
    if (cancelled) opts.onCancel()
    else opts.onCommit()
  }

  function onKeyDown(e: KeyboardEvent): void {
    if (e.code !== 'Space' || e.repeat) return
    const el = document.activeElement
    if (el instanceof HTMLElement && el.isContentEditable) return
    e.preventDefault()
    start()
  }

  function onKeyUp(e: KeyboardEvent): void {
    if (e.code !== 'Space') return
    e.preventDefault()
    end()
  }

  function onBlur(): void {
    if (holding.value) end(true)
  }

  onMounted(() => {
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    window.addEventListener('blur', onBlur)
  })

  onBeforeUnmount(() => {
    window.removeEventListener('keydown', onKeyDown)
    window.removeEventListener('keyup', onKeyUp)
    window.removeEventListener('blur', onBlur)
    if (levelTimer) window.clearInterval(levelTimer)
    if (heldTimer) window.clearInterval(heldTimer)
  })

  return {
    holding: readonly(holding),
    level: readonly(level),
    heldMs: readonly(heldMs),
    start,
    end
  }
}
