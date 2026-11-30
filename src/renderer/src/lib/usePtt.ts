import { ref, readonly, onMounted, onBeforeUnmount } from 'vue'

/**
 * 按住空格说话。
 * 与 03 文档的半双工锁一一对应：
 *   - locked 为 true（面试官正在说话）时，按下无效
 *   - 松开即触发 onCommit（相当于 PTT_UP -> transcribing -> ASR_FINAL）
 */
export function usePtt(opts: {
  locked: () => boolean
  onStart: () => void
  onCommit: () => void
  onCancel: () => void
  /** 仅开发期视觉预览用：给定固定电平，不启动定时器 */
  staticLevel?: number
}) {
  const holding = ref(false)
  /** 0-1，麦克风电平，驱动波形 */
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
      // 预览模式：电平固定，不跑定时器
      level.value = opts.staticLevel
      return
    }

    // TODO(T20): 换成真实 AudioWorklet 的 RMS。这里用平滑随机模拟，只为把交互跑通。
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

    // 太短不算一题（对应 04 文档：ASR 返回空则回到 listening）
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
    // 切走窗口时必须收尾，否则会一直"按住"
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
