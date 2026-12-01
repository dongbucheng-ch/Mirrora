<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import AsyncState from '../components/ui/AsyncState.vue'
import {
  clearDetail,
  loadSessionDetail,
  loadSessionRecords,
  recordsState
} from '../stores/sessionRecords'
import { isLegacyState, isTerminal, stateLabel } from '../lib/sessionList'
import { recordsWorkspaceId } from '../router'
import { formatScore } from '../lib/reportView'
import { evaluatePartialReport } from '../lib/partialReport'
import type { SessionTurnRecord } from '../../../shared/engine'

const emit = defineEmits<{
  (e: 'open-report', id: string): void
  (e: 'start-new'): void
  (e: 'restart', sessionId: string): void
}>()

const selected = ref<string | null>(null)

const detail = computed(() => recordsState.detail)

async function select(id: string): Promise<void> {
  selected.value = id
  await Promise.all([loadSessionDetail(id), loadScoringFlag(), loadRawTurns(id)])
}

async function loadRawTurns(id: string): Promise<void> {
  const res = await window.api.sessionGet(id)
  rawTurns.value = res.ok ? (res.data.turns as SessionTurnRecord[]) : []
}

function back(): void {
  selected.value = null
  clearDetail()
}

const generating = ref(false)
const scoringEnabled = ref(false)
const rawTurns = ref<SessionTurnRecord[]>([])

const partialGate = computed(() => {
  if (!detail.value) {
    return { allowed: false, reason: null, answeredCount: 0, totalCount: 0 }
  }
  return evaluatePartialReport({
    summary: detail.value.summary,
    turns: rawTurns.value,
    scoringEnabled: scoringEnabled.value,
    alreadyHasReport: detail.value.summary.hasReport
  })
})

async function loadScoringFlag(): Promise<void> {
  const res = await window.api.settingsGetInterview()
  if (res.ok) scoringEnabled.value = res.data.scoringEnabled
}

async function generatePartial(): Promise<void> {
  if (!selected.value || generating.value) return
  generating.value = true
  const res = await window.api.reportGeneratePartial(selected.value)
  generating.value = false
  if (!res.ok) {
    window.alert(`生成失败：${res.message}`)
    return
  }
  if (res.data.status === 'failed') {
    window.alert(`生成失败：${res.data.error ?? '未知原因'}`)
    return
  }
  await loadSessionDetail(selected.value)
  emit('open-report', selected.value)
}

function restart(): void {
  const summary = detail.value?.summary
  if (!summary) return
  const ok = window.confirm(
    '重新开始会创建一场新面试，旧的这场原样保留、不会被覆盖，也不能在里面继续作答。继续？'
  )
  if (!ok) return
  emit('restart', summary.id)
}

onMounted(() => {
  void loadSessionRecords(recordsWorkspaceId.value)
})

watch(recordsWorkspaceId, (id) => {
  void loadSessionRecords(id)
})

watch(
  () => selected.value,
  () => {
    if (selected.value === null) clearDetail()
  }
)
</script>

<template>
  <div class="page scroll-thin">
    <div class="inner">
      <header class="head">
        <h1 v-if="!selected">面试记录</h1>
        <button v-else type="button" class="back" @click="back">← 返回列表</button>
        <button
          v-if="selected && detail?.summary.hasReport"
          type="button"
          class="report-link"
          @click="emit('open-report', selected)"
        >
          查看报告
        </button>
        <button
          v-if="selected && partialGate.allowed"
          type="button"
          class="report-link"
          :disabled="generating"
          @click="generatePartial()"
        >
          {{ generating ? '生成中…' : '生成阶段性报告' }}
        </button>
        <button
          v-if="selected && detail && isTerminal(detail.summary.state)"
          type="button"
          class="report-link"
          @click="restart()"
        >
          重新开始
        </button>
        <span v-if="!selected" class="head__gap" />
        <button v-if="!selected" type="button" class="report-link" @click="emit('start-new')">
          开始新面试
        </button>
      </header>

      <template v-if="!selected">
        <AsyncState
          v-if="recordsState.read.phase !== 'ready'"
          :state="recordsState.read"
          @retry="loadSessionRecords"
        />
        <ul v-else class="list">
          <li
            v-for="s in recordsState.items"
            :key="s.id"
            class="row"
            :class="{ 'row--legacy': isLegacyState(s.state) }"
            @click="select(s.id)"
          >
            <div class="row__top">
              <span class="row__state">{{ stateLabel(s.state) }}</span>
              <span v-if="isTerminal(s.state)" class="badge badge--terminal">已结束</span>
              <span v-if="isLegacyState(s.state)" class="badge badge--legacy">历史</span>
            </div>
            <div class="row__meta tnum">
              {{ s.answeredTurns }} / {{ s.plannedTurns }} 题 · {{ s.preset }} ·
              {{ s.followupLevel }} · {{ s.updatedAt }}
            </div>
          </li>
        </ul>
      </template>

      <template v-else-if="detail">
        <p class="readonly">只读回看，不能在这里继续作答。</p>
        <p v-if="partialGate.reason" class="partial-hint">{{ partialGate.reason }}</p>
        <p v-else class="partial-hint">
          这场面试已答 {{ partialGate.answeredCount }} 题，可生成只分析这些题的阶段性报告。
        </p>
        <p class="meta tnum">
          {{ stateLabel(detail.summary.state) }} · {{ detail.summary.answeredTurns }} /
          {{ detail.summary.plannedTurns }} 题 · 总分
          {{ formatScore(detail.summary.totalScore) }}
        </p>

        <article v-for="t in detail.turns" :key="t.id" class="turn">
          <h3>
            第 {{ t.questionNo }} 题
            <span v-if="t.followupDepth">· 追问 {{ t.followupDepth }}</span>
          </h3>
          <p class="turn__q">{{ t.question }}</p>
          <p class="turn__a">{{ t.answerDisplay || '（未作答）' }}</p>
          <ul v-if="detail.scores[t.id]" class="turn__scores">
            <li
              v-for="sc in detail.scores[t.id]"
              :key="sc.dimension"
              :class="{ invalid: sc.invalid }"
            >
              <span>{{ sc.dimension }}</span>
              <span>{{ sc.invalid ? '证据不足' : formatScore(sc.score) }}</span>
            </li>
          </ul>
        </article>

        <p v-if="!detail.turns.length" class="hint">这场面试没有留下问答记录。</p>
      </template>

      <AsyncState
        v-else-if="recordsState.read.phase === 'error'"
        :state="recordsState.read"
        @retry="selected && loadSessionDetail(selected)"
      />
    </div>
  </div>
</template>

<style scoped>
.page {
  height: 100%;
  overflow: auto;
}
.inner {
  max-width: 820px;
  margin: 0 auto;
  padding: 32px 24px;
}
.partial-hint {
  font-size: 12px;
  color: var(--text-3);
  margin: 0 0 8px;
}
.readonly {
  font-size: 11.5px;
  color: var(--text-4);
  margin: 0 0 8px;
}
.head__gap {
  flex: 1;
}
.head {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 20px;
}
h1 {
  font-size: 20px;
  margin: 0;
}
.back,
.report-link {
  padding: 4px 12px;
  border-radius: var(--r-chip);
  background: var(--chip-hover);
  font-size: 12px;
}
.list {
  list-style: none;
  padding: 0;
  margin: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.row {
  padding: 14px 16px;
  border-radius: var(--r-chip);
  background: var(--chip);
  cursor: pointer;
}
.row--legacy {
  opacity: 0.75;
}
.row__top {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 6px;
}
.row__state {
  font-weight: 500;
}
.badge {
  font-size: 11px;
  padding: 2px 8px;
  border-radius: var(--r-pill);
  background: var(--chip-hover);
}
.badge--legacy {
  color: var(--warn);
}
.badge--terminal {
  color: var(--ok);
}
.row__meta,
.meta,
.hint {
  font-size: 12px;
  color: var(--text-3);
}
.meta {
  margin-bottom: 16px;
}
.turn {
  padding: 14px 16px;
  border-radius: var(--r-chip);
  background: var(--chip);
  margin-bottom: 10px;
}
.turn h3 {
  margin: 0 0 8px;
  font-size: 14px;
}
.turn__q {
  margin: 0 0 6px;
  font-weight: 500;
}
.turn__a {
  margin: 0 0 8px;
  line-height: 1.6;
}
.turn__scores {
  list-style: none;
  padding: 0;
  margin: 0;
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  font-size: 12px;
  color: var(--text-3);
}
.turn__scores li.invalid {
  opacity: 0.55;
}
</style>
