<script setup lang="ts">
import { ref, onErrorCaptured } from 'vue'

const MAX_RETRY = 3

const error = ref<{ message: string; stack?: string } | null>(null)
const retryCount = ref(0)
const retryToken = ref(0)

const showDetail = ref(false)

onErrorCaptured((err) => {
  const e = err as Error
  error.value = {
    message: e?.message ?? String(err),
    stack: e?.stack
  }
  retryCount.value += 1

  console.error('[ErrorBoundary] 页面渲染失败', error.value.message)

  return false
})

function retry(): void {
  if (retryCount.value > MAX_RETRY) return
  error.value = null
  showDetail.value = false
  retryToken.value += 1
}

function reset(): void {
  error.value = null
  showDetail.value = false
  retryCount.value = 0
  emit('reset')
}

const emit = defineEmits<{ (e: 'reset'): void }>()

function clear(): void {
  error.value = null
  showDetail.value = false
  retryCount.value = 0
}

defineExpose({ clear, retryToken })
</script>

<template>
  <template v-if="!error">
    <slot />
  </template>

  <div v-else class="boundary">
    <div class="boundary__card">
      <div class="boundary__icon" aria-hidden="true">
        <svg viewBox="0 0 20 20" width="20" height="20">
          <path
            d="M10 2.6 18 16.4H2L10 2.6Z"
            fill="none"
            stroke="currentColor"
            stroke-width="1.6"
            stroke-linejoin="round"
          />
          <path d="M10 8v3.4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />
          <circle cx="10" cy="13.6" r="0.9" fill="currentColor" />
        </svg>
      </div>

      <h2 class="boundary__title">这个页面出错了</h2>
      <p class="boundary__desc">界面渲染失败，其它功能不受影响。可以先重试，或回到会话列表。</p>

      <p class="boundary__msg">{{ error.message }}</p>

      <div class="boundary__actions">
        <button v-if="retryCount <= MAX_RETRY" class="btn btn--primary" @click="retry">
          重试{{ retryCount > 1 ? `（第 ${retryCount} 次）` : '' }}
        </button>
        <button class="btn" @click="reset">回到会话列表</button>
      </div>

      <button class="boundary__detail-toggle" @click="showDetail = !showDetail">
        {{ showDetail ? '隐藏技术细节' : '查看技术细节' }}
      </button>

      <pre v-if="showDetail && error.stack" class="boundary__stack">{{ error.stack }}</pre>
    </div>
  </div>
</template>

<style scoped>
.boundary {
  flex: 1 1 auto;
  display: grid;
  place-items: center;
  padding: 32px;
  min-height: 0;
  overflow: auto;
}

.boundary__card {
  max-width: 460px;
  width: 100%;
  text-align: center;
}

.boundary__icon {
  color: var(--danger);
  margin-bottom: 12px;
}

.boundary__title {
  margin: 0 0 6px;
  font-size: 15px;
  font-weight: 600;
  color: var(--text-1);
}

.boundary__desc {
  margin: 0 0 14px;
  font-size: 12.5px;
  color: var(--text-3);
  line-height: 1.6;
}

.boundary__msg {
  margin: 0 0 16px;
  padding: 8px 10px;
  border-radius: 7px;
  background: color-mix(in srgb, var(--danger) 10%, transparent);
  color: var(--danger);
  font-size: 11.5px;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  word-break: break-word;
  text-align: left;
}

.boundary__actions {
  display: flex;
  gap: 8px;
  justify-content: center;
  margin-bottom: 14px;
}

.boundary__detail-toggle {
  font-size: 11px;
  color: var(--text-4);
  text-decoration: underline;
  text-underline-offset: 2px;
}

.boundary__detail-toggle:hover {
  color: var(--text-2);
}

.boundary__stack {
  margin: 10px 0 0;
  padding: 10px;
  max-height: 220px;
  overflow: auto;
  border-radius: 7px;
  background: var(--chip);
  color: var(--text-3);
  font-size: 10.5px;
  line-height: 1.5;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  text-align: left;
  white-space: pre-wrap;
  word-break: break-word;
}
</style>
