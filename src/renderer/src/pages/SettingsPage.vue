<script setup lang="ts">
/**
 * 设置页外壳。
 * 结构：左侧竖向导航（图标 + 文字）+ 右侧内容区（独立滚动）+ 底部动作条。
 * 与面试页共用同一套令牌，视觉上属于同一个应用。
 */
import { ref, computed, watch } from 'vue'
import { isDirty, markSaved, revertAll } from '../stores/settings'
import ModelPage from './settings/ModelPage.vue'
import ProxyPage from './settings/ProxyPage.vue'
import KnowledgePage from './settings/KnowledgePage.vue'
import GeneralPage from './settings/GeneralPage.vue'
import ShortcutPage from './settings/ShortcutPage.vue'

const emit = defineEmits<{ (e: 'close'): void }>()

type TabId = 'model' | 'proxy' | 'knowledge' | 'general' | 'shortcut'

const TABS: { id: TabId; label: string; hint: string }[] = [
  { id: 'model', label: 'AI 模型', hint: '服务商、模型、生成参数' },
  { id: 'proxy', label: '网络代理', hint: 'HTTP / SOCKS5 代理' },
  { id: 'knowledge', label: '知识库', hint: 'JD、简历、问答资料' },
  { id: 'general', label: '通用设置', hint: '窗口行为、面试偏好' },
  { id: 'shortcut', label: '快捷键', hint: '全局与面试内组合键' }
]

const active = ref<TabId>('model')

const COMPONENTS = {
  model: ModelPage,
  proxy: ProxyPage,
  knowledge: KnowledgePage,
  general: GeneralPage,
  shortcut: ShortcutPage
}

const current = computed(() => TABS.find((t) => t.id === active.value)!)
const dirty = computed(() => isDirty())

/** 支持 ?tab=general 直接打开某一页（开发期与未来深链都用得上） */
const initial = new URLSearchParams(location.search).get('tab') as TabId | null
if (initial && TABS.some((t) => t.id === initial)) active.value = initial

watch(active, () => {
  document.querySelector('.content')?.scrollTo({ top: 0 })
})

function save(): void {
  markSaved()
  // 接后端后：await window.api.setSettings(settings)
}

function cancel(): void {
  if (dirty.value) {
    revertAll()
    return
  }
  emit('close')
}
</script>

<template>
  <div class="settings">
    <!-- 左侧导航 -->
    <nav class="side">
      <div class="side__head">
        <button class="side__back tap" title="返回面试" @click="emit('close')">
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
            <path d="M10 3.4 5.4 8l4.6 4.6" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" />
          </svg>
        </button>
        <span class="side__title">设置</span>
      </div>

      <ul class="side__list">
        <li v-for="t in TABS" :key="t.id">
          <button
            class="side__item"
            :class="{ 'side__item--on': active === t.id }"
            @click="active = t.id"
          >
            <span class="side__dot" />
            <span class="side__label">{{ t.label }}</span>
          </button>
        </li>
      </ul>

      <p class="side__foot tiny">mirrora 0.1.0</p>
    </nav>

    <!-- 右侧内容 -->
    <main class="main">
      <header class="head">
        <h1 class="head__title">{{ current.label }}</h1>
        <p class="head__hint">{{ current.hint }}</p>
      </header>

      <div class="content scroll-thin">
        <component :is="COMPONENTS[active]" />
      </div>

      <footer class="foot">
        <span v-if="dirty" class="foot__dirty">
          <span class="dot dot--ok" /> 有未保存的改动
        </span>
        <span v-else class="foot__clean">所有改动已保存</span>

        <span class="foot__gap" />

        <button class="btn btn--ghost" @click="cancel">
          {{ dirty ? '还原' : '关闭' }}
        </button>
        <button class="btn btn--primary" :disabled="!dirty" @click="save">保存</button>
      </footer>
    </main>
  </div>
</template>

<style scoped>
.settings {
  display: flex;
  height: 100%;
  min-height: 0;
}

/* ---------- 左栏 ---------- */
.side {
  flex: 0 0 176px;
  display: flex;
  flex-direction: column;
  padding: 0 8px 10px;
  border-right: 1px solid var(--stroke-1);
  background: rgba(0, 0, 0, 0.18);
}

.side__head {
  display: flex;
  align-items: center;
  gap: 8px;
  /* 标题栏已横跨全宽，这里不再需要 app-region: drag，
     高度也从 titlebar-h 改为普通行高，避免多出一段空白头部。 */
  height: 40px;
  padding: 0 4px;
  flex: 0 0 auto;
}

.side__head > * {
  -webkit-app-region: no-drag;
}

.side__back {
  display: grid;
  place-items: center;
  width: 26px;
  height: 26px;
  border-radius: 7px;
  color: var(--text-3);
}

.side__back:hover {
  background: var(--chip);
  color: var(--text-1);
}

.side__title {
  font-size: 13px;
  font-weight: 600;
  letter-spacing: -0.01em;
  color: var(--text-1);
}

.side__list {
  margin: 6px 0 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.side__item {
  display: flex;
  align-items: center;
  gap: 9px;
  width: 100%;
  height: 32px;
  padding: 0 9px;
  border-radius: 8px;
  color: var(--text-2);
  font-size: 13px;
  text-align: left;
  transition: background-color 0.15s var(--ease), color 0.15s var(--ease);
}

.side__item:hover {
  background: var(--chip);
  color: var(--text-1);
}

.side__item--on {
  background: var(--chip-hover);
  color: var(--text-1);
  font-weight: 500;
}

/* 选中态左侧小圆点，不用背景块抢视线 */
.side__dot {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: transparent;
  transition: background-color 0.2s var(--ease);
  flex: 0 0 auto;
}

.side__item--on .side__dot {
  background: var(--accent);
}

.side__label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.side__foot {
  margin-top: auto;
  padding: 0 9px;
}

/* ---------- 右栏 ---------- */
.main {
  flex: 1 1 auto;
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
}

.head {
  flex: 0 0 auto;
  padding: 18px 22px 12px;
}

.head__title {
  margin: 0;
  font-size: 19px;
  font-weight: 600;
  letter-spacing: -0.02em;
}

.head__hint {
  margin: 4px 0 0;
  font-size: 12.5px;
  color: var(--text-3);
}

.content {
  flex: 1 1 auto;
  min-height: 0;
  padding: 0 22px;
}

/* ---------- 底栏 ---------- */
.foot {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 22px;
  border-top: 1px solid var(--stroke-1);
  background: rgba(0, 0, 0, 0.16);
}

.foot__dirty,
.foot__clean {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  font-size: 12px;
  color: var(--text-3);
}

.foot__gap {
  flex: 1 1 auto;
}

.btn:disabled {
  opacity: 0.42;
}
</style>
