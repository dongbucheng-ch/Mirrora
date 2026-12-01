<script setup lang="ts">
const props = defineProps<{
  modelValue: number
  min?: number
  max?: number
  step?: number
  suffix?: string
  format?: (v: number) => string
  disabled?: boolean
}>()
const emit = defineEmits<{ (e: 'update:modelValue', v: number): void }>()

function onInput(e: Event): void {
  if (props.disabled) return
  emit('update:modelValue', Number((e.target as HTMLInputElement).value))
}

function pct(): number {
  const min = props.min ?? 0
  const max = props.max ?? 1
  return ((props.modelValue - min) / (max - min)) * 100
}

function display(): string {
  return props.format
    ? props.format(props.modelValue)
    : String(props.modelValue) + (props.suffix ?? '')
}
</script>

<template>
  <div class="slider" :class="{ 'slider--disabled': disabled }">
    <input
      class="slider__input"
      :disabled="disabled"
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
.slider--disabled {
  opacity: 0.5;
  pointer-events: none;
}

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
    var(--track) var(--pct),
    var(--track) 100%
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
  background: var(--control-knob);
  box-shadow: var(--knob-shadow-lg);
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
