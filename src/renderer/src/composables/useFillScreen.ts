import { ref, onMounted, onBeforeUnmount } from 'vue'

/**
 * 填充屏幕（不是全屏）。
 *
 *   全屏 setFullScreen       → macOS 新建 Space，切走当前桌面、菜单栏消失
 *   填充 setSimpleFullScreen → 铺满当前显示器，留在原 Space，顶边唤出菜单栏
 *
 * 状态以主进程返回为准，不做乐观更新：系统可能拒绝。
 */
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
    } catch {
      /* 浏览器预览时没有 api，忽略 */
    }
    off = window.api?.onFillScreenChange?.((on) => {
      filled.value = on
    })
  })

  onBeforeUnmount(() => {
    off?.()
  })

  return { filled, toggle }
}
