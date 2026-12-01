<script setup lang="ts">
import { computed, ref } from 'vue'
import AsyncState from '../ui/AsyncState.vue'
import type { DocKind, DocumentMeta } from '../../../../shared/engine'
import {
  documentState,
  ingestDocuments,
  ingestFolder,
  deleteDocument,
  loadDocuments
} from '../../stores/documents'
import {
  KIND_LABEL,
  STATUS_LABEL,
  beginImport,
  finishImport,
  clearImport,
  importRows,
  importSummary,
  groupByKind,
  documentStateFor
} from '../../lib/documentArea'

const props = defineProps<{ workspaceId: string }>()

const emit = defineEmits<{ (e: 'changed'): void }>()

const importing = ref(false)
const kind = ref<DocKind>('jd')
const preview = ref<{ documentId: string; chunks: string[] } | null>(null)
const previewLoading = ref(false)

const docs = computed(() => documentState.documents)
const grouped = computed(() => groupByKind(docs.value))
const areaState = computed(() =>
  documentStateFor({
    loading: documentState.loading,
    error: documentState.error,
    documents: docs.value
  })
)

const KINDS: { value: DocKind; label: string; hint: string; disabled?: boolean }[] = [
  { value: 'jd', label: 'JD', hint: '岗位描述' },
  { value: 'resume', label: '简历', hint: '你的简历或经历' },
  {
    value: 'qa',
    label: '问答材料',
    hint: '尚未接入出题与评分，导入后暂不参与面试',
    disabled: true
  }
]

const chunksFor = (d: DocumentMeta): string =>
  d.status === 'failed' ? (d.error ?? '解析失败') : `${d.chunkCount} 切片 · ${d.charCount} 字`

async function pickFiles(): Promise<void> {
  if (importing.value) return
  const picked = await window.api.pickFiles()
  if (!picked.ok || picked.data.paths.length === 0) return
  await runImport(picked.data.paths)
}

async function pickFolder(): Promise<void> {
  if (importing.value) return
  const picked = await window.api.pickDirectory()
  if (!picked.ok || picked.data.paths.length === 0) return
  importing.value = true
  clearImport()
  try {
    const res = await ingestFolder(kind.value, picked.data.paths[0])
    if (!res.ok) {
      beginImport([picked.data.paths[0]])
      finishImport([{ path: picked.data.paths[0], ok: false, message: res.message ?? '导入失败' }])
    } else {
      beginImport([picked.data.paths[0]])
      finishImport([
        {
          path: picked.data.paths[0],
          ok: true,
          documentId: '',
          chunkCount: res.imported,
          qaCount: 0,
          charCount: 0,
          questionCount: 0,
          emptyAnswerCount: 0,
          duplicateCount: 0,
          warnings: []
        }
      ])
    }
    emit('changed')
  } finally {
    importing.value = false
  }
}

async function runImport(paths: string[]): Promise<void> {
  importing.value = true
  clearImport()
  beginImport(paths)
  try {
    const res = await ingestDocuments(kind.value, paths)
    finishImport(
      res.items.length > 0
        ? res.items
        : paths.map((p) => ({
            path: p,
            ok: false as const,
            message: res.message ?? '导入失败'
          }))
    )
    emit('changed')
  } finally {
    importing.value = false
  }
}

async function showPreview(d: DocumentMeta): Promise<void> {
  previewLoading.value = true
  preview.value = null
  const res = await window.api.docPreview(d.id)
  previewLoading.value = false
  if (!res.ok) {
    documentState.error = res.message
    return
  }
  preview.value = { documentId: d.id, chunks: res.data.chars }
}

async function remove(d: DocumentMeta): Promise<void> {
  const ok = window.confirm(
    `删除「${d.filename}」？\n\n会一并删除它的 ${d.chunkCount} 个切片与索引，无法撤销。`
  )
  if (!ok) return
  await deleteDocument(d.id)
  if (preview.value?.documentId === d.id) preview.value = null
  emit('changed')
}

function refresh(): void {
  void loadDocuments(props.workspaceId)
}
</script>

<template>
  <section class="area">
    <div class="area__head">
      <h2 class="area__title">资料</h2>
      <div class="area__ctl">
        <select v-model="kind" class="kind">
          <option v-for="k in KINDS" :key="k.value" :value="k.value" :disabled="k.disabled">
            {{ k.label }}{{ k.disabled ? '（暂不可用）' : '' }}
          </option>
        </select>
        <button type="button" class="btn" :disabled="importing" @click="pickFiles">
          {{ importing ? '导入中…' : '选择文件' }}
        </button>
        <button type="button" class="btn" :disabled="importing" @click="pickFolder">
          导入文件夹
        </button>
      </div>
    </div>

    <p class="area__hint">{{ KINDS.find((k) => k.value === kind)?.hint }}</p>
    <p v-if="kind === 'qa'" class="area__warn">
      问答材料导入尚未接入出题与评分。可以导入并检索，但不会影响面试问题与评分基准。
    </p>

    <div v-if="importSummary" class="import">
      <p class="import__summary tnum">
        共 {{ importSummary.total }} 份 · 成功 {{ importSummary.ok }} · 失败
        {{ importSummary.failed }}
      </p>
      <ul class="import__list">
        <li v-for="row in importRows" :key="row.path" class="import__row" :data-state="row.state">
          <span class="import__name">{{ row.name }}</span>
          <span class="import__result">
            <template v-if="row.state === 'running'">导入中…</template>
            <template v-else-if="row.state === 'ok'">已入库 · {{ row.chunkCount }} 切片</template>
            <template v-else>{{ row.message }}</template>
          </span>
        </li>
      </ul>
      <button type="button" class="link" @click="clearImport">清除结果</button>
    </div>

    <AsyncState v-if="areaState.phase !== 'ready'" :state="areaState" @retry="refresh" />

    <div v-else class="groups">
      <div v-for="k in ['jd', 'resume', 'qa'] as DocKind[]" :key="k" class="group">
        <h3 class="group__title">
          {{ KIND_LABEL[k] }}
          <span class="group__count tnum">{{ grouped[k].length }}</span>
        </h3>
        <p v-if="grouped[k].length === 0" class="group__empty">暂无</p>
        <ul v-else class="list">
          <li v-for="d in grouped[k]" :key="d.id" class="row">
            <div class="row__main">
              <span class="row__name">{{ d.filename }}</span>
              <span class="row__meta tnum">
                {{ chunksFor(d) }} ·
                <span :data-tone="d.status === 'failed' ? 'danger' : 'muted'">
                  {{ STATUS_LABEL[d.status] ?? d.status }}
                </span>
                <template v-if="d.sourcePath"> · {{ d.sourcePath }}</template>
              </span>
            </div>
            <div class="row__ctl">
              <button
                type="button"
                class="mini"
                :disabled="d.status !== 'ready'"
                @click="showPreview(d)"
              >
                预览
              </button>
              <button type="button" class="mini mini--danger" @click="remove(d)">删除</button>
            </div>
          </li>
        </ul>
      </div>
    </div>

    <div v-if="preview" class="preview">
      <div class="preview__head">
        <span class="preview__title">切片预览</span>
        <button type="button" class="mini" @click="preview = null">关闭</button>
      </div>
      <p v-if="previewLoading" class="preview__hint">加载中…</p>
      <ol v-else class="preview__list scroll-thin">
        <li v-for="(c, i) in preview.chunks" :key="i" class="preview__chunk">{{ c }}</li>
      </ol>
    </div>
  </section>
</template>

<style scoped>
.area {
  padding: 18px 20px;
  border-radius: var(--r-card);
  background: var(--chip);
  margin-bottom: 12px;
}
.area__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.area__title {
  font-size: 13px;
  font-weight: 600;
  color: var(--text-2);
  margin: 0;
}
.area__ctl {
  display: flex;
  gap: 8px;
}
.kind {
  padding: 6px 10px;
  border-radius: var(--r-chip);
  background: var(--chip-input);
  color: var(--text-1);
  font-size: 12px;
}
.area__hint {
  font-size: 12px;
  color: var(--text-3);
  margin: 8px 0 0;
}
.area__warn {
  font-size: 12px;
  color: var(--warn);
  margin: 6px 0 0;
}
.import {
  margin-top: 12px;
  padding: 12px;
  border-radius: var(--r-chip);
  background: var(--bg-inset);
}
.import__summary {
  font-size: 12px;
  color: var(--text-2);
  margin: 0 0 8px;
}
.import__list {
  list-style: none;
  padding: 0;
  margin: 0 0 8px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.import__row {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  font-size: 12px;
}
.import__row[data-state='ok'] .import__result {
  color: var(--ok-text);
}
.import__row[data-state='failed'] .import__result {
  color: var(--danger);
}
.import__name {
  color: var(--text-1);
}
.groups {
  margin-top: 14px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.group__title {
  font-size: 12px;
  font-weight: 600;
  color: var(--text-2);
  margin: 0 0 6px;
  display: flex;
  gap: 6px;
  align-items: baseline;
}
.group__count {
  color: var(--text-4);
  font-weight: 400;
}
.group__empty {
  font-size: 12px;
  color: var(--text-4);
  margin: 0;
}
.list {
  list-style: none;
  padding: 0;
  margin: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 12px;
  border-radius: var(--r-chip);
  background: var(--bg-inset);
}
.row__main {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}
.row__name {
  font-size: 13px;
  color: var(--text-1);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.row__meta {
  font-size: 11.5px;
  color: var(--text-3);
}
.row__meta [data-tone='danger'] {
  color: var(--danger);
}
.row__ctl {
  display: flex;
  gap: 6px;
  flex: 0 0 auto;
}
.mini {
  padding: 4px 8px;
  border-radius: var(--r-chip);
  background: var(--chip-hover);
  color: var(--text-2);
  font-size: 11.5px;
}
.mini:disabled {
  opacity: 0.4;
}
.mini--danger {
  color: var(--danger);
}
.link {
  background: transparent;
  color: var(--accent);
  font-size: 12px;
  padding: 0;
  text-decoration: underline;
}
.preview {
  margin-top: 12px;
  padding: 12px;
  border-radius: var(--r-chip);
  background: var(--bg-inset);
}
.preview__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 8px;
}
.preview__title {
  font-size: 12px;
  color: var(--text-2);
}
.preview__hint {
  font-size: 12px;
  color: var(--text-3);
  margin: 0;
}
.preview__list {
  margin: 0;
  padding-left: 18px;
  max-height: 260px;
  overflow: auto;
  font-size: 12px;
  color: var(--text-2);
}
.preview__chunk {
  margin-bottom: 8px;
  white-space: pre-wrap;
}
</style>
