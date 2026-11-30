<script setup lang="ts">
/** 滑杆：原生 range 重绘。左侧已填充部分用 accent，右侧为低透明白。 */
const props = defineProps<{
  modelValue: number
  min?: number
  max?: number
  step?: number
  suffix?: string
  format?: (v: number) => string
}>()
const emit = defineEmits<{ (e: 'update:modelValue', v: number): void }>()

function onInput(e: Event): void {
  emit('update:modelValue', Number((e.target as HTMLInputElement).value))
}

function pct(): number {
  const min = props.min ?? 0
  const max = props.max ?? 1
  return ((props.modelValue - min) / (max - min)) * 100
}

function display(): string {
  return props.format ? props.format(props.modelValue) : String(props.modelValue) + (props.suffix ?? '')
}
</script>

<template>
  <div class="slider">
    <input
      class="slider__input"
      type="range"
      :min="min ?? 0"
      :max="max ?? 1"
      :step="step ?? 0.01"
      :value="modelValue"
      :style="{ '--pct': pct() + '%' }"
      @input="onInput"
    />
    <span class="slider__val tnum">{{ display() }}</span>
  </div>
</template>

<style scoped>
.slider {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
}

.slider__input {
  flex: 1 1 auto;
  appearance: none;
  -webkit-appearance: none;
  height: 4px;
  border-radius: 2px;
  background: linear-gradient(
    to right,
    var(--accent) 0%,
    var(--accent) var(--pct),
    rgba(255, 255, 255, 0.14) var(--pct),
    rgba(255, 255, 255, 0.14) 100%
  );
  outline: none;
  cursor: pointer;
}

.slider__input::-webkit-slider-thumb {
  appearance: none;
  -webkit-appearance: none;
  width: 15px;
  height: 15px;
  border-radius: 50%;
  background: #fff;
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.45);
  transition: transform 0.16s var(--ease);
}

.slider__input:active::-webkit-slider-thumb {
  transform: scale(1.14);
}

.slider__val {
  flex: 0 0 auto;
  min-width: 42px;
  text-align: right;
  font-size: 12px;
  color: var(--text-2);
}
</style>
