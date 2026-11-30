import { watch } from 'vue'
import { settings } from '../stores/settings'

export function useTheme(): { toggleTheme: () => void } {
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
