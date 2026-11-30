<script setup lang="ts">
defineProps<{
  title: string
  desc?: string
  block?: boolean
  danger?: boolean
}>()
</script>

<template>
  <div class="row" :class="{ 'row--block': block, 'row--danger': danger }">
    <div class="row__text">
      <span class="row__title">{{ title }}</span>
      <span v-if="desc" class="row__desc">{{ desc }}</span>
    </div>
    <div class="row__ctl">
      <slot />
    </div>
  </div>
</template>

<style scoped>
.row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 20px;
  min-height: 54px;
  padding: 10px 14px;
  border-radius: var(--r-block);
  transition: background-color 0.16s var(--ease);
}

.row:hover {
  background: rgba(255, 255, 255, 0.028);
}

.row--block {
  flex-direction: column;
  align-items: stretch;
  gap: 10px;
}

.row--block .row__ctl {
  justify-content: flex-start;
}

.row__text {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}

.row__title {
  font-size: 13.5px;
  font-weight: 500;
  color: var(--text-1);
  letter-spacing: -0.005em;
}

.row--danger .row__title {
  color: var(--danger);
}

.row__desc {
  font-size: 12px;
  line-height: 1.45;
  color: var(--text-3);
}

.row__ctl {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 0 0 auto;
}
</style>
