<script setup lang="ts">
/**
 * 顶部栏 —— 参照 VS Code 的 Title Bar。
 *
 * VS Code 的顶部只有：窗口控制（macOS 红绿灯在左）+ 命令中心 + 窗口布局按钮。
 * 导航图标全部在左侧 Activity Bar，不在这里。
 *
 * 所以这里只留：
 *   左  会话名 + 进度（相当于 VS Code 的"当前文件路径"）
 *   中  可拖动的空白
 *   右  填充屏幕按钮（相当于 VS Code 的窗口布局切换）
 */
import type { ThemeMode } from '../types'

const props = withDefaults(
  defineProps<{
    sessionName: string
    phaseLabel: string
    idx: number
    total: number
    elapsed: string
    theme: ThemeMode
    fullscreen: boolean
    /**
     * 隐藏左侧上下文（会话名 + 阶段 + 计时）。
     * 用在非面试页：没有面试上下文时，显示"未选择会话 · 自我介绍 1/8 · 00:00"
     * 全是无意义默认值，是噪音。右侧按钮仍然保留。
     */
    hideContext?: boolean
    /**
     * 最小模式：上下文和右侧按钮都不显示，只剩窗口控制区与拖动区。
     * 比 hideContext 更彻底，用于确实什么都不该有的极端场景。
     */
    minimal?: boolean
  }>(),
  { hideContext: false, minimal: false }
)

const emit = defineEmits<{
  (e: 'toggle-fullscreen'): void
}>()

/**
 * macOS 红绿灯让位：x=18 起点，三个按钮组宽约 62px，留 10px 呼吸 → 72px。
 * 在浏览器预览时没有红绿灯，不预留。
 */
const isMac = typeof window !== 'undefined' && window.electron?.process?.platform === 'darwin'
</script>

<template>
  <header class="bar" :class="{ 'bar--mac': isMac }">
    <!-- 左：当前上下文（对应 VS Code 的面包屑） -->
    <div v-if="!minimal && !hideContext" class="ctx">
      <span class="ctx__name">{{ sessionName }}</span>
      <span class="ctx__sep">·</span>
      <span class="ctx__meta tnum">{{ phaseLabel }} {{ idx }}/{{ total }} · {{ elapsed }}</span>
    </div>

    <span class="spacer" />

    <!-- 右：窗口行为（minimal 模式下不显示，避免"能点但无意义"） -->
    <div v-if="!minimal" class="actions">
      <button
        class="ico tap"
        :title="fullscreen ? '退出填充（⌘⇧F）' : '填充屏幕（⌘⇧F）'"
        @click="emit('toggle-fullscreen')"
      >
        <svg v-if="!fullscreen" viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
          <path d="M7.2 3.6H3.6v3.6M12.8 3.6h3.6v3.6M7.2 16.4H3.6v-3.6M12.8 16.4h3.6v-3.6" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
        <svg v-else viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
          <path d="M3.6 7.2h3.6V3.6M16.4 7.2h-3.6V3.6M3.6 12.8h3.6v3.6M16.4 12.8h-3.6v3.6" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
      </button>
    </div>
  </header>
</template>

<style scoped>
.bar {
  display: flex;
  align-items: center;
  gap: 10px;
  height: var(--titlebar-h);
  padding: 0 10px 0 14px;
  flex: 0 0 auto;
  min-width: 0;
  -webkit-app-region: drag;
  border-bottom: 1px solid var(--stroke-1);
  background: var(--bg-panel);
}

/* macOS 红绿灯让位。按实测重算：
   红灯左边缘 11pt + 按钮组宽 59pt = 右边缘 70pt，再留 12pt 呼吸 → 82px。 */
.bar--mac {
  padding-left: 82px;
}

/*
 * 拖动区域规则（易错点）：
 *   默认整条可拖，只把"能点的东西"排除。
 *   千万不要写 .bar > * { no-drag } —— 那会把占满剩余空间的 .spacer
 *   也设成不可拖，结果只有左右 padding 那一小条能拖窗口。
 */
.actions,
.ico {
  -webkit-app-region: no-drag;
}

/* 左侧上下文：名字亮、元信息弱，两级就够 */
.ctx {
  display: flex;
  align-items: baseline;
  gap: 7px;
  min-width: 0;
  flex: 0 1 auto;
}

.ctx__name {
  font-size: 12px;
  font-weight: 500;
  color: var(--text-1);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 240px;
}

.ctx__sep {
  color: var(--text-4);
  font-size: 11px;
}

.ctx__meta {
  font-size: 11.5px;
  color: var(--text-3);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.spacer {
  flex: 1 1 auto;
  height: 100%;
}

.actions {
  display: flex;
  align-items: center;
  gap: 1px;
  flex: 0 0 auto;
}

.ico {
  display: grid;
  place-items: center;
  width: 26px;
  height: 26px;
  border-radius: 6px;
  color: var(--text-3);
}

.ico:hover {
  background: var(--chip);
  color: var(--text-1);
}

/* 窄窗隐藏元信息 */
@media (max-width: 620px) {
  .ctx__meta,
  .ctx__sep {
    display: none;
  }
  .ctx__name {
    max-width: 150px;
  }
}
</style>
