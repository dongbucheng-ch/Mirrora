<script setup lang="ts">
/**
 * 页面级错误边界。
 *
 * ── 为什么需要它 ────────────────────────────────────────────
 * Vue 的默认行为：组件 setup() 抛异常 → 该组件渲染失败 → 整棵子树空白。
 * 实测过一次真实的坑（InterviewPage 的 TDZ）：点击会话后 URL 变了、
 * 标题栏也变了，但 main 区一片空白 —— 用户完全不知道发生了什么，
 * 也退不出去（没有返回按钮，因为那也在崩掉的子树里）。
 *
 * ── 为什么是 onErrorCaptured 而不是 app.config.errorHandler ──
 *   errorHandler 是全局兜底，触发时组件树已经损毁，只能打日志。
 *   onErrorCaptured 在祖先组件里拦得住，且返回 false 可阻止继续冒泡 ——
 *   这样边界能自己接管"显示什么"，页面不会被 Vue 卸载成空白。
 *
 * ── 为什么必须提供出口而不是只显示错误文字 ──────────────────
 *   错误分三类，处理方式不同：
 *     暂时性（引擎重启、网络抖动）→ 重试有意义
 *     永久性（代码 bug、坏数据）  → 重试无意义，要能切走
 *   只显示文字的话，永久性错误会把用户困死在这一页。
 *   所以给两个按钮：重试 / 回到会话列表。
 *
 * ── 为什么有重试上限 ───────────────────────────────────────
 *   如果崩溃是确定性的（同一份数据每次都崩），重试就是死循环。
 *   超过 MAX_RETRY 后把"重试"换成"回到会话列表"，强制走恢复路径。
 */
import { ref, onErrorCaptured } from 'vue'

const MAX_RETRY = 3

const error = ref<{ message: string; stack?: string } | null>(null)
const retryCount = ref(0)
/** 变更它会迫使 Vue 重建子树（配合 :key） */
const retryToken = ref(0)

/** 展开/折叠技术细节。默认折叠 —— 普通用户不需要看堆栈 */
const showDetail = ref(false)

onErrorCaptured((err) => {
  const e = err as Error
  error.value = {
    message: e?.message ?? String(err),
    stack: e?.stack
  }
  retryCount.value += 1

  // 打一份到主进程日志（开发期可见，见 src/main/index.ts 的 console 转发）
  console.error('[ErrorBoundary] 页面渲染失败', error.value.message)

  // 返回 false 阻止继续向上冒泡到 app.config.errorHandler，
  // 避免同一条错误被处理两次
  return false
})

function retry(): void {
  if (retryCount.value > MAX_RETRY) return
  error.value = null
  showDetail.value = false
  retryToken.value += 1
}

function reset(): void {
  // 恢复动作由父组件通过 reset 事件处理（通常是切回会话列表）
  error.value = null
  showDetail.value = false
  retryCount.value = 0
  emit('reset')
}

const emit = defineEmits<{ (e: 'reset'): void }>()

/** 供父组件在视图切换时清除错误状态 */
function clear(): void {
  error.value = null
  showDetail.value = false
  retryCount.value = 0
}

defineExpose({ clear, retryToken })
</script>

<template>
  <template v-if="!error">
    <slot />
  </template>

  <div v-else class="boundary">
    <div class="boundary__card">
      <div class="boundary__icon" aria-hidden="true">
        <svg viewBox="0 0 20 20" width="20" height="20">
          <path
            d="M10 2.6 18 16.4H2L10 2.6Z"
            fill="none"
            stroke="currentColor"
            stroke-width="1.6"
            stroke-linejoin="round"
          />
          <path d="M10 8v3.4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />
          <circle cx="10" cy="13.6" r="0.9" fill="currentColor" />
        </svg>
      </div>

      <h2 class="boundary__title">这个页面出错了</h2>
      <p class="boundary__desc">界面渲染失败，其它功能不受影响。可以先重试，或回到会话列表。</p>

      <p class="boundary__msg">{{ error.message }}</p>

      <div class="boundary__actions">
        <button v-if="retryCount <= MAX_RETRY" class="btn btn--primary" @click="retry">
          重试{{ retryCount > 1 ? `（第 ${retryCount} 次）` : '' }}
        </button>
        <button class="btn" @click="reset">回到会话列表</button>
      </div>

      <button class="boundary__detail-toggle" @click="showDetail = !showDetail">
        {{ showDetail ? '隐藏技术细节' : '查看技术细节' }}
      </button>

      <pre v-if="showDetail && error.stack" class="boundary__stack">{{ error.stack }}</pre>
    </div>
  </div>
</template>

<style scoped>
.boundary {
  flex: 1 1 auto;
  display: grid;
  place-items: center;
  padding: 32px;
  min-height: 0;
  overflow: auto;
}

.boundary__card {
  max-width: 460px;
  width: 100%;
  text-align: center;
}

.boundary__icon {
  color: var(--danger);
  margin-bottom: 12px;
}

.boundary__title {
  margin: 0 0 6px;
  font-size: 15px;
  font-weight: 600;
  color: var(--text-1);
}

.boundary__desc {
  margin: 0 0 14px;
  font-size: 12.5px;
  color: var(--text-3);
  line-height: 1.6;
}

.boundary__msg {
  margin: 0 0 16px;
  padding: 8px 10px;
  border-radius: 7px;
  background: color-mix(in srgb, var(--danger) 10%, transparent);
  color: var(--danger);
  font-size: 11.5px;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  word-break: break-word;
  text-align: left;
}

.boundary__actions {
  display: flex;
  gap: 8px;
  justify-content: center;
  margin-bottom: 14px;
}

.boundary__detail-toggle {
  font-size: 11px;
  color: var(--text-4);
  text-decoration: underline;
  text-underline-offset: 2px;
}

.boundary__detail-toggle:hover {
  color: var(--text-2);
}

.boundary__stack {
  margin: 10px 0 0;
  padding: 10px;
  max-height: 220px;
  overflow: auto;
  border-radius: 7px;
  background: var(--chip);
  color: var(--text-3);
  font-size: 10.5px;
  line-height: 1.5;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  text-align: left;
  white-space: pre-wrap;
  word-break: break-word;
}
</style>
