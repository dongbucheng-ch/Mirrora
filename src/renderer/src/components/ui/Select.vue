<script setup lang="ts">
import { ref, computed, onBeforeUnmount, onMounted } from 'vue'

const props = defineProps<{
  modelValue: string
  options: { value: string; label: string }[]
  disabled?: boolean
}>()
const emit = defineEmits<{ (e: 'update:modelValue', v: string): void }>()

const open = ref(false)
const root = ref<HTMLElement | null>(null)

const current = computed(
  () => props.options.find((o) => o.value === props.modelValue)?.label ?? props.modelValue
)

function pick(v: string): void {
  if (props.disabled) return
  emit('update:modelValue', v)
  open.value = false
}

function onDocClick(e: MouseEvent): void {
  if (!root.value?.contains(e.target as Node)) open.value = false
}

onMounted(() => document.addEventListener('click', onDocClick))
onBeforeUnmount(() => document.removeEventListener('click', onDocClick))
</script>

<template>
  <div ref="root" class="sel" :class="{ 'sel--disabled': disabled }">
    <button
      class="sel__btn tap"
      :class="{ 'sel__btn--open': open }"
      :disabled="disabled"
      @click="open = !disabled && !open"
    >
      <span class="sel__label">{{ current }}</span>
      <svg class="sel__chev" viewBox="0 0 12 12" width="11" height="11" aria-hidden="true">
        <path
          d="m2.6 4.6 3.4 3.4 3.4-3.4"
          fill="none"
          stroke="currentColor"
          stroke-width="1.6"
          stroke-linecap="round"
        />
      </svg>
    </button>

    <Transition name="pop">
      <ul v-if="open" class="sel__menu">
        <li
          v-for="o in options"
          :key="o.value"
          class="sel__item"
          :class="{ 'sel__item--on': o.value === modelValue }"
          @click="pick(o.value)"
        >
          <span>{{ o.label }}</span>
          <svg
            v-if="o.value === modelValue"
            viewBox="0 0 14 14"
            width="13"
            height="13"
            aria-hidden="true"
          >
            <path
              d="m2.8 7.4 2.8 2.8 5.8-6"
              fill="none"
              stroke="currentColor"
              stroke-width="1.8"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
        </li>
      </ul>
    </Transition>
  </div>
</template>

<style scoped>
.sel--disabled {
  opacity: 0.5;
  pointer-events: none;
}

.sel {
  position: relative;
  flex: 0 0 auto;
}

.sel__btn {
  display: flex;
  align-items: center;
  gap: 6px;
  height: 30px;
  padding: 0 10px;
  border-radius: var(--r-chip);
  background: var(--chip);
  border: 1px solid var(--stroke-1);
  color: var(--text-1);
  font-size: 13px;
  white-space: nowrap;
}

.sel__btn:hover {
  background: var(--chip-hover);
}

.sel__btn--open {
  border-color: var(--accent-line);
}

.sel__chev {
  color: var(--text-3);
  transition: transform 0.24s var(--ease);
}

.sel__btn--open .sel__chev {
  transform: rotate(180deg);
}

.sel__menu {
  position: absolute;
  z-index: 60;
  top: calc(100% + 6px);
  right: 0;
  min-width: 100%;
  max-height: 260px;
  overflow-y: auto;
  margin: 0;
  padding: 5px;
  list-style: none;
  border-radius: var(--r-block);
  background: var(--overlay-strong);
  backdrop-filter: blur(24px) saturate(160%);
  -webkit-backdrop-filter: blur(24px) saturate(160%);
  border: 1px solid var(--stroke-2);
  box-shadow: var(--pop-shadow-strong);
}

.sel__item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  height: 30px;
  padding: 0 9px;
  border-radius: 8px;
  font-size: 13px;
  color: var(--text-2);
  white-space: nowrap;
}

.sel__item:hover {
  background: var(--chip-hover);
  color: var(--text-1);
}

.sel__item--on {
  color: var(--accent-hi);
}

.pop-enter-active,
.pop-leave-active {
  transition:
    opacity 0.16s var(--ease),
    transform 0.16s var(--ease);
}

.pop-enter-from,
.pop-leave-to {
  opacity: 0;
  transform: translateY(-4px) scale(0.98);
}
</style>
