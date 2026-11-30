import { watch } from 'vue'
import { settings } from '../stores/settings'

/**
 * 主题：把 settings 里的值同步到 <html data-theme>。
 * 所有颜色都是 var(--token)，换主题只是换一组同名令牌。
 */
export function useTheme() {
  watch(
    () => settings.general.theme,
    (t) => {
      document.documentElement.dataset.theme = t
    },
    { immediate: true }
  )

  function toggleTheme(): void {
    settings.general.theme = settings.general.theme === 'dark' ? 'light' : 'dark'
  }

  return { toggleTheme }
}
