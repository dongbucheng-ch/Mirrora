<script setup lang="ts">
import type { AsyncState } from '../../lib/asyncState'
import { canRetry } from '../../lib/asyncState'

defineProps<{ state: AsyncState; retryLabel?: string }>()

const emit = defineEmits<{ (e: 'retry'): void }>()
</script>

<template>
  <div v-if="state.phase === 'loading'" class="async async--loading" role="status">
    <span class="async__text">加载中…</span>
  </div>

  <div v-else-if="state.phase === 'empty'" class="async async--empty">
    <span class="async__text">{{ state.message }}</span>
  </div>

  <div v-else-if="state.phase === 'error'" class="async async--error" role="alert">
    <span class="async__text">{{ state.message }}</span>
    <button v-if="canRetry(state)" type="button" class="async__retry" @click="emit('retry')">
      {{ retryLabel ?? '重试' }}
    </button>
  </div>
</template>

<style scoped>
.async {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 14px 16px;
  border-radius: var(--r-chip);
  font-size: 13px;
  color: var(--text-3);
  background: var(--chip);
}
.async--empty {
  color: var(--text-4);
}
.async--error {
  color: var(--danger);
  background: var(--danger-dim);
}
.async__text {
  flex: 1 1 auto;
  min-width: 0;
}
.async__retry {
  flex: 0 0 auto;
  padding: 4px 10px;
  border-radius: var(--r-chip);
  background: var(--chip-hover);
  color: var(--text-1);
  font-size: 12px;
}
</style>
