<script setup lang="ts">
/** iOS/桌面通用开关：40×24 胶囊，关闭态为灰，开启态用 accent */
const props = defineProps<{ modelValue: boolean; disabled?: boolean }>()
const emit = defineEmits<{ (e: 'update:modelValue', v: boolean): void }>()

function toggle(): void {
  if (props.disabled) return
  emit('update:modelValue', !props.modelValue)
}
</script>

<template>
  <button
    class="sw"
    :class="{ 'sw--on': modelValue, 'sw--disabled': disabled }"
    role="switch"
    :aria-checked="modelValue"
    @click="toggle"
  >
    <span class="sw__dot" />
  </button>
</template>

<style scoped>
.sw {
  position: relative;
  flex: 0 0 auto;
  width: 40px;
  height: 24px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.14);
  transition: background-color 0.24s var(--ease);
}

.sw--on {
  background: var(--accent);
}

.sw--disabled {
  opacity: 0.42;
}

.sw__dot {
  position: absolute;
  top: 2px;
  left: 2px;
  width: 20px;
  height: 20px;
  border-radius: 50%;
  background: #fff;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.4);
  transition: transform 0.26s var(--ease);
}

.sw--on .sw__dot {
  transform: translateX(16px);
}
</style>
