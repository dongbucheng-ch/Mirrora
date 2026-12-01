<script setup lang="ts">
import { computed, onMounted } from 'vue'
import { sessions, selectSession, removeSession, activeId } from '../stores/sessions'
import { state, loadProfiles } from '../stores/documents'
import type { InterviewSession } from '../types'
import { legacyStateBadge } from '../lib/legacy'

const emit = defineEmits<{
  (e: 'start', id: string): void
  (e: 'new'): void
  (e: 'open-rag', id: string): void
}>()

const sorted = computed(() => [...sessions.value].sort((a, b) => b.updatedAt - a.updatedAt))

const readyCount = computed(() => sessions.value.filter((s) => s.status === 'ready').length)

async function confirmRemove(s: InterviewSession): Promise<void> {
  const ok = window.confirm(
    `删除「${s.name}」？\n\n这会同时删除该档案下的 ${s.docs.jd + s.docs.resume + s.docs.extra} 份资料、\n所有切片与索引，无法撤销。`
  )
  if (ok) await removeSession(s.id)
}

function ago(ts: number): string {
  const m = Math.floor((Date.now() - ts) / 60000)
  if (m < 1) return '刚刚'
  if (m < 60) return m + ' 分钟前'
  const h = Math.floor(m / 60)
  if (h < 24) return h + ' 小时前'
  const d = Math.floor(h / 24)
  return d === 1 ? '昨天' : d + ' 天前'
}

function enter(s: InterviewSession): void {
  selectSession(s.id)
  emit('start', s.id)
}

function docTotal(s: InterviewSession): number {
  return s.docs.jd + s.docs.resume + s.docs.extra
}

onMounted(() => {
  if (!state.profiles.length) void loadProfiles()
})

function retryLoad(): void {
  void loadProfiles()
}
</script>

<template>
  <div class="page scroll-thin">
    <div class="inner">
      <header class="hero">
        <h1 class="hero__title">mirrora</h1>
        <p class="hero__sub">
          面试陪练 · {{ sessions.length }} 个档案
          <template v-if="readyCount">，{{ readyCount }} 个可以直接开始</template>
        </p>
      </header>

      <div class="grid">
        <section class="col">
          <h2 class="col__title">启动</h2>

          <button class="act act--primary" @click="emit('new')">
            <span class="act__ico act__ico--accent">
              <svg viewBox="0 0 18 18" width="15" height="15" aria-hidden="true">
                <path
                  d="M9 3.6v10.8M3.6 9h10.8"
                  stroke="currentColor"
                  stroke-width="1.8"
                  stroke-linecap="round"
                />
              </svg>
            </span>
            <span class="act__body">
              <span class="act__text">新建面试</span>
              <span class="act__hint">上传 JD、简历、资料，命名后开始</span>
            </span>
          </button>

          <button class="act" @click="emit('open-rag', activeId ?? '')">
            <span class="act__ico">
              <svg viewBox="0 0 18 18" width="15" height="15" aria-hidden="true">
                <path
                  d="M9 2.8 14.8 6v6L9 15.2 3.2 12V6L9 2.8Z"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.4"
                  stroke-linejoin="round"
                />
                <path
                  d="M3.2 6 9 9l5.8-3M9 9v6.2"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.4"
                  stroke-linejoin="round"
                />
              </svg>
            </span>
            <span class="act__body">
              <span class="act__text">资料库</span>
              <span class="act__hint">管理所有会话的 JD、简历与问答</span>
            </span>
          </button>

          <button class="act" @click="emit('new')">
            <span class="act__ico">
              <svg viewBox="0 0 18 18" width="15" height="15" aria-hidden="true">
                <path
                  d="M9 3.2a3.2 3.2 0 1 1 0 6.4 3.2 3.2 0 0 1 0-6.4ZM3.2 15.4c0-2.6 2.6-4.4 5.8-4.4s5.8 1.8 5.8 4.4"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.4"
                  stroke-linecap="round"
                />
              </svg>
            </span>
            <span class="act__body">
              <span class="act__text">从简历模板开始</span>
              <span class="act__hint">还没有简历？套一份结构再填</span>
            </span>
          </button>

          <p class="footnote">
            需要 JD 与简历各一份才能开始；问答库可选，但有它评分才有标准答案可对照。
          </p>
        </section>

        <section class="col">
          <h2 class="col__title">最近</h2>

          <div v-if="state.error" class="empty">
            <span class="empty__title">本地引擎出错</span>
            <span class="empty__desc">{{ state.error }}</span>
            <button type="button" class="retry-btn" @click="retryLoad">重试</button>
          </div>

          <div v-else-if="state.loading && !sorted.length" class="empty">
            <span class="empty__title">正在加载…</span>
          </div>

          <div v-else-if="!sorted.length" class="empty">
            <span class="empty__title">还没有档案</span>
            <span class="empty__desc"
              >点左边「新建面试」开始。第一次会引导你上传 JD、简历与问答资料。</span
            >
          </div>

          <ul v-else class="list">
            <li
              v-for="s in sorted"
              :key="s.id"
              class="row"
              :class="{ 'row--active': s.id === activeId }"
              @click="enter(s)"
            >
              <div class="row__main">
                <div class="row__top">
                  <span class="row__name">{{ s.name }}</span>
                  <span v-if="s.status === 'ready'" class="badge badge--ok">就绪</span>
                  <span
                    v-if="legacyStateBadge(s.status)"
                    class="badge badge--legacy"
                    :title="legacyStateBadge(s.status)?.description"
                  >
                    {{ legacyStateBadge(s.status)?.label }}
                  </span>
                  <span v-else class="badge">草稿</span>
                </div>
                <div class="row__meta tnum">
                  {{ s.role || '未填岗位' }} · {{ docTotal(s) }} 份资料
                </div>
              </div>

              <div class="row__side">
                <span class="row__time">{{ ago(s.updatedAt) }}</span>
                <button class="row__del" title="删除档案" @click.stop="confirmRemove(s)">
                  <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true">
                    <path
                      d="M3.4 4.6h9.2M6.4 4.6V3.4h3.2v1.2M4.8 4.6l.6 8h5.2l.6-8"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="1.3"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                    />
                  </svg>
                </button>
              </div>
            </li>
          </ul>
        </section>
      </div>
    </div>
  </div>
</template>

<style scoped>
.page {
  flex: 1 1 auto;
  min-height: 0;
}

.inner {
  max-width: 940px;
  margin: 0 auto;
  padding: 28px 40px 56px;
}

.hero {
  padding: 8px 0 42px;
}

.hero__title {
  margin: 0;
  font-size: 32px;
  font-weight: 700;
  letter-spacing: -0.032em;
  color: var(--text-1);
}

.hero__sub {
  margin: 8px 0 0;
  font-size: 13px;
  color: var(--text-2);
}

.grid {
  display: grid;
  grid-template-columns: 1fr 1.1fr;
  gap: 64px;
  align-items: start;
}

@media (max-width: 720px) {
  .grid {
    grid-template-columns: 1fr;
    gap: 28px;
  }
}

.col__title {
  margin: 0 0 14px;
  font-size: 14.5px;
  font-weight: 600;
  letter-spacing: -0.01em;
  color: var(--text-1);
}

.act {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  padding: 11px 12px;
  border-radius: var(--r-block);
  text-align: left;
  color: var(--text-2);
  transition:
    background-color 0.16s var(--ease),
    color 0.16s var(--ease);
}

.act:hover {
  background: var(--hover-row);
  color: var(--text-1);
}

.act--primary {
  background: var(--chip);
  border: 1px solid var(--stroke-2);
}

.act--primary:hover {
  background: var(--chip-hover);
  border-color: var(--stroke-3);
}

.act__ico {
  display: grid;
  place-items: center;
  width: 30px;
  height: 30px;
  flex: 0 0 auto;
  border-radius: 8px;
  background: var(--chip);
  color: var(--text-2);
}

.act__ico--accent {
  background: var(--accent);
  color: var(--accent-ink);
}

.act__body {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.act__text {
  font-size: 14px;
  font-weight: 500;
  color: var(--text-1);
}

.act__hint {
  display: block;
  margin-top: 2px;
  font-size: 11.5px;
  line-height: 1.5;
  color: var(--text-3);
}

.list {
  margin: 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.row {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 9px 11px;
  border-radius: var(--r-chip);
  transition: background-color 0.15s var(--ease);
}

.row:hover {
  background: var(--hover-row);
}

.row--active {
  background: var(--accent-dim);
}

.row__main {
  min-width: 0;
  flex: 1 1 auto;
}

.row__top {
  display: flex;
  align-items: center;
  gap: 8px;
}

.row__name {
  font-size: 13.5px;
  font-weight: 500;
  color: var(--text-1);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.badge {
  flex: 0 0 auto;
  height: 17px;
  padding: 0 6px;
  display: inline-flex;
  align-items: center;
  border-radius: 4px;
  font-size: 10.5px;
  font-weight: 600;
  background: var(--chip);
  color: var(--text-3);
}

.retry-btn {
  margin-top: 8px;
  padding: 4px 12px;
  border-radius: var(--r-chip);
  background: var(--chip-hover);
  font-size: 12px;
}

.badge--legacy {
  background: var(--surface-2);
  opacity: 0.75;
}
.badge--ok {
  background: color-mix(in srgb, var(--ok) 16%, transparent);
  color: var(--ok);
}

.row__meta {
  margin-top: 2px;
  font-size: 11.5px;
  color: var(--text-3);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.row__side {
  display: flex;
  align-items: center;
  gap: 6px;
  flex: 0 0 auto;
}

.row__time {
  font-size: 11px;
  color: var(--text-4);
  white-space: nowrap;
}

.row__del {
  display: grid;
  place-items: center;
  width: 24px;
  height: 24px;
  border-radius: 6px;
  color: var(--text-4);
  opacity: 0;
  transition:
    opacity 0.15s var(--ease),
    background-color 0.15s var(--ease);
}

.row:hover .row__del {
  opacity: 1;
}

.row__del:hover {
  background: color-mix(in srgb, var(--danger) 14%, transparent);
  color: var(--danger);
}

.footnote {
  margin: 22px 0 0;
  padding-left: 11px;
  border-left: 2px solid var(--stroke-2);
  font-size: 11.5px;
  line-height: 1.62;
  color: var(--text-3);
}
</style>
