<script setup lang="ts">
/**
 * 左侧活动栏 —— 参照 VS Code 的 Activity Bar。
 *
 * 规格（对齐 VS Code 实测值）：
 *   宽度 48px，图标 22px，垂直排列，上下两组
 *   选中项：左侧 2px 强调色竖条 + 图标不透明
 *   未选中：图标 55% 不透明，hover 85%
 *   底部固定「主题 / 配置」，与顶部导航区分开
 *
 * 为什么不放标题栏：图标常驻在左侧，比塞进右上角更容易建立肌肉记忆，
 * 也不会和窗口控制按钮（红绿灯 / 全屏）抢位置。
 */
import type { ThemeMode } from '../types'

type NavKey = 'sessions' | 'interview' | 'rag' | 'settings'

const props = defineProps<{
  active: NavKey | 'setup'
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
  disabled?: boolean
}

/** 顶部导航组：内容页面 */
const NAV: Item[] = [
  { key: 'sessions', label: '会话', hint: '会话列表' },
  { key: 'interview', label: '面试', hint: '当前面试' },
  { key: 'rag', label: '资料', hint: 'RAG 资料库' }
]
</script>

<template>
  <nav class="bar" aria-label="主导航">
    <!-- 顶部：页面切换 -->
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
        @click="emit('navigate', item.key)"
      >
        <span class="item__marker" />

        <!-- 会话：分栏 -->
        <svg v-if="item.key === 'sessions'" viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
          <rect x="3.4" y="4.8" width="17.2" height="14.4" rx="2.6" fill="none" stroke="currentColor" stroke-width="1.5" />
          <path d="M9.2 4.8v14.4" stroke="currentColor" stroke-width="1.5" />
        </svg>

        <!-- 面试：带尾巴的对话气泡 -->
        <svg v-else-if="item.key === 'interview'" viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
          <path
            d="M4 6.6A2.6 2.6 0 0 1 6.6 4h10.8A2.6 2.6 0 0 1 20 6.6v7.2a2.6 2.6 0 0 1-2.6 2.6H9.6l-4 3.2v-3.2h-1A.6.6 0 0 1 4 15.8Z"
            fill="none"
            stroke="currentColor"
            stroke-width="1.5"
            stroke-linejoin="round"
          />
        </svg>

        <!-- 资料：六面体 -->
        <svg v-else viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
          <path d="M12 3.4 19.6 7.7v8.6L12 20.6 4.4 16.3V7.7L12 3.4Z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" />
          <path d="M4.4 7.7 12 12l7.6-4.3M12 12v8.6" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" />
        </svg>
      </button>
    </div>

    <!-- 底部：外观与配置 -->
    <div class="bar__bottom">
      <button
        class="item"
        :title="theme === 'dark' ? '切换到亮色' : '切换到深色'"
        @click="emit('toggle-theme')"
      >
        <span class="item__marker" />
        <svg v-if="theme === 'dark'" viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
          <circle cx="12" cy="12" r="4.2" fill="none" stroke="currentColor" stroke-width="1.5" />
          <path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M18.4 5.6 17 7M7 17l-1.4 1.4" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
        </svg>
        <svg v-else viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
          <path d="M19.4 15a7.9 7.9 0 0 1-10.4-10.4 8 8 0 1 0 10.4 10.4Z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" />
        </svg>
      </button>

      <button
        class="item"
        :class="{ 'item--on': active === 'settings' }"
        title="配置（⌘,）"
        :aria-current="active === 'settings' ? 'page' : undefined"
        @click="emit('navigate', 'settings')"
      >
        <span class="item__marker" />
        <!-- 滑块组：与主题按钮（太阳/月亮）在形状上不会混淆 -->
        <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
          <path d="M4 8.4h16M4 15.6h16" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
          <circle cx="9" cy="8.4" r="2.4" fill="var(--bg-inset)" stroke="currentColor" stroke-width="1.5" />
          <circle cx="15" cy="15.6" r="2.4" fill="var(--bg-inset)" stroke="currentColor" stroke-width="1.5" />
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

/*
 * 活动栏项 —— 参考 VS Code 的 hover / active 视觉：
 *   默认   无背景，图标 --text-3
 *   hover  圆角方块底 --hover-row，图标 --text-1
 *   active 更实的圆角方块底，图标 --text-1
 * 不用左侧竖条：VS Code 的活动栏靠背景块表达选中，竖条是它的侧边栏做法。
 */
.item {
  position: relative;
  display: grid;
  place-items: center;
  width: 36px;
  height: 36px;
  border-radius: 8px;
  color: var(--text-3);
  background: transparent;
  transition: color 0.14s var(--ease), background-color 0.14s var(--ease),
    transform 0.14s var(--ease);
}

.item:hover {
  color: var(--text-1);
  background: var(--hover-row);
}

.item:active {
  transform: scale(0.94);
}

/* 选中：比 hover 更实的底 */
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

/* 竖条已废弃：VS Code 活动栏靠背景块表达选中，不用左竖条。
   模板里的 .item__marker 保留但不渲染，方便以后想加回时启用。 */
.item__marker {
  display: none;
}
</style>
