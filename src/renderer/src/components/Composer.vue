<script setup lang="ts">
import { computed } from 'vue'
import Waveform from './Waveform.vue'

const props = defineProps<{
  holding: boolean
  level: number
  locked: boolean
  lockedReason?: 'thinking' | 'speaking'
  heldMs: number
}>()

const emit = defineEmits<{
  (e: 'ptt-down'): void
  (e: 'ptt-up'): void
}>()

const seconds = computed(() => (props.heldMs / 1000).toFixed(1))

function down(): void {
  if (props.locked) return
  emit('ptt-down')
}

function up(): void {
  if (props.locked) return
  emit('ptt-up')
}
</script>

<template>
  <div class="composer">
    <button
      class="ptt"
      :class="{ 'ptt--holding': holding, 'ptt--locked': locked }"
      :disabled="locked"
      @pointerdown.prevent="down"
      @pointerup.prevent="up"
      @pointerleave="holding && up()"
      @pointercancel="up"
    >
      <template v-if="holding">
        <span class="ptt__dot" />
        <Waveform :level="level" :active="true" class="ptt__wave" />
        <span class="ptt__time tnum">{{ seconds }}s</span>
      </template>

      <template v-else-if="locked">
        <span class="ptt__spinner" />
        <span>{{ lockedReason === 'thinking' ? '面试官正在组织问题…' : '面试官正在说话…' }}</span>
      </template>

      <template v-else>
        <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
          <rect x="8" y="3" width="4" height="9.4" rx="2" fill="currentColor" />
          <path
            d="M5.2 9.6a4.8 4.8 0 0 0 9.6 0M10 14.4V17"
            fill="none"
            stroke="currentColor"
            stroke-width="1.6"
            stroke-linecap="round"
          />
        </svg>
        <span>按住 说话</span>
      </template>
    </button>
  </div>
</template>

<style scoped>
.composer {
  flex: 0 0 auto;
  margin: 0 12px 12px;
  padding: 12px;
  border-radius: var(--r-panel);
  background: var(--bg-panel);
  border: 1px solid var(--stroke-2);
  box-shadow:
    0 -1px 0 rgba(255, 255, 255, 0.03) inset,
    0 12px 32px rgba(0, 0, 0, 0.4);
}

.ptt {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  width: 100%;
  height: 46px;
  border-radius: var(--r-block);
  background: var(--chip);
  border: 1px solid var(--stroke-1);
  color: var(--text-1);
  font-size: 14.5px;
  font-weight: 500;
  letter-spacing: -0.005em;
  overflow: hidden;
  transition:
    background-color 0.2s var(--ease),
    color 0.2s var(--ease),
    transform 0.16s var(--ease);
  user-select: none;
  -webkit-user-select: none;
  touch-action: none;
}

.ptt:hover:not(:disabled) {
  background: var(--chip-hover);
}

.ptt--holding {
  background: var(--accent);
  color: var(--accent-ink);
  border-color: transparent;
}

.ptt--locked {
  color: var(--text-3);
  background: rgba(255, 255, 255, 0.035);
  border-color: transparent;
}

.ptt__dot {
  position: absolute;
  left: 16px;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #fff;
  animation: pulse 1.1s var(--ease) infinite;
}

.ptt__wave {
  width: 56%;
  max-width: 320px;
  color: #fff;
}

.ptt__time {
  position: absolute;
  right: 16px;
  font-size: 12.5px;
  opacity: 0.85;
}

.ptt__spinner {
  width: 13px;
  height: 13px;
  border-radius: 50%;
  border: 1.6px solid rgba(255, 255, 255, 0.18);
  border-top-color: var(--text-3);
  animation: spin 0.9s linear infinite;
}

@keyframes pulse {
  0%,
  100% {
    opacity: 1;
    transform: scale(1);
  }
  50% {
    opacity: 0.4;
    transform: scale(0.82);
  }
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}
</style>
