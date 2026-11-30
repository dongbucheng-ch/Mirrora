<script setup lang="ts">
/** 设置分组：卡片 + 组标题 + 分隔线由行自身负责 */
defineProps<{ title?: string; desc?: string }>()
</script>

<template>
  <section class="group">
    <header v-if="title" class="group__head">
      <h3 class="group__title">{{ title }}</h3>
      <p v-if="desc" class="group__desc">{{ desc }}</p>
    </header>
    <div class="group__card">
      <slot />
    </div>
  </section>
</template>

<style scoped>
.group {
  margin-bottom: 26px;
}

.group__head {
  padding: 0 4px 9px;
}

.group__title {
  margin: 0;
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--text-3);
}

.group__desc {
  margin: 5px 0 0;
  font-size: 12px;
  color: var(--text-3);
}

.group__card {
  border-radius: var(--r-card);
  background: var(--bg-inset);
  border: 1px solid var(--stroke-1);
  overflow: hidden;
}
</style>
