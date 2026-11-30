<script setup lang="ts">
/**
 * 消息流容器。
 * 结构来自参考图：所有内容在一条垂直中轴上，右侧留出胶囊的呼吸。
 * 滚动行为：吸底 + 用户上滑 90px 后解除（iOS/桌面 IM 通用）。
 */
import { ref, watch, nextTick, onMounted } from 'vue'
import type { Message } from '../types'
import TurnBlock from './TurnBlock.vue'

const props = defineProps<{ messages: Message[]; thinking: boolean }>()

const scroller = ref<HTMLElement | null>(null)
const pinned = ref(true)

function nearBottom(el: HTMLElement): boolean {
  return el.scrollHeight - el.scrollTop - el.clientHeight < 96
}

function onScroll(): void {
  const el = scroller.value
  if (!el) return
  pinned.value = nearBottom(el)
}

async function toBottom(force = false): Promise<void> {
  if (!force && !pinned.value) return
  await nextTick()
  const el = scroller.value
  if (!el) return
  el.scrollTo({ top: el.scrollHeight, behavior: force ? 'smooth' : 'auto' })
}

watch(
  () => [props.messages.length, props.thinking, props.messages.at(-1)?.text],
  () => toBottom()
)

onMounted(() => toBottom(true))
defineExpose({ toBottom })
</script>

<template>
  <div ref="scroller" class="stream scroll-thin" @scroll.passive="onScroll">
    <div class="stream__inner">
      <!-- 顶部留白，让第一条不贴住标题栏 -->
      <div class="stream__lead" />

      <TurnBlock v-for="(m, i) in messages" :key="m.id" :message="m" :index="i + 1" />

      <!-- 思考中：与面试官区块同构，只是正文换成一个"生成中"行 -->
      <section v-if="thinking" class="thinking">
        <div class="thinking__head">
          <span class="thinking__ring" />
          <span class="thinking__label">正在组织下一个问题…</span>
        </div>
        <div class="thinking__rail">
          <span class="skeleton" style="width: 92%" />
          <span class="skeleton" style="width: 78%" />
          <span class="skeleton" style="width: 54%" />
        </div>
      </section>

      <div class="stream__tail" />
    </div>
  </div>
</template>

<style scoped>
.stream {
  flex: 1 1 auto;
  min-height: 0;
}

.stream__inner {
  display: flex;
  flex-direction: column;
  padding: 0 16px;
}

.stream__lead {
  height: 2px;
}

.stream__tail {
  height: 10px;
}

/* 思考中 */
.thinking {
  padding: 8px 0 14px;
}

.thinking__head {
  display: flex;
  align-items: center;
  gap: 9px;
  height: 28px;
}

.thinking__ring {
  width: 13px;
  height: 13px;
  border-radius: 50%;
  border: 1.5px solid transparent;
  border-top-color: var(--accent);
  border-right-color: var(--accent);
  animation: spin 0.9s linear infinite;
  flex: 0 0 auto;
}

.thinking__label {
  font-size: 13.5px;
  color: var(--text-2);
}

.thinking__rail {
  display: flex;
  flex-direction: column;
  gap: 7px;
  margin: 8px 0 0 11.5px;
  padding-left: 20px;
  border-left: 1px solid var(--stroke-2);
}

.skeleton {
  display: block;
  height: 11px;
  border-radius: 4px;
  background: linear-gradient(
    90deg,
    rgba(255, 255, 255, 0.055) 0%,
    rgba(255, 255, 255, 0.11) 50%,
    rgba(255, 255, 255, 0.055) 100%
  );
  background-size: 200% 100%;
  animation: shimmer 1.5s var(--ease) infinite;
}

@keyframes shimmer {
  0% {
    background-position: 140% 0;
  }
  100% {
    background-position: -40% 0;
  }
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}
</style>
