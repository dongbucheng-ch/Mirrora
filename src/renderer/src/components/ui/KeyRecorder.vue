<script setup lang="ts">
/**
 * 快捷键录制器。
 * 点一下进入录制态，按下组合键即写入；Esc 取消，Backspace 清空。
 * 只负责「把按键翻译成 accelerator 字符串」，冲突检测交给父组件。
 */
import { ref, onMounted, onBeforeUnmount } from 'vue'

const props = defineProps<{ modelValue: string; disabled?: boolean }>()
const emit = defineEmits<{ (e: 'update:modelValue', v: string): void }>()

const recording = ref(false)

/** 把 KeyboardEvent 翻译成 Electron accelerator */
function toAccelerator(e: KeyboardEvent): string | null {
  const mods: string[] = []
  if (e.metaKey) mods.push('Command')
  if (e.ctrlKey) mods.push('Control')
  if (e.altKey) mods.push('Alt')
  if (e.shiftKey) mods.push('Shift')

  const k = e.key
  // 只按修饰键时不算完成
  if (['Meta', 'Control', 'Alt', 'Shift'].includes(k)) return null
  // 空格是按住说话，不能用 meta 组合，单独特判
  if (k === ' ') return mods.length ? null : 'Space'

  let key = k
  if (k === 'Escape') key = 'Esc'
  else if (k === 'ArrowUp') key = 'Up'
  else if (k === 'ArrowDown') key = 'Down'
  else if (k === 'ArrowLeft') key = 'Left'
  else if (k === 'ArrowRight') key = 'Right'
  else if (k === 'Enter') key = 'Enter'
  else if (k.length === 1) key = k.toUpperCase()

  return [...mods, key].join('+')
}

/** 展示用：把 accelerator 拆成一个个键帽 */
function keys(): string[] {
  if (!props.modelValue) return []
  return props.modelValue.replace('CommandOrControl', 'Cmd').split('+')
}

function onKeyDown(e: KeyboardEvent): void {
  if (!recording.value) return
  e.preventDefault()
  e.stopPropagation()

  if (e.key === 'Escape') {
    recording.value = false
    return
  }
  if (e.key === 'Backspace') {
    emit('update:modelValue', '')
    recording.value = false
    return
  }

  const acc = toAccelerator(e)
  if (acc) {
    emit('update:modelValue', acc)
    recording.value = false
  }
}

function start(): void {
  if (props.disabled) return
  recording.value = true
}

onMounted(() => window.addEventListener('keydown', onKeyDown, true))
onBeforeUnmount(() => window.removeEventListener('keydown', onKeyDown, true))
</script>

<template>
  <button
    class="rec tap"
    :class="{ 'rec--recording': recording, 'rec--disabled': disabled }"
    @click="start"
    @blur="recording = false"
  >
    <template v-if="recording">
      <span class="rec__hint">按下组合键…</span>
    </template>
    <template v-else-if="keys().length">
      <span v-for="k in keys()" :key="k" class="cap">{{ k }}</span>
    </template>
    <template v-else>
      <span class="rec__empty">未设置</span>
    </template>
  </button>
</template>

<style scoped>
.rec {
  display: flex;
  align-items: center;
  gap: 4px;
  min-width: 92px;
  height: 28px;
  padding: 0 8px;
  border-radius: 8px;
  background: var(--chip);
  border: 1px solid var(--stroke-1);
  transition: border-color 0.18s var(--ease), background-color 0.18s var(--ease);
}

.rec:hover {
  background: var(--chip-hover);
}

.rec--recording {
  border-color: var(--accent);
  background: var(--accent-dim);
}

.rec--disabled {
  opacity: 0.5;
}

.cap {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 20px;
  height: 19px;
  padding: 0 5px;
  border-radius: 5px;
  background: rgba(255, 255, 255, 0.1);
  font-size: 11.5px;
  font-weight: 500;
  color: var(--text-1);
}

.rec__hint {
  font-size: 11.5px;
  color: var(--accent-hi);
}

.rec__empty {
  font-size: 11.5px;
  color: var(--text-3);
}
</style>
