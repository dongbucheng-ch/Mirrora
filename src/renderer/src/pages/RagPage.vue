<script setup lang="ts">
/**
 * RAG 资料库页 —— 所有会话共享的文档中心。
 *
 * 数据来源：Python 引擎（stores/documents.ts）。
 * 这个页面只做「把 store 的状态画出来 + 把手势变成 store 的方法调用」，
 * 不含业务判断（docs/17 的页面层约定）。
 */
import { ref, computed, onMounted, onUnmounted } from 'vue'
import type { DocKind } from '../types'
import {
  state,
  totals,
  activeProfile,
  loadProfiles,
  ingestDocuments,
  deleteDocument,
  createProfile
} from '../stores/documents'

const emit = defineEmits<{ (e: 'back'): void; (e: 'open-settings'): void }>()

const KIND_META: Record<DocKind, { label: string; tone: string }> = {
  jd: { label: 'JD', tone: 'accent' },
  resume: { label: '简历', tone: 'plain' },
  qa: { label: '问答', tone: 'ok' }
}

const STATUS_META: Record<string, { label: string; tone: string }> = {
  pending: { label: '等待中', tone: 'muted' },
  parsing: { label: '解析中', tone: 'busy' },
  chunking: { label: '切片中', tone: 'busy' },
  indexing: { label: '建索引', tone: 'busy' },
  ready: { label: '就绪', tone: 'ok' },
  failed: { label: '失败', tone: 'danger' }
}

const query = ref('')
const filter = ref<'all' | DocKind>('all')
/** 入库进度（0-100）。null 表示当前没有任务在跑。 */
const progress = ref<{ status: string; percent: number } | null>(null)
const busy = ref(false)

const filtered = computed(() => {
  const q = query.value.trim().toLowerCase()
  return state.documents.filter((d) => {
    if (filter.value !== 'all' && d.kind !== filter.value) return false
    if (!q) return true
    return d.filename.toLowerCase().includes(q)
  })
})

const FILTERS: { value: 'all' | DocKind; label: string }[] = [
  { value: 'all', label: '全部' },
  { value: 'jd', label: 'JD' },
  { value: 'resume', label: '简历' },
  { value: 'qa', label: '问答' }
]

/** 订阅入库进度。主进程推过来的是 { path, status, progress } */
let unsubscribe: (() => void) | null = null
onMounted(() => {
  unsubscribe = window.api.onDocProgress((e) => {
    progress.value = { status: e.status, percent: e.progress }
  })
  void loadProfiles()
})
onUnmounted(() => unsubscribe?.())

function ago(iso: string): string {
  // 引擎返回 ISO8601 带时区（'2026-11-27T01:49:13+08:00'）
  const ts = Date.parse(iso)
  if (Number.isNaN(ts)) return ''
  const h = Math.floor((Date.now() - ts) / 3600000)
  if (h < 1) return '刚刚'
  if (h < 24) return h + ' 小时前'
  const d = Math.floor(h / 24)
  return d === 1 ? '昨天' : d + ' 天前'
}

async function add(): Promise<void> {
  if (busy.value) return

  // 没有档案时先建一个 —— 否则引擎返回 NOT_FOUND
  if (!state.activeProfileId) {
    const ok = await createProfile('默认档案')
    if (!ok) return
  }

  const picked = await window.api.pickFiles()
  if (!picked.ok || picked.data.paths.length === 0) return

  busy.value = true
  progress.value = { status: 'parsing', percent: 0 }
  try {
    // TODO(界面): 让用户选 kind（JD/简历/问答）。当前统一按 resume 入库，
    // 用户可在行上看到类型标签。引擎支持三种 kind，只是这里还没做选择器。
    const res = await ingestDocuments('resume', picked.data.paths)
    if (!res.ok) state.error = res.message ?? '入库失败'
  } finally {
    busy.value = false
    progress.value = null
  }
}

async function remove(id: string): Promise<void> {
  await deleteDocument(id)
}
</script>

<template>
  <div class="page">
    <header class="head">
      <div class="head__left">
        <button class="back tap" title="返回" @click="emit('back')">
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
            <path
              d="M10 3.4 5.4 8l4.6 4.6"
              fill="none"
              stroke="currentColor"
              stroke-width="1.7"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
        </button>
        <div>
          <h1 class="head__title">RAG 资料库</h1>
          <p class="head__meta tnum">
            {{ totals.docs }} 份文档 · {{ totals.chunks }} 个切片
            <span v-if="totals.failed" class="head__warn">· {{ totals.failed }} 个失败</span>
          </p>
        </div>
      </div>

      <div class="head__right">
        <div class="search">
          <svg class="search__ico" viewBox="0 0 16 16" width="13" height="13" aria-hidden="true">
            <circle
              cx="7.2"
              cy="7.2"
              r="4.4"
              fill="none"
              stroke="currentColor"
              stroke-width="1.5"
            />
            <path
              d="m10.6 10.6 3 3"
              stroke="currentColor"
              stroke-width="1.5"
              stroke-linecap="round"
            />
          </svg>
          <input
            v-model="query"
            class="search__input"
            placeholder="搜索文档名或会话"
            spellcheck="false"
          />
        </div>
        <button class="btn btn--primary" :disabled="busy" @click="add">
          {{ busy ? '处理中…' : '＋ 添加资料' }}
        </button>
      </div>
    </header>

    <!-- 入库进度。只有 busy 时出现 -->
    <div v-if="progress" class="progress">
      <div class="progress__bar" :style="{ width: (progress.percent || 0) + '%' }" />
      <span class="progress__label">
        {{ STATUS_META[progress.status]?.label ?? progress.status }} {{ progress.percent }}%
      </span>
    </div>

    <!-- 引擎错误。不自动消失 —— 用户需要能读到失败原因 -->
    <div v-if="state.error" class="err">
      <span class="err__text">{{ state.error }}</span>
      <button class="err__close" @click="state.error = null">×</button>
    </div>

    <div class="filters">
      <button
        v-for="f in FILTERS"
        :key="f.value"
        class="filters__item"
        :class="{ 'filters__item--on': filter === f.value }"
        @click="filter = f.value"
      >
        {{ f.label }}
      </button>
      <span class="filters__gap" />
      <button class="filters__link" @click="emit('open-settings')">切片与检索设置 →</button>
    </div>

    <div class="content scroll-thin">
      <div v-if="state.loading && !state.documents.length" class="empty">
        <span class="empty__title">正在加载…</span>
      </div>

      <div v-else-if="!state.documents.length" class="empty">
        <span class="empty__title">还没有任何资料</span>
        <span class="empty__desc"
          >点右上角「添加资料」上传 JD / 简历 / 问答，支持 PDF、DOCX、Markdown、TXT。</span
        >
      </div>

      <div v-else-if="!filtered.length" class="empty">
        <span class="empty__title">没有匹配的文档</span>
        <span class="empty__desc">换个关键词或切换筛选条件。</span>
      </div>

      <ul v-else class="list">
        <li v-for="d in filtered" :key="d.id" class="row">
          <span class="row__badge" :data-tone="KIND_META[d.kind].tone">{{
            KIND_META[d.kind].label
          }}</span>
          <div class="row__main">
            <span class="row__name">{{ d.filename }}</span>
            <span class="row__meta tnum">
              {{ d.chunkCount }} 切片 · {{ d.charCount }} 字 · {{ ago(d.createdAt) }}
              <span
                class="row__status"
                :data-tone="STATUS_META[d.status]?.tone ?? 'muted'"
                :title="d.error ?? ''"
                >{{ STATUS_META[d.status]?.label ?? d.status }}</span
              >
            </span>
          </div>
          <button class="row__del tap" title="删除" @click="remove(d.id)">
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
        </li>
      </ul>
    </div>

    <footer class="foot">
      <span class="tiny">
        {{ activeProfile ? '当前档案：' + activeProfile.name : '未选择档案' }}
        · 入库自动建 BM25 索引 · 向量检索需在设置中开启
      </span>
    </footer>
  </div>
</template>

<style scoped>
.page {
  display: flex;
  flex-direction: column;
  flex: 1 1 auto;
  min-height: 0;
}

.head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  padding: 16px 22px 12px;
  flex: 0 0 auto;
}

.head__left {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  min-width: 0;
}

.back {
  display: grid;
  place-items: center;
  width: 26px;
  height: 26px;
  margin-top: 2px;
  border-radius: 7px;
  color: var(--text-3);
}

.back:hover {
  background: var(--chip);
  color: var(--text-1);
}

.head__title {
  margin: 0;
  font-size: 18px;
  font-weight: 600;
  letter-spacing: -0.02em;
}

.head__meta {
  margin: 3px 0 0;
  font-size: 11.5px;
  color: var(--text-3);
}

.head__right {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 0 0 auto;
}

.search {
  position: relative;
  display: flex;
  align-items: center;
}

.search__ico {
  position: absolute;
  left: 9px;
  color: var(--text-4);
  pointer-events: none;
}

.search__input {
  width: 200px;
  height: 30px;
  padding: 0 10px 0 28px;
  border-radius: 8px;
  background: var(--chip-input);
  border: 1px solid var(--stroke-1);
  color: var(--text-1);
  font: inherit;
  font-size: 12.5px;
  outline: none;
  user-select: text;
}

.search__input::placeholder {
  color: var(--text-4);
}

.search__input:focus {
  border-color: var(--accent-line);
}

/* 筛选 */
.filters {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 0 22px 10px;
  flex: 0 0 auto;
}

.filters__item {
  height: 25px;
  padding: 0 10px;
  border-radius: var(--r-pill);
  color: var(--text-3);
  font-size: 12px;
  transition:
    background-color 0.15s var(--ease),
    color 0.15s var(--ease);
}

.filters__item:hover {
  background: var(--chip);
  color: var(--text-1);
}

.filters__item--on {
  background: var(--chip-hover);
  color: var(--text-1);
  font-weight: 500;
}

.filters__gap {
  flex: 1 1 auto;
}

.filters__link {
  font-size: 11.5px;
  color: var(--text-3);
}

.filters__link:hover {
  color: var(--accent-hi);
}

/* 列表 */
.content {
  flex: 1 1 auto;
  min-height: 0;
  padding: 0 22px 20px;
}

.list {
  margin: 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.row {
  display: flex;
  align-items: center;
  gap: 11px;
  padding: 10px 10px;
  border-radius: var(--r-chip);
  transition: background-color 0.15s var(--ease);
}

.row:hover {
  background: var(--hover-row);
}

.row__badge {
  flex: 0 0 auto;
  height: 19px;
  padding: 0 7px;
  display: inline-flex;
  align-items: center;
  border-radius: 5px;
  font-size: 10.5px;
  font-weight: 600;
  background: var(--chip);
  color: var(--text-2);
}

.row__badge[data-tone='accent'] {
  background: var(--accent-dim);
  color: var(--accent-hi);
}

.row__badge[data-tone='ok'] {
  background: color-mix(in srgb, var(--ok) 15%, transparent);
  color: var(--ok);
}

.row__main {
  flex: 1 1 auto;
  min-width: 0;
}

.row__name {
  display: block;
  font-size: 13px;
  font-weight: 500;
  color: var(--text-1);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.row__meta {
  display: block;
  margin-top: 2px;
  font-size: 11px;
  color: var(--text-3);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.row__del {
  display: grid;
  place-items: center;
  width: 26px;
  height: 26px;
  border-radius: 6px;
  color: var(--text-4);
  opacity: 0;
  flex: 0 0 auto;
  transition: opacity 0.15s var(--ease);
}

.row:hover .row__del {
  opacity: 1;
}

.row__del:hover {
  background: color-mix(in srgb, var(--danger) 14%, transparent);
  color: var(--danger);
}

.foot {
  flex: 0 0 auto;
  padding: 9px 22px;
  border-top: 1px solid var(--stroke-1);
}
</style>
