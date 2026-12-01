<script setup lang="ts">
import type { ThemeMode } from '../types'

type NavKey = 'workspaces' | 'interview' | 'records' | 'settings'

defineProps<{
  active: NavKey
  theme: ThemeMode
  hasSession: boolean
}>()

const emit = defineEmits<{
  (e: 'navigate', key: NavKey): void
  (e: 'toggle-theme'): void
}>()

interface Item {
  key: NavKey
  label: string
  hint: string
}

const NAV: Item[] = [
  { key: 'workspaces', label: '空间', hint: '面试空间：绑定场景、归集资料、发起面试' },
  { key: 'interview', label: '面试', hint: '当前进行中的面试' },
  { key: 'records', label: '记录', hint: '跨空间的面试记录' },
  { key: 'settings', label: '设置', hint: '模型、语音、快捷键（⌘,）' }
]
</script>

<template>
  <nav class="bar" aria-label="主导航">
    <div class="bar__top">
      <button
        v-for="item in NAV"
        :key="item.key"
        class="item"
        :class="{
          'item--on': active === item.key,
          'item--dim': item.key === 'interview' && !hasSession
        }"
        :title="item.hint"
        :aria-current="active === item.key ? 'page' : undefined"
        :aria-label="item.label"
        @click="emit('navigate', item.key)"
      >
        <span class="item__marker" />

        <svg
          v-if="item.key === 'workspaces'"
          viewBox="0 0 24 24"
          width="24"
          height="24"
          aria-hidden="true"
        >
          <rect
            x="3.6"
            y="4.8"
            width="16.8"
            height="14.4"
            rx="2.6"
            fill="none"
            stroke="currentColor"
            stroke-width="1.5"
          />
          <path
            d="M3.6 9.4h16.8M9.4 9.4v9.8"
            fill="none"
            stroke="currentColor"
            stroke-width="1.5"
          />
        </svg>

        <svg
          v-else-if="item.key === 'interview'"
          viewBox="0 0 24 24"
          width="24"
          height="24"
          aria-hidden="true"
        >
          <path
            d="M12 3.8a3.2 3.2 0 0 1 3.2 3.2v4.4a3.2 3.2 0 0 1-6.4 0V7A3.2 3.2 0 0 1 12 3.8Z"
            fill="none"
            stroke="currentColor"
            stroke-width="1.5"
          />
          <path
            d="M6.4 11.4a5.6 5.6 0 0 0 11.2 0M12 17v3.2"
            fill="none"
            stroke="currentColor"
            stroke-width="1.5"
            stroke-linecap="round"
          />
        </svg>

        <svg
          v-else-if="item.key === 'records'"
          viewBox="0 0 24 24"
          width="24"
          height="24"
          aria-hidden="true"
        >
          <path
            d="M5.6 4.8h9.2l3.6 3.6v10.8H5.6z"
            fill="none"
            stroke="currentColor"
            stroke-width="1.5"
            stroke-linejoin="round"
          />
          <path
            d="M8.6 11h6.8M8.6 14.6h4.4"
            stroke="currentColor"
            stroke-width="1.5"
            stroke-linecap="round"
          />
        </svg>

        <svg v-else viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
          <path
            d="M4 8.4h16M4 15.6h16"
            stroke="currentColor"
            stroke-width="1.5"
            stroke-linecap="round"
          />
          <circle
            cx="9"
            cy="8.4"
            r="2.4"
            fill="var(--bg-inset)"
            stroke="currentColor"
            stroke-width="1.5"
          />
          <circle
            cx="15"
            cy="15.6"
            r="2.4"
            fill="var(--bg-inset)"
            stroke="currentColor"
            stroke-width="1.5"
          />
        </svg>
      </button>
    </div>

    <div class="bar__bottom">
      <button
        class="item"
        :title="theme === 'dark' ? '切换到亮色' : '切换到深色'"
        @click="emit('toggle-theme')"
      >
        <span class="item__marker" />
        <svg v-if="theme === 'dark'" viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
          <circle cx="12" cy="12" r="4.2" fill="none" stroke="currentColor" stroke-width="1.5" />
          <path
            d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M18.4 5.6 17 7M7 17l-1.4 1.4"
            fill="none"
            stroke="currentColor"
            stroke-width="1.5"
            stroke-linecap="round"
          />
        </svg>
        <svg v-else viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
          <path
            d="M19.4 15a7.9 7.9 0 0 1-10.4-10.4 8 8 0 1 0 10.4 10.4Z"
            fill="none"
            stroke="currentColor"
            stroke-width="1.5"
            stroke-linejoin="round"
          />
        </svg>
      </button>
    </div>
  </nav>
</template>

<style scoped>
.bar {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  flex: 0 0 48px;
  width: 48px;
  padding: 8px 0 10px;
  background: var(--bg-inset);
  border-right: 1px solid var(--stroke-1);
}

.bar__top,
.bar__bottom {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
}

.item {
  position: relative;
  display: grid;
  place-items: center;
  width: 36px;
  height: 36px;
  border-radius: 8px;
  color: var(--text-3);
  background: transparent;
  transition:
    color 0.14s var(--ease),
    background-color 0.14s var(--ease),
    transform 0.14s var(--ease);
}

.item:hover {
  color: var(--text-1);
  background: var(--hover-row);
}

.item:active {
  transform: scale(0.94);
}

.item--on {
  color: var(--text-1);
  background: var(--chip-hover);
}

.item--on:hover {
  background: var(--chip-hover);
}

.item--dim {
  opacity: 0.42;
}

.item--dim:hover {
  opacity: 0.42;
  background: transparent;
}

.item__marker {
  display: none;
}
</style>
