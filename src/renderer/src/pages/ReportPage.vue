<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  emptyStateFor,
  findEvidenceTurn,
  formatRatio,
  formatScore,
  highlightRanges,
  type ReportEvidenceView
} from '../lib/reportView'
import { clearReport, loadReport, retryReport, reportState } from '../stores/report'
import { partialBadge } from '../lib/partialReport'
import AsyncState from '../components/ui/AsyncState.vue'
import { failed, loading, type AsyncState as AsyncViewState } from '../lib/asyncState'

const props = defineProps<{ sessionId: string }>()

const focused = ref<{ turnId: string; quote: string } | null>(null)

const payload = computed(() => reportState.payload)

const reportAsyncState = computed<AsyncViewState>(() =>
  reportState.loading ? loading() : failed(reportState.error ?? '报告加载失败')
)
const emptyMessage = computed(() => emptyStateFor(reportState.status))

const coverage = computed(() => payload.value?.coverage ?? null)

const partialLabel = computed(() => {
  const p = payload.value
  if (!p) return '阶段性报告'
  const analysed = p.turns.filter((t) => t.answer && t.answer.trim()).length
  const total = p.turns.filter((t) => t.followupDepth === 0).length
  return partialBadge(analysed, total)
})

function highlight(answer: string): Array<{ text: string; hit: boolean }> {
  const target = focused.value
  if (!target) return [{ text: answer, hit: false }]
  const range = highlightRanges(answer, target.quote)
  if (!range) return [{ text: answer, hit: false }]
  return [
    { text: answer.slice(0, range[0]), hit: false },
    { text: answer.slice(range[0], range[1]), hit: true },
    { text: answer.slice(range[1]), hit: false }
  ].filter((part) => part.text.length > 0)
}

function focusEvidence(evidence: ReportEvidenceView): void {
  if (!payload.value) return
  const turn = findEvidenceTurn(payload.value, evidence)
  if (!turn) return
  focused.value = { turnId: turn.turnId, quote: evidence.quote }
}

async function reload(): Promise<void> {
  await loadReport(props.sessionId)
}

async function regenerate(): Promise<void> {
  await retryReport(props.sessionId)
}

onMounted(reload)
watch(() => props.sessionId, reload)
onBeforeUnmount(clearReport)

function clearFocus(): void {
  focused.value = null
}
</script>

<template>
  <div class="page scroll-thin">
    <div class="inner">
      <header class="head">
        <h1>复盘报告</h1>
        <span v-if="payload?.partial" class="badge badge--partial">
          {{ partialLabel }}
        </span>
        <span v-if="reportState.status === 'generating'" class="badge">生成中</span>
        <span class="head__gap" />
        <button
          v-if="reportState.status === 'failed' || reportState.status === 'pending'"
          type="button"
          class="btn"
          :disabled="reportState.loading"
          @click="regenerate"
        >
          {{ reportState.loading ? '生成中…' : '重新生成' }}
        </button>
      </header>

      <AsyncState
        v-if="reportState.loading || reportState.status === 'failed'"
        :state="reportAsyncState"
        @retry="reload"
      />
      <p v-else-if="emptyMessage" class="hint">{{ emptyMessage }}</p>

      <template v-else-if="payload">
        <section class="overall">
          <div class="overall__score">
            {{ payload.overallAvailable ? formatScore(payload.overall) : '不可用' }}
          </div>
          <div class="overall__label">
            综合得分
            <span v-if="!payload.overallAvailable" class="muted">（有效维度不足）</span>
          </div>
        </section>

        <p v-if="coverage && coverage.planned === 0" class="coverage__unavailable">
          这场面试没有留下考察意图记录，覆盖统计不可用。
        </p>

        <section v-if="coverage && coverage.planned > 0" class="coverage">
          <div class="coverage__item">
            <span class="coverage__label">考察覆盖</span>
            <span class="coverage__value">{{ formatRatio(coverage.intentCoverage) }}</span>
          </div>
          <div class="coverage__item">
            <span class="coverage__label">完成率</span>
            <span class="coverage__value">{{ formatRatio(coverage.completionRate) }}</span>
          </div>
          <div class="coverage__item">
            <span class="coverage__label">题库覆盖</span>
            <span class="coverage__value">{{ formatRatio(coverage.qaCoverage) }}</span>
          </div>
          <div class="coverage__item">
            <span class="coverage__label">跳过 / 失效 / 未完成</span>
            <span class="coverage__value">
              {{ coverage.skipped }} / {{ coverage.invalidated }} / {{ coverage.unfinished }}
            </span>
          </div>
        </section>

        <section class="dims">
          <h2>维度</h2>
          <ul>
            <li v-for="d in payload.dims" :key="d.dimensionId" :class="{ invalid: !d.valid }">
              <span class="dims__name">{{ d.name }}</span>
              <span class="dims__weight">权重 {{ Math.round(d.weight * 100) }}%</span>
              <span class="dims__score">{{ d.valid ? formatScore(d.score) : '证据不足' }}</span>
            </li>
          </ul>
        </section>

        <section class="turns">
          <h2>逐题</h2>
          <article
            v-for="t in payload.turns"
            :key="t.turnId"
            class="turn"
            :class="{ 'turn--focus': focused?.turnId === t.turnId }"
          >
            <h3>
              第 {{ t.questionNo }} 题
              <span v-if="t.followupDepth">· 追问 {{ t.followupDepth }}</span>
            </h3>
            <p class="turn__question">{{ t.question }}</p>
            <p class="turn__answer">
              <template v-for="(part, i) in highlight(t.answerDisplay || t.answer)" :key="i">
                <mark v-if="part.hit">{{ part.text }}</mark>
                <span v-else>{{ part.text }}</span>
              </template>
            </p>
            <ul class="turn__scores">
              <li v-for="s in t.scores" :key="s.dimensionId" :class="{ invalid: !s.valid }">
                <span>{{ s.dimensionId }}</span>
                <span>{{ s.valid ? formatScore(s.score) : '证据不足' }}</span>
                <button
                  v-for="(e, i) in s.evidence"
                  :key="i"
                  type="button"
                  class="evidence"
                  @click="focusEvidence(e)"
                >
                  证据：{{ e.quote }}
                </button>
              </li>
            </ul>
          </article>
        </section>

        <button v-if="focused" type="button" class="clear" @click="clearFocus">清除高亮</button>
      </template>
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
.head__gap {
  flex: 1 1 auto;
}
.head {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 20px;
}
h1 {
  font-size: 20px;
  margin: 0;
}
h2 {
  font-size: 15px;
  margin: 24px 0 10px;
}
.badge {
  font-size: 11px;
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--surface-2);
}
.badge--partial {
  color: var(--accent-hi);
}
.overall {
  display: flex;
  align-items: baseline;
  gap: 12px;
}
.overall__score {
  font-size: 40px;
  font-weight: 600;
}
.muted,
.hint {
  opacity: 0.65;
}
.coverage__unavailable {
  font-size: 12px;
  color: var(--text-4);
  margin: 0 0 16px;
}

.coverage {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
  gap: 10px;
  margin-top: 16px;
}
.coverage__item {
  background: var(--surface-2);
  border-radius: 10px;
  padding: 12px 14px;
  display: flex;
  justify-content: space-between;
}
.coverage__label {
  font-size: 12px;
  opacity: 0.7;
}
.dims ul,
.turn__scores {
  list-style: none;
  padding: 0;
  margin: 0;
}
.dims li {
  display: flex;
  gap: 12px;
  padding: 8px 0;
  border-bottom: 1px solid var(--surface-2);
}
.dims li.invalid {
  opacity: 0.55;
}
.dims__name {
  flex: 1;
}
.dims__weight,
.dims__score {
  font-size: 13px;
  opacity: 0.8;
}
.turn {
  border-radius: 10px;
  padding: 14px 16px;
  background: var(--surface-2);
  margin-bottom: 10px;
}
.turn--focus {
  outline: 1px solid var(--accent);
}
.turn h3 {
  margin: 0 0 8px;
  font-size: 14px;
}
.turn__question {
  font-weight: 500;
  margin: 0 0 6px;
}
.turn__answer {
  margin: 0 0 10px;
  line-height: 1.6;
}
mark {
  background: var(--accent);
  color: inherit;
  border-radius: 3px;
}
.turn__scores li {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 13px;
  opacity: 0.9;
}
.turn__scores li.invalid {
  opacity: 0.5;
}
.evidence {
  font-size: 12px;
  padding: 2px 8px;
  border-radius: 6px;
  background: var(--surface-1, transparent);
  border: 1px solid var(--surface-2);
  cursor: pointer;
}
.clear {
  margin-top: 8px;
  font-size: 12px;
}
</style>
