<script setup lang="ts">
import { onBeforeUnmount, onMounted } from 'vue'

const props = defineProps<{
  title: string
  confirmLabel?: string
  cancelLabel?: string
  confirmDisabled?: boolean
}>()

const emit = defineEmits<{ (e: 'confirm'): void; (e: 'cancel'): void }>()

function onKey(e: KeyboardEvent): void {
  if (e.key === 'Escape') emit('cancel')
}

onMounted(() => window.addEventListener('keydown', onKey))
onBeforeUnmount(() => window.removeEventListener('keydown', onKey))

function onBackdrop(e: MouseEvent): void {
  if (e.target === e.currentTarget) emit('cancel')
}

void props
</script>

<template>
  <div class="backdrop" @click="onBackdrop">
    <div class="dialog" role="dialog" aria-modal="true" :aria-label="title">
      <h2 class="dialog__title">{{ title }}</h2>
      <div class="dialog__body">
        <slot />
      </div>
      <div class="dialog__foot">
        <button type="button" class="btn" @click="emit('cancel')">
          {{ cancelLabel ?? '取消' }}
        </button>
        <button
          type="button"
          class="btn btn--primary"
          :disabled="confirmDisabled"
          @click="emit('confirm')"
        >
          {{ confirmLabel ?? '确定' }}
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.backdrop {
  position: fixed;
  inset: 0;
  display: grid;
  place-items: center;
  background: var(--scrim);
  z-index: 40;
}
.dialog {
  width: min(440px, calc(100vw - 48px));
  padding: 22px 24px 18px;
  border-radius: var(--r-panel);
  background: var(--bg-panel);
  box-shadow: var(--shadow-panel);
}
.dialog__title {
  font-size: 16px;
  font-weight: 600;
  margin: 0 0 16px;
}
.dialog__body {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.dialog__foot {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 20px;
}
</style>
