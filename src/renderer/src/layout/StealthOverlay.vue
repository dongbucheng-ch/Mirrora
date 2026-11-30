<script setup lang="ts">
/** 布局层：隐身模式遮罩。截屏/录屏时挡住内容。 */
</script>

<template>
  <div class="stealth">
    <div class="stealth__inner">
      <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
        <path
          d="M2.6 12S6 5.6 12 5.6 21.4 12 21.4 12 18 18.4 12 18.4 2.6 12 2.6 12Z"
          fill="none"
          stroke="currentColor"
          stroke-width="1.6"
          stroke-linejoin="round"
        />
        <circle cx="12" cy="12" r="3.1" fill="none" stroke="currentColor" stroke-width="1.6" />
        <path d="M4 20 20 4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
      </svg>
      <span class="stealth__title">隐身模式已开启</span>
      <span class="stealth__desc">截屏与录屏时内容会被遮挡。在设置中关闭即可恢复。</span>
    </div>
  </div>
</template>

<style scoped>
.stealth {
  position: absolute;
  inset: 0;
  z-index: 100;
  display: grid;
  place-items: center;
  background: var(--scrim);
  backdrop-filter: blur(28px) saturate(50%);
  -webkit-backdrop-filter: blur(28px) saturate(50%);
}

.stealth__inner {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 7px;
  color: var(--text-2);
  text-align: center;
  padding: 24px;
}

.stealth__title {
  margin-top: 4px;
  font-size: 13.5px;
  font-weight: 500;
  color: var(--text-1);
}

.stealth__desc {
  font-size: 12px;
  max-width: 260px;
  line-height: 1.55;
  color: var(--text-2);
}
</style>
