<script setup lang="ts">
/** 电平波形：22 根细条，正弦包络，颜色继承父级 */
import { computed } from 'vue'

const props = defineProps<{ level: number; active: boolean }>()

const BARS = 22

const bars = computed(() => {
  const center = (BARS - 1) / 2
  const lv = props.active ? Math.max(props.level, 0.14) : 0.12
  return Array.from({ length: BARS }, (_, i) => {
    const norm = Math.abs(i - center) / center
    const envelope = 0.34 + (1 - norm) * 0.66
    const jitter = 0.84 + 0.16 * Math.sin(i * 1.9 + props.level * 11)
    return Math.max(3, Math.min(18, lv * envelope * jitter * 22))
  })
})
</script>

<template>
  <div class="wave" :class="{ 'wave--on': active }" aria-hidden="true">
    <span v-for="(h, i) in bars" :key="i" class="wave__bar" :style="{ height: h + 'px' }" />
  </div>
</template>

<style scoped>
.wave {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 2px;
  height: 20px;
  width: 100%;
  min-width: 0;
}

.wave__bar {
  width: 2px;
  min-height: 3px;
  border-radius: 1px;
  background: currentColor;
  opacity: 0.4;
  transition: height 0.08s linear, opacity 0.18s var(--ease);
}

.wave--on .wave__bar {
  opacity: 0.92;
}
</style>
