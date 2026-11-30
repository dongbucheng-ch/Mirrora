<script setup lang="ts">
/**
 * 一条「轮次」—— 这是本风格的核心结构。
 *
 * 参考图里没有气泡，靠三件事区分说话人：
 *   1. 员工位置：面试官在左，你在右（右对齐胶囊）
 *   2. 网格线：左侧一条 1px 竖线贯穿面试官正文（"引用栏"）
 *   3. 文字亮度：面试官正文 --text-1，元信息 --text-3
 *
 * 所以一个 turn 渲染成：
 *   [圆形头像/题号]  标题行（阶段 · 题号 · 时长 · 折叠箭头）
 *   │               正文（面试官的话）
 *   │               你的回答 → 右对齐胶囊按钮
 */
import { ref, computed } from 'vue'
import type { Message } from '../types'
import { PHASE_META } from '../types'

const props = defineProps<{ message: Message; index: number }>()

const collapsed = ref(false)
const isMe = computed(() => props.message.role === 'candidate')
const meta = computed(() => (props.message.phase ? PHASE_META[props.message.phase] : null))

/**
 * 把正文按「引用范围」切成三段，中间那段加高亮。
 * 用途：报告里点证据 → 回到这题，把面试官引用的那句话高亮出来。
 * 用纯字符串切分，不引 markdown 解析器。
 */
const segments = computed(() => {
  const t = props.message.text
  const q = props.message.highlight
  if (!q) return [{ text: t, mark: false }]
  const i = t.indexOf(q)
  if (i < 0) return [{ text: t, mark: false }]
  return [
    { text: t.slice(0, i), mark: false },
    { text: q, mark: true },
    { text: t.slice(i + q.length), mark: false }
  ]
})
</script>

<template>
  <!-- 你的发言：右对齐胶囊，模仿参考图里的 "Get a detailed report" -->
  <div v-if="isMe" class="mine">
    <div class="mine__bubble">
      <p class="mine__text">{{ message.text }}</p>
      <span v-if="message.confidence !== undefined && message.confidence < 0.5" class="mine__warn">
        识别可能有误
      </span>
    </div>
  </div>

  <!-- 面试官发言：头像 + 引用栏 + 正文 -->
  <section v-else class="theirs">
    <button class="theirs__head tap" @click="collapsed = !collapsed">
      <!-- 圆形头像：录制中显示转圈，其余显示题号 -->
      <span class="avatar" :class="{ 'avatar--live': message.streaming }">
        <span v-if="!message.streaming" class="avatar__num tnum">{{
          String(message.turn ?? index).padStart(2, '0')
        }}</span>
        <span v-else class="avatar__ring" />
      </span>

      <span class="theirs__title">{{ meta?.label ?? '提问' }}</span>

      <span v-if="message.turn" class="chip-sm tnum">第 {{ message.turn }} 题</span>

      <svg class="theirs__chev" :class="{ 'theirs__chev--up': !collapsed }" viewBox="0 0 12 12" width="11" height="11" aria-hidden="true">
        <path d="m2.6 4.6 3.4 3.4 3.4-3.4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />
      </svg>
    </button>

    <div class="theirs__body" :class="{ 'theirs__body--collapsed': collapsed }">
      <p class="theirs__text">
        <template v-if="!message.streaming">
          <span
            v-for="(seg, i) in segments"
            :key="i"
            :class="{ 'hl': seg.mark }"
            >{{ seg.text }}</span
          >
        </template>
        <template v-else>{{ message.text }}</template>
        <span v-if="message.streaming" class="caret" />
      </p>
    </div>
  </section>
</template>

<style scoped>
/* ---------- 你的发言 ---------- */
.mine {
  display: flex;
  justify-content: flex-end;
  padding: 4px 0;
  animation: rise 0.34s var(--ease);
}

/* 右对齐胶囊：宽度随内容，上限 82% —— 对应参考图右侧的短胶囊 */
/* 关键：用 fit-content 让胶囊宽度跟随文字，而不是撑满 82% */
.mine__bubble {
  width: fit-content;
  max-width: 78%;
  padding: 10px 15px;
  border-radius: 18px;
  background: var(--bg-elevated);
  border: 1px solid var(--stroke-1);
  color: var(--text-1);
  font-size: 14px;
  line-height: 1.5;
  letter-spacing: -0.005em;
}

.mine__text {
  margin: 0;
  white-space: pre-wrap;
}

.mine__warn {
  display: inline-block;
  margin-top: 6px;
  font-size: 11px;
  color: var(--warn);
}

/* ---------- 面试官发言 ---------- */
.theirs {
  padding: 10px 0 14px;
  animation: rise 0.34s var(--ease);
}

.theirs__head {
  display: flex;
  align-items: center;
  gap: 9px;
  width: 100%;
  height: 28px;
  border-radius: var(--r-chip);
  color: var(--text-2);
}

.theirs__head:hover {
  color: var(--text-1);
}

/* 头像：24px 圆，虚线描边 */
.avatar {
  position: relative;
  display: grid;
  place-items: center;
  width: 24px;
  height: 24px;
  border-radius: 50%;
  border: 1px dashed var(--stroke-3);
  color: var(--text-3);
  flex: 0 0 auto;
}

.avatar--live {
  border-color: var(--accent);
}

.avatar__num {
  font-size: 10px;
  font-weight: 600;
  letter-spacing: 0;
}

/* 生成中的旋转弧 */
.avatar__ring {
  width: 14px;
  height: 14px;
  border-radius: 50%;
  border: 1.6px solid transparent;
  border-top-color: var(--accent);
  border-right-color: var(--accent);
  animation: spin 0.86s linear infinite;
}

.theirs__title {
  font-size: 14px;
  font-weight: 600;
  letter-spacing: -0.01em;
  color: var(--text-1);
}

.chip-sm {
  height: 20px;
  padding: 0 8px;
  display: inline-flex;
  align-items: center;
  border-radius: var(--r-pill);
  background: var(--chip);
  color: var(--text-2);
  font-size: 11.5px;
  font-weight: 500;
}

.theirs__chev {
  margin-left: auto;
  color: var(--text-3);
  transition: transform 0.26s var(--ease);
}

.theirs__chev--up {
  transform: rotate(180deg);
}

/* 正文：左侧 1px 竖线，缩进对齐标题文字 */
.theirs__body {
  position: relative;
  margin: 4px 0 0 11.5px;
  padding: 2px 0 0 20px;
  border-left: 1px solid var(--stroke-2);
  overflow: hidden;
  transition: max-height 0.32s var(--ease), opacity 0.24s var(--ease);
}

.theirs__body--collapsed {
  max-height: 0 !important;
  opacity: 0;
}

.theirs__text {
  margin: 0;
  font-size: 14.5px;
  line-height: 1.62;
  letter-spacing: -0.005em;
  color: var(--text-1);
  white-space: pre-wrap;
  user-select: text;
}

/* 引用高亮：蓝色底 + 蓝色字，与参照图的选中态一致 */
.hl {
  background: rgba(74, 158, 255, 0.18);
  color: var(--accent-hi);
  border-radius: 4px;
  padding: 1px 2px;
  margin: 0 -2px;
  box-decoration-break: clone;
  -webkit-box-decoration-break: clone;
}

.caret {
  display: inline-block;
  width: 2px;
  height: 1em;
  margin-left: 1px;
  vertical-align: -0.16em;
  background: var(--accent);
  animation: blink 1s step-end infinite;
}

/* 只动 transform，不动 opacity。
   原因：动画若因窗口在后台 / 合成器休眠而不推进，from 帧的 opacity:0 会让内容
   永久看不见。位移的入场感保留，可见性不受动画时钟影响。 */
@keyframes rise {
  from {
    transform: translateY(6px);
  }
  to {
    transform: translateY(0);
  }
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}

@keyframes blink {
  0%,
  100% {
    opacity: 1;
  }
  50% {
    opacity: 0;
  }
}
</style>
