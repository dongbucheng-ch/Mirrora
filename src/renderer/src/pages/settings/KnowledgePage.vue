<script setup lang="ts">
import { computed, onMounted } from 'vue'
import { documentState, loadDocuments, deleteDocument } from '../../stores/documents'
import {
  workspaceState,
  loadWorkspaces,
  selectWorkspace,
  workspaceById
} from '../../stores/workspaces'
import type { DocKind } from '../../types'
import SettingGroup from '../../components/ui/SettingGroup.vue'
import SettingRow from '../../components/ui/SettingRow.vue'
import Toggle from '../../components/ui/Toggle.vue'

const KB_KIND_LABEL: Record<DocKind, string> = { jd: 'JD', resume: '简历', qa: '问答库' }

const byKind = computed(() => {
  const acc: Record<DocKind, { docCount: number; chunkCount: number; latest: string }> = {
    jd: { docCount: 0, chunkCount: 0, latest: '' },
    resume: { docCount: 0, chunkCount: 0, latest: '' },
    qa: { docCount: 0, chunkCount: 0, latest: '' }
  }
  for (const d of documentState.documents) {
    if (d.status !== 'ready') continue
    const slot = acc[d.kind]
    slot.docCount += 1
    slot.chunkCount += d.chunkCount
    if (!slot.latest || d.createdAt > slot.latest) slot.latest = d.createdAt
  }
  return acc
})

const kinds: DocKind[] = ['jd', 'resume', 'qa']

function ago(iso: string): string {
  if (!iso) return '—'
  const ts = Date.parse(iso)
  if (Number.isNaN(ts)) return '—'
  const d = Math.floor((Date.now() - ts) / 86400000)
  if (d === 0) return '今天'
  if (d === 1) return '昨天'
  return d + ' 天前'
}

const activeWorkspace = computed(() => workspaceById(documentState.workspaceId))

const readyCount = computed(
  () => documentState.documents.filter((d) => d.status === 'ready').length
)

const chunkTotal = computed(() => documentState.documents.reduce((sum, d) => sum + d.chunkCount, 0))

async function removeKind(kind: DocKind): Promise<void> {
  if (!documentState.workspaceId) return
  for (const d of documentState.documents.filter((x) => x.kind === kind)) {
    await deleteDocument(d.id)
  }
}

async function onWorkspaceChange(id: string): Promise<void> {
  selectWorkspace(id)
  await loadDocuments(id)
}

onMounted(async () => {
  await loadWorkspaces()
  const first = workspaceState.items[0]?.id
  if (first) await onWorkspaceChange(first)
})
</script>

<template>
  <div class="page">
    <SettingGroup title="知识库" desc="面试时的出题依据。命中的问答会作为评分基准">
      <SettingRow
        title="启用向量检索"
        desc="v1 用 BM25 关键词检索，开启后走语义检索（需本地嵌入模型）"
      >
        <Toggle :model-value="false" />
      </SettingRow>
      <SettingRow title="切片长度" desc="默认 420 字，重叠 80 字" block>
        <div class="inline">
          <input class="input input--xs tnum" type="number" value="420" />
          <span class="sep">/</span>
          <input class="input input--xs tnum" type="number" value="80" />
        </div>
      </SettingRow>
    </SettingGroup>

    <SettingGroup title="按空间查看资料" desc="资料归属空间；这里只做查看与清理，导入在空间详情里">
      <SettingRow title="空间" desc="切换后查看该空间的资料">
        <select
          class="input"
          :value="documentState.workspaceId ?? ''"
          @change="onWorkspaceChange(($event.target as HTMLSelectElement).value)"
        >
          <option v-for="w in workspaceState.items" :key="w.id" :value="w.id">
            {{ w.name }}
          </option>
        </select>
      </SettingRow>
      <p class="kb__summary">
        {{ activeWorkspace ? activeWorkspace.name + ' · ' : '' }}{{ readyCount }} 份就绪 · 共
        {{ chunkTotal }} 个切片
      </p>
    </SettingGroup>

    <SettingGroup title="资料列表" :desc="activeWorkspace ? activeWorkspace.name : '未选择空间'">
      <div v-for="k in kinds" :key="k" class="kb">
        <div class="kb__main">
          <div class="kb__top">
            <span class="kb__badge" :data-kind="k">{{ KB_KIND_LABEL[k] }}</span>
            <span class="kb__name">
              {{ byKind[k].docCount > 0 ? byKind[k].docCount + ' 个文件' : '尚未上传' }}
            </span>
          </div>
          <div class="kb__meta tnum">
            {{ byKind[k].chunkCount }} 切片 · {{ ago(byKind[k].latest) }}
          </div>
        </div>
        <div class="kb__ctl">
          <button
            class="kb__del tap"
            title="删除该类型全部资料"
            :disabled="byKind[k].docCount === 0"
            @click="removeKind(k)"
          >
            <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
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
      </div>

      <div class="kb__empty">
        <span class="kb__hint">
          {{ documentState.error ? '引擎错误：' + documentState.error : '在空间详情的资料区导入' }}
        </span>
        <span class="kb__hint">支持 pdf / docx / md / txt，单文件 ≤ 20 MB</span>
      </div>
    </SettingGroup>
  </div>
</template>

<style scoped>
.page {
  padding: 4px 0 32px;
}

.kb {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  min-height: 58px;
  padding: 10px 14px;
  border-bottom: 1px solid var(--stroke-1);
}

.kb:last-of-type {
  border-bottom: 0;
}

.kb__main {
  min-width: 0;
}

.kb__top {
  display: flex;
  align-items: center;
  gap: 8px;
}

.kb__badge {
  flex: 0 0 auto;
  height: 18px;
  padding: 0 6px;
  display: inline-flex;
  align-items: center;
  border-radius: 5px;
  font-size: 10.5px;
  font-weight: 600;
  letter-spacing: 0.02em;
  background: var(--chip);
  color: var(--text-2);
}

.kb__badge[data-kind='jd'] {
  background: var(--accent-dim);
  color: var(--accent-hi);
}

.kb__badge[data-kind='qa'] {
  background: var(--ok-dim);
  color: var(--ok-text);
}

.kb__name {
  font-size: 13.5px;
  font-weight: 500;
  color: var(--text-1);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.kb__meta {
  margin-top: 3px;
  padding-left: 2px;
  font-size: 11.5px;
  color: var(--text-3);
}

.kb__ctl {
  display: flex;
  align-items: center;
  gap: 4px;
  flex: 0 0 auto;
}

.kb__del {
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  border-radius: 7px;
  color: var(--text-3);
}

.kb__del:hover {
  background: var(--danger-dim);
  color: var(--danger);
}

.kb__summary {
  padding: 10px 14px;
  font-size: 12px;
  color: var(--text-3);
}

.kb__empty {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 14px;
}

.kb__hint {
  font-size: 11.5px;
  color: var(--text-3);
}
</style>
