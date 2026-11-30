<script setup lang="ts">
/**
 * 首次初始化向导 —— 三步，不可跳过关键项。
 *
 *   1 资料    传 JD（必需）、简历（必需）、其他（可选）
 *   2 配置    岗位名、面试长度、追问强度
 *   3 命名    给这次面试起个名字 → 开启
 *
 * 为什么必须三步：会话名是后续所有报告的主键，资料是出题与评分的依据。
 * 缺任何一项，面试都会退化成空对话，所以宁可多两步也不能省。
 */
import { ref, computed } from 'vue'
import type { PendingFile, Preset, FollowupLevel, UploadKind, InterviewSession } from '../types'
import { createSession } from '../stores/sessions'

const emit = defineEmits<{
  (e: 'done', session: InterviewSession): void
  (e: 'cancel'): void
}>()

const step = ref(0)
const STEPS = ['上传资料', '面试配置', '命名并开始']

/* ---------------- 资料 ---------------- */
const files = ref<PendingFile[]>([])
let uid = 0

const KIND_META: Record<UploadKind, { label: string; hint: string; required: boolean }> = {
  jd: { label: 'JD', hint: '目标岗位的招聘描述', required: true },
  resume: { label: '简历', hint: '你的简历，支持多份', required: true },
  extra: { label: '其他资料', hint: '问答库、项目复盘、八股，可选', required: false }
}

function addFiles(kind: UploadKind): void {
  // 前端演示：直接生成一条虚拟文件记录，并模拟解析进度
  const names: Record<UploadKind, string[]> = {
    jd: ['字节-后端开发-JD.pdf', 'JD-补充说明.docx'],
    resume: ['张三-后端-2026校招.pdf', '张三-社招版.docx'],
    extra: ['八股问答120题.md', '项目复盘.docx']
  }
  const pool = names[kind]
  const name = pool[files.value.filter((f) => f.kind === kind).length % pool.length]
  const f: PendingFile = {
    id: 'f' + ++uid,
    kind,
    name,
    size: 120000 + Math.floor(Math.random() * 800000),
    status: 'parsing',
    progress: 0
  }
  files.value.push(f)
  simulate(f)
}

/** 模拟解析 → 切片 → 就绪。接后端后换成 doc:progress 事件 */
function simulate(f: PendingFile): void {
  let p = 0
  const tick = window.setInterval(() => {
    p += 12 + Math.random() * 16
    if (p >= 100) {
      window.clearInterval(tick)
      f.progress = 100
      f.status = 'ready'
      return
    }
    f.progress = Math.round(p)
    f.status = p > 55 ? 'indexing' : 'parsing'
  }, 180)
}

function delFile(id: string): void {
  files.value = files.value.filter((f) => f.id !== id)
}

const countOf = (k: UploadKind): number => files.value.filter((f) => f.kind === k).length
const hasJd = computed(() => countOf('jd') > 0)
const hasResume = computed(() => countOf('resume') > 0)
const allReady = computed(() => files.value.every((f) => f.status === 'ready'))
const canNext1 = computed(() => hasJd.value && hasResume.value && allReady.value)

function kb(size: number): string {
  return size > 1024 * 1024
    ? (size / 1024 / 1024).toFixed(1) + ' MB'
    : Math.round(size / 1024) + ' KB'
}

/* ---------------- 配置 ---------------- */
const role = ref('')
const preset = ref<Preset>('quick')
const followup = ref<FollowupLevel>('standard')

const ROLE_PRESETS = ['后端开发工程师', '前端开发工程师', '全栈工程师', '算法工程师', '产品经理']
const PRESETS = [
  { value: 'quick' as Preset, label: '精简', desc: '8 题 · 约 10 分钟' },
  { value: 'standard' as Preset, label: '标准', desc: '15 题 · 约 25 分钟' }
]
const FOLLOWUP = [
  { value: 'gentle' as FollowupLevel, label: '温和', desc: '不追问' },
  { value: 'standard' as FollowupLevel, label: '标准', desc: '每题最多追 1 层' },
  { value: 'pressure' as FollowupLevel, label: '压力', desc: '最多追 3 层' }
]

/* ---------------- 命名 ---------------- */
const name = ref('')
const nameTouched = ref(false)
const submitting = ref(false)
const error = ref<string | null>(null)

/** 自动建议名：岗位 + JD 文件名推断，用户可改 */
const suggested = computed(() => {
  if (role.value) {
    const d = new Date()
    return role.value + ' · ' + d.getMonth() + 1 + '/' + d.getDate()
  }
  return ''
})

const finalName = computed(() => (nameTouched.value && name.value.trim()) || suggested.value)

const nameError = computed(() => {
  if (!finalName.value) return '需要一个名字，用来区分不同公司的面试'
  if (finalName.value.length > 24) return '名字不要超过 24 个字'
  if (finalName.value.length < 2) return '至少 2 个字'
  return ''
})

const canFinish = computed(() => !nameError.value)

/* ---------------- 流程控制 ---------------- */
function next(): void {
  if (step.value === 0 && !canNext1.value) return
  if (step.value === 1 && !role.value.trim()) return
  step.value = Math.min(2, step.value + 1)
}

function back(): void {
  if (step.value === 0) emit('cancel')
  else step.value -= 1
}

/**
 * 完成引导：新建档案，然后把它设为当前档案。
 *
 * 注意：资料计数不在这里手动写。
 * 之前那版是 createSession 后 updateSession({docs: {...}})，
 * 但 docs 是引擎算出来的派生值（profile.list 的 hasJd/resumeCount/qaCount），
 * 前端自己写一遍必然与库里不一致 —— 用户重启后数字就变了。
 * 现在只建档案，计数由引擎在下次 loadProfiles 时给。
 */
async function finish(): Promise<void> {
  if (!canFinish.value || submitting.value) return
  submitting.value = true
  try {
    const s = await createSession({
      name: finalName.value,
      role: role.value.trim(),
      preset: preset.value
    })
    if (!s) {
      error.value = '创建档案失败，请检查本地引擎是否正常'
      return
    }
    emit('done', s)
  } finally {
    submitting.value = false
  }
}

function onNameFocus(): void {
  if (!nameTouched.value) {
    name.value = suggested.value
    nameTouched.value = true
  }
}
</script>

<template>
  <div class="wizard">
    <!-- 步骤条 -->
    <nav class="steps">
      <div v-for="(s, i) in STEPS" :key="s" class="steps__item"
        :class="{ 'steps__item--on': i === step, 'steps__item--done': i < step }">
        <span class="steps__num tnum">{{ i < step ? '✓' : i + 1 }}</span>
            <span class="steps__label">{{ s }}</span>
            <span v-if="i < STEPS.length - 1" class="steps__line" />
      </div>
    </nav>

    <div class="body scroll-thin">
      <!-- ============ 1 资料 ============ -->
      <div v-if="step === 0" class="pane">
        <header class="pane__head">
          <h2 class="pane__title">上传这次面试要用的资料</h2>
          <p class="pane__desc">
            JD 和简历是出题与评分的依据。问答库可选，但有它评分才有"标准答案"可对照。
          </p>
        </header>

        <div class="slots">
          <section v-for="(meta, kind) in KIND_META" :key="kind" class="slot"
            :class="{ 'slot--empty': countOf(kind) === 0 }">
            <div class="slot__head">
              <span class="slot__label">
                {{ meta.label }}
                <em v-if="meta.required" class="slot__req">必需</em>
              </span>
              <span class="slot__hint">{{ meta.hint }}</span>
              <button class="slot__add tap" @click="addFiles(kind)">
                <svg viewBox="0 0 14 14" width="12" height="12" aria-hidden="true">
                  <path d="M7 2.6v8.8M2.6 7h8.8" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" />
                </svg>
                选择文件
              </button>
            </div>

            <ul v-if="countOf(kind)" class="files">
              <li v-for="f in files.filter((x) => x.kind === kind)" :key="f.id" class="file">
                <span class="file__ico" :data-status="f.status">
                  <svg v-if="f.status === 'ready'" viewBox="0 0 14 14" width="12" height="12" aria-hidden="true">
                    <path d="m3 7.4 2.8 2.8L11 4.4" fill="none" stroke="currentColor" stroke-width="1.8"
                      stroke-linecap="round" stroke-linejoin="round" />
                  </svg>
                  <svg v-else viewBox="0 0 14 14" width="12" height="12" aria-hidden="true">
                    <circle cx="7" cy="7" r="5" fill="none" stroke="currentColor" stroke-width="1.5"
                      stroke-dasharray="22 10" stroke-linecap="round" />
                  </svg>
                </span>

                <span class="file__name">{{ f.name }}</span>
                <span class="file__size tnum">{{ kb(f.size) }}</span>

                <span v-if="f.status !== 'ready'" class="file__prog tnum">{{ f.progress }}%</span>
                <span v-else class="file__done">已就绪</span>

                <button class="file__del tap" title="移除" @click="delFile(f.id)">
                  <svg viewBox="0 0 12 12" width="11" height="11" aria-hidden="true">
                    <path d="m3 3 6 6M9 3l-6 6" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
                  </svg>
                </button>
              </li>
            </ul>

            <p v-else class="slot__empty">
              还没有文件。支持 pdf / docx / md / txt，单文件 ≤ 20 MB。
            </p>
          </section>
        </div>

        <p class="pane__foot" :class="{ 'pane__foot--ok': canNext1 }">
          <span class="dot" :class="canNext1 ? 'dot--ok' : 'dot--bad'" />
          <template v-if="!hasJd">还缺 JD，无法继续</template>
          <template v-else-if="!hasResume">还缺简历，无法继续</template>
          <template v-else-if="!allReady">文件还在解析中…</template>
          <template v-else>资料齐了，可以下一步</template>
        </p>
      </div>

      <!-- ============ 2 配置 ============ -->
      <div v-else-if="step === 1" class="pane">
        <header class="pane__head">
          <h2 class="pane__title">这次面试怎么进行</h2>
          <p class="pane__desc">岗位名用于出题时对齐 JD 关键词，之后可以改。</p>
        </header>

        <div class="field">
          <label class="field__label">岗位名称</label>
          <input v-model="role" class="input field__input" placeholder="例如：后端开发工程师" spellcheck="false" />
          <div class="chips">
            <button v-for="r in ROLE_PRESETS" :key="r" class="chips__item" :class="{ 'chips__item--on': role === r }"
              @click="role = r">
              {{ r }}
            </button>
          </div>
        </div>

        <div class="field">
          <label class="field__label">面试长度</label>
          <div class="cards">
            <button v-for="p in PRESETS" :key="p.value" class="card" :class="{ 'card--on': preset === p.value }"
              @click="preset = p.value">
              <span class="card__title">{{ p.label }}</span>
              <span class="card__desc">{{ p.desc }}</span>
            </button>
          </div>
        </div>

        <div class="field">
          <label class="field__label">追问强度</label>
          <div class="cards">
            <button v-for="f in FOLLOWUP" :key="f.value" class="card" :class="{ 'card--on': followup === f.value }"
              @click="followup = f.value">
              <span class="card__title">{{ f.label }}</span>
              <span class="card__desc">{{ f.desc }}</span>
            </button>
          </div>
        </div>
      </div>

      <!-- ============ 3 命名 ============ -->
      <div v-else class="pane">
        <header class="pane__head">
          <h2 class="pane__title">给这次面试起个名字</h2>
          <p class="pane__desc">这个名字会出现在报告标题和历史记录里。建议写成「公司 · 岗位」。</p>
        </header>

        <div class="field">
          <label class="field__label">会话名称</label>
          <input v-model="name" class="input field__input field__input--lg"
            :class="{ 'field__input--bad': nameTouched && nameError }" :placeholder="suggested || '例如：字节 · 后端开发'"
            spellcheck="false" @focus="onNameFocus" />
          <p v-if="nameTouched && nameError" class="field__err">{{ nameError }}</p>
          <p v-else class="field__hint">最多 24 个字</p>
        </div>

        <!-- 摘要：让用户最后确认一次自己选了什么都 -->
        <div class="summary">
          <div class="summary__row">
            <span class="summary__k">岗位</span>
            <span class="summary__v">{{ role || '未填' }}</span>
          </div>
          <div class="summary__row">
            <span class="summary__k">资料</span>
            <span class="summary__v tnum">
              JD {{ countOf('jd') }} · 简历 {{ countOf('resume') }} · 其他 {{ countOf('extra') }}
            </span>
          </div>
          <div class="summary__row">
            <span class="summary__k">长度</span>
            <span class="summary__v">
              {{PRESETS.find((p) => p.value === preset)?.label}}
              · {{PRESETS.find((p) => p.value === preset)?.desc}}
            </span>
          </div>
          <div class="summary__row">
            <span class="summary__k">追问</span>
            <span class="summary__v">
              {{FOLLOWUP.find((f) => f.value === followup)?.label}}
              · {{FOLLOWUP.find((f) => f.value === followup)?.desc}}
            </span>
          </div>
        </div>
      </div>
    </div>

    <!-- 底部动作 -->
    <footer class="foot">
      <button class="btn btn--ghost" @click="back">
        {{ step === 0 ? '取消' : '上一步' }}
      </button>
      <span class="foot__gap" />
      <span class="foot__step tnum">第 {{ step + 1 }} / 3 步</span>
      <button v-if="step < 2" class="btn btn--primary"
        :disabled="(step === 0 && !canNext1) || (step === 1 && !role.trim())" @click="next">
        下一步
      </button>
      <button v-else class="btn btn--primary" :disabled="!canFinish" @click="finish">
        开始面试
      </button>
    </footer>
  </div>
</template>

<style scoped>
.wizard {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
}

/* ---------- 步骤条 ---------- */
.steps {
  display: flex;
  align-items: center;
  gap: 0;
  padding: 14px 26px 12px;
  flex: 0 0 auto;
  border-bottom: 1px solid var(--stroke-1);
}

.steps__item {
  display: flex;
  align-items: center;
  gap: 7px;
  flex: 0 1 auto;
  min-width: 0;
}

.steps__num {
  display: grid;
  place-items: center;
  width: 20px;
  height: 20px;
  border-radius: 50%;
  background: var(--chip);
  color: var(--text-3);
  font-size: 11px;
  font-weight: 600;
  flex: 0 0 auto;
  transition:
    background-color 0.2s var(--ease),
    color 0.2s var(--ease);
}

.steps__label {
  font-size: 12.5px;
  color: var(--text-3);
  white-space: nowrap;
  transition: color 0.2s var(--ease);
}

.steps__item--on .steps__num {
  background: var(--accent);
  color: var(--accent-ink);
}

.steps__item--on .steps__label {
  color: var(--text-1);
  font-weight: 500;
}

.steps__item--done .steps__num {
  background: color-mix(in srgb, var(--ok) 20%, transparent);
  color: var(--ok);
}

.steps__item--done .steps__label {
  color: var(--text-2);
}

.steps__line {
  width: 34px;
  height: 1px;
  margin: 0 12px;
  background: var(--stroke-2);
  flex: 0 0 auto;
}

/* ---------- 主体 ---------- */
.body {
  flex: 1 1 auto;
  min-height: 0;
}

.pane {
  max-width: 620px;
  margin: 0 auto;
  padding: 26px 26px 40px;
}

.pane__head {
  margin-bottom: 22px;
}

.pane__title {
  margin: 0;
  font-size: 19px;
  font-weight: 600;
  letter-spacing: -0.02em;
}

.pane__desc {
  margin: 7px 0 0;
  font-size: 12.5px;
  line-height: 1.6;
  color: var(--text-3);
}

/* ---------- 资料槽 ---------- */
.slots {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.slot {
  border-radius: var(--r-card);
  background: var(--bg-inset);
  border: 1px solid var(--stroke-1);
  padding: 12px 13px;
}

.slot--empty {
  border-style: dashed;
  border-color: var(--stroke-2);
}

.slot__head {
  display: flex;
  align-items: baseline;
  gap: 9px;
  min-width: 0;
}

.slot__label {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  font-weight: 600;
  color: var(--text-1);
  flex: 0 0 auto;
}

.slot__req {
  font-style: normal;
  height: 15px;
  padding: 0 5px;
  display: inline-flex;
  align-items: center;
  border-radius: 4px;
  background: color-mix(in srgb, var(--warn) 18%, transparent);
  color: var(--warn);
  font-size: 10px;
  font-weight: 600;
}

.slot__hint {
  font-size: 11.5px;
  color: var(--text-3);
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.slot__add {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  margin-left: auto;
  flex: 0 0 auto;
  height: 24px;
  padding: 0 8px;
  border-radius: 6px;
  background: var(--chip);
  color: var(--text-2);
  font-size: 11.5px;
  transition:
    background-color 0.15s var(--ease),
    color 0.15s var(--ease);
}

.slot__add:hover {
  background: var(--chip-hover);
  color: var(--text-1);
}

.files {
  margin: 10px 0 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.file {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 5px 7px;
  border-radius: 8px;
  background: var(--chip);
  font-size: 12px;
}

.file__ico {
  display: grid;
  place-items: center;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  flex: 0 0 auto;
  color: var(--text-3);
  background: var(--chip-hover);
}

.file__ico[data-status='ready'] {
  color: var(--ok);
  background: color-mix(in srgb, var(--ok) 16%, transparent);
}

.file__name {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--text-1);
}

.file__size {
  font-size: 11px;
  color: var(--text-3);
  flex: 0 0 auto;
}

.file__prog {
  font-size: 11px;
  color: var(--accent-hi);
  min-width: 32px;
  text-align: right;
  flex: 0 0 auto;
}

.file__done {
  font-size: 10.5px;
  color: var(--ok);
  flex: 0 0 auto;
}

.file__del {
  display: grid;
  place-items: center;
  width: 18px;
  height: 18px;
  border-radius: 4px;
  color: var(--text-4);
  flex: 0 0 auto;
}

.file__del:hover {
  background: color-mix(in srgb, var(--danger) 16%, transparent);
  color: var(--danger);
}

.slot__empty {
  margin: 10px 0 2px;
  font-size: 11.5px;
  line-height: 1.5;
  color: var(--text-4);
}

.pane__foot {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 18px 0 0;
  font-size: 12px;
  color: var(--text-3);
}

.pane__foot--ok {
  color: var(--text-2);
}

/* ---------- 配置字段 ---------- */
.field {
  margin-bottom: 22px;
}

.field__label {
  display: block;
  margin-bottom: 8px;
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.02em;
  color: var(--text-2);
}

.field__input {
  width: 100%;
}

.field__input--lg {
  height: 38px;
  font-size: 15px;
}

.field__input--bad {
  border-color: color-mix(in srgb, var(--danger) 50%, transparent);
}

.field__hint,
.field__err {
  margin: 6px 0 0;
  font-size: 11.5px;
}

.field__hint {
  color: var(--text-4);
}

.field__err {
  color: var(--danger);
}

.chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 9px;
}

.chips__item {
  height: 25px;
  padding: 0 10px;
  border-radius: var(--r-pill);
  background: var(--chip);
  color: var(--text-2);
  font-size: 11.5px;
  transition:
    background-color 0.15s var(--ease),
    color 0.15s var(--ease);
}

.chips__item:hover {
  background: var(--chip-hover);
  color: var(--text-1);
}

.chips__item--on {
  background: var(--accent-dim);
  color: var(--accent-hi);
  box-shadow: inset 0 0 0 1px var(--accent-line);
}

/* 选项卡片 */
.cards {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 8px;
}

.card {
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 10px 11px;
  border-radius: var(--r-block);
  background: var(--bg-inset);
  border: 1px solid var(--stroke-1);
  text-align: left;
  transition:
    border-color 0.16s var(--ease),
    background-color 0.16s var(--ease);
}

.card:hover {
  border-color: var(--stroke-2);
}

.card--on {
  border-color: var(--accent-line);
  background: var(--accent-dim);
}

.card__title {
  font-size: 13px;
  font-weight: 500;
  color: var(--text-1);
}

.card--on .card__title {
  color: var(--accent-hi);
}

.card__desc {
  font-size: 11px;
  color: var(--text-3);
}

/* ---------- 摘要 ---------- */
.summary {
  border-radius: var(--r-card);
  background: var(--bg-inset);
  border: 1px solid var(--stroke-1);
  padding: 4px 13px;
}

.summary__row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 16px;
  padding: 9px 0;
  border-bottom: 1px solid var(--stroke-1);
}

.summary__row:last-child {
  border-bottom: 0;
}

.summary__k {
  font-size: 12px;
  color: var(--text-3);
  flex: 0 0 auto;
}

.summary__v {
  font-size: 12.5px;
  color: var(--text-1);
  text-align: right;
}

/* ---------- 底部 ---------- */
.foot {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 11px 26px;
  border-top: 1px solid var(--stroke-1);
  background: color-mix(in srgb, var(--bg-panel) 70%, transparent);
}

.foot__gap {
  flex: 1 1 auto;
}

.foot__step {
  font-size: 11.5px;
  color: var(--text-4);
}
</style>
