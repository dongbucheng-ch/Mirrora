<script setup lang="ts">
import { ref, computed, onMounted, onBeforeUnmount, watch } from 'vue'
import type { Message, Phase, InterviewerState, Preset } from '../types'
import ChatStream from '../components/ChatStream.vue'
import Composer from '../components/Composer.vue'
import { usePtt } from '../lib/usePtt'
import { settings } from '../stores/settings'
import { startRecording, type RecorderHandle } from '../lib/useRecorder'
import { useVoicePlayer } from '../lib/useVoicePlayer'
import { applySessionEvent, type SessionView } from '../lib/sessionView'
import type { SessionEventPayload } from '../../../shared/ipc'
import type { EffectiveConfig } from '../../../shared/interview-config'

const props = defineProps<{
  workspaceId: string
  workspaceName: string
  scenarioId: string | null
  scoringEnabled: boolean
  preset: Preset
}>()

const emit = defineEmits<{
  (e: 'progress', p: { phase: Phase; idx: number; total: number; elapsed: string }): void
  (e: 'finished', sessionId: string): void
  (e: 'closed', sessionId: string): void
}>()

const PREVIEW = new URLSearchParams(location.search).get('state')

const state = ref<InterviewerState>('thinking')
const phase = ref<Phase>('intro')
const turnIdx = ref(1)
const total = ref(0)
const effective = ref<EffectiveConfig | null>(null)
const finished = ref(false)
const failed = ref(false)
const elapsed = ref('00:00')
const messages = ref<Message[]>([])
const currentTurnId = ref<string | null>(null)
const listening = ref(false)
let recorder: RecorderHandle | null = null
const ttsPlayer = useVoicePlayer({
  onFinished: (turnId) => window.api.ttsPlaybackDone({ turnId })
})

const asrReady = ref(false)
const partialText = ref('')
const errorMsg = ref<string | null>(null)
const notice = ref<string | null>(null)

let sessionId: string | null = null
let clock: number | null = null
let unsubscribe: (() => void) | null = null
const cleanups: (() => void)[] = []

const locked = computed(() => state.value === 'thinking')

watch(
  () => [phase.value, turnIdx.value, elapsed.value] as const,
  () =>
    emit('progress', {
      phase: phase.value,
      idx: turnIdx.value,
      total: total.value,
      elapsed: elapsed.value
    })
)

onMounted(() =>
  emit('progress', {
    phase: phase.value,
    idx: turnIdx.value,
    total: total.value,
    elapsed: elapsed.value
  })
)

function bytesToBase64(bytes: Uint8Array): string {
  const CHUNK = 0x8000
  let binary = ''
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK))
  }
  return btoa(binary)
}

function currentView(): SessionView {
  return {
    state: state.value,
    phase: phase.value,
    turnIdx: turnIdx.value,
    total: total.value,
    messages: messages.value,
    currentTurnId: currentTurnId.value,
    listening: listening.value,
    notice: notice.value,
    errorMsg: errorMsg.value,
    nextMessageId: uid,
    stream: null
  }
}

function adoptView(v: SessionView): void {
  state.value = v.state
  phase.value = v.phase
  turnIdx.value = v.turnIdx
  total.value = v.total
  messages.value = v.messages
  currentTurnId.value = v.currentTurnId
  listening.value = v.listening
  notice.value = v.notice
  errorMsg.value = v.errorMsg
}

let uid = 1

function onEvent(e: { type: string }): void {
  const { next, effects } = applySessionEvent(currentView(), e as SessionEventPayload)
  adoptView(next)
  uid = next.nextMessageId

  for (const effect of effects) {
    if (effect.kind === 'ttsBegin') ttsPlayer.begin(effect.turnId)
    else if (effect.kind === 'ttsClear') ttsPlayer.clearTurn(effect.turnId)
    else if (effect.kind === 'stopClock' && clock) {
      window.clearInterval(clock)
      clock = null
    } else if (effect.kind === 'interviewFinished') {
      sessionId = null
      finished.value = true
      emit('finished', effect.sessionId)
    } else if (effect.kind === 'interviewClosed') {
      sessionId = null
      emit('closed', effect.sessionId)
    } else if (effect.kind === 'interviewInterrupted') {
      sessionId = null
      emit('closed', effect.sessionId)
    }
  }
}

const pttApi = usePtt({
  staticLevel: PREVIEW === 'holding' ? 0.8 : undefined,
  locked: () => locked.value,
  onStart: () => {
    void (async () => {
      ttsPlayer.unlock()
      if (state.value === 'speaking') {
        void window.api.ttsInterrupt()
        ttsPlayer.interrupt()
        if (sessionId) {
          void window.api
            .sessionPttDown({ sessionId })
            .then((down) => {
              console.log(
                '[InterviewPage] 抢话 PTT_DOWN，状态机 -> ' +
                  (down.ok ? down.data.state : down.message)
              )
            })
            .catch((err) => {
              console.warn('[InterviewPage] PTT_DOWN 派发失败:', (err as Error).message)
            })
        }
      }

      if (!asrReady.value) {
        notice.value = '语音识别正在准备，请稍候再试'
        return
      }
      try {
        partialText.value = ''
        recorder = await startRecording({
          deviceId: settings.general.micDeviceId,
          onChunk: (pcm) => {
            window.api.asrChunk({
              pcmBase64: bytesToBase64(new Uint8Array(pcm)),
              sampleRate: 16000
            })
          }
        })
      } catch (err) {
        const e = err as Error
        const name = e.name ?? ''
        if (name === 'NotAllowedError' || name === 'SecurityError') {
          notice.value =
            '麦克风权限被拒绝。请到 系统设置 → 隐私与安全性 → 麦克风 里勾选 mirrora，然后重启应用。'
        } else if (name === 'NotFoundError') {
          notice.value = '没有找到麦克风设备，请检查系统声音设置。'
        } else if (name === 'NotReadableError') {
          notice.value = '麦克风被其它应用占用，请关闭正在录音的软件后重试。'
        } else {
          notice.value = `录音启动失败（${name || '未知'}）：${e.message}`
        }
      }
    })()
  },

  onCommit: () => {
    void (async () => {
      const rec = recorder
      recorder = null
      if (!rec || !sessionId) {
        return
      }

      const { pcm, avgAmp, peak, sentBytes } = await rec.stop()

      console.log(
        '[InterviewPage] 录音结束：' +
          pcm.byteLength +
          ' 字节, avgAmp=' +
          avgAmp +
          ', peak=' +
          peak +
          ', 已流式送出=' +
          sentBytes +
          'B'
      )

      if (pcm.byteLength < 3200) {
        notice.value = '没听到声音，请再说一次'
        return
      }

      if (avgAmp < 120) {
        notice.value =
          `麦克风音量太低（${avgAmp}），几乎没录到声音。` +
          '请检查：① 系统设置 → 声音 → 输入 里音量是否调高；' +
          '② 是否选错了输入设备（不该是 iPhone 连续互通）；' +
          '③ 对着麦克风说大声一点。'
        return
      }

      await new Promise((r) => setTimeout(r, 150))

      const __t = Date.now()
      const stop = await window.api.asrStop()
      console.log('[InterviewPage] asrStop 耗时 ' + (Date.now() - __t) + 'ms')
      const recv = stop.ok ? stop.data.receivedBytes : -1
      console.log('[InterviewPage] 送达对比 renderer=' + sentBytes + 'B main=' + recv + 'B')
      const text = stop.ok ? stop.data.text.trim() : ''
      console.log(
        '[InterviewPage] ASR 返回:',
        JSON.stringify(text.slice(0, 40)),
        '长度',
        text.length
      )

      partialText.value = ''

      if (!text) {
        notice.value = '没听清，请再说一次'
        return
      }

      const res = await window.api.sessionAnswer({
        sessionId,
        text,
        source: 'voice'
      })
      if (!res.ok) {
        errorMsg.value = res.message
      }
    })()
  },

  onCancel: () => {
    void recorder?.stop()
    recorder = null
    partialText.value = ''
    if (state.value === 'listening') state.value = 'listening'
  }
})

const { holding: pttHolding, level: pttLevel, heldMs: pttHeldMs } = pttApi

onMounted(async () => {
  let sec = 0
  clock = window.setInterval(() => {
    sec += 1
    elapsed.value =
      String(Math.floor(sec / 60)).padStart(2, '0') + ':' + String(sec % 60).padStart(2, '0')
  }, 1000)

  unsubscribe = window.api.onSessionEvent((e) => onEvent(e as { type: string }))

  const offPhase = window.api.onAsrPhase((e) => {
    if (e.phase === 'ready') {
      asrReady.value = true
      notice.value = null
      return
    }
    if (e.phase === 'failed') {
      asrReady.value = false
      notice.value = `语音识别不可用：${e.message ?? '未知原因'}`
      return
    }
    if (e.phase === 'asset-download') {
      notice.value = e.message ?? '正在下载语音模型…'
    }
  })

  const offTranscript = window.api.onAsrTranscript((e) => {
    if (e.isFinal) {
      partialText.value = ''
    } else {
      partialText.value = e.text
    }
  })

  const offError = window.api.onAsrError((e) => {
    asrReady.value = false
    notice.value = `语音识别错误：${e.message}`
  })

  cleanups.push(offPhase, offTranscript, offError)

  const unlockOnce = (): void => {
    ttsPlayer.unlock()
  }
  window.addEventListener('pointerdown', unlockOnce, { once: true })
  window.addEventListener('keydown', unlockOnce, { once: true })
  cleanups.push(() => window.removeEventListener('pointerdown', unlockOnce))
  cleanups.push(() => window.removeEventListener('keydown', unlockOnce))

  const offTtsAudio = window.api.onTtsAudio((e) => {
    ttsPlayer.push(e)
  })
  const offTtsSynth = window.api.onTtsSynthDone((e) => {
    ttsPlayer.markSynthDone(e)
  })
  const offTtsPhase = window.api.onTtsPhase((e) => {
    if (e.phase === 'ready') {
      console.log('[InterviewPage] 语音引擎就绪:', e.message ?? '')
      return
    }
    if (e.phase === 'failed') {
      console.warn('[InterviewPage] 语音引擎不可用:', e.message ?? '未知原因')
      return
    }
    if (e.phase === 'loading') console.log('[InterviewPage] 语音引擎加载中:', e.message ?? '')
  })
  const offTtsError = window.api.onTtsError((e) => {
    console.warn('[InterviewPage] 合成错误:', e.message)
  })
  cleanups.push(offTtsAudio, offTtsSynth, offTtsPhase, offTtsError)

  void (async () => {
    const st = await window.api.ttsStatus()
    if (st.ok && st.data.ready) {
      console.log('[InterviewPage] TTS 已就绪 engine=' + st.data.engine)
      return
    }
    const r = await window.api.ttsWarmup()
    if (r.ok) console.log('[InterviewPage] TTS 就绪 engine=' + r.data.engine)
    else console.warn('[InterviewPage] TTS 启动失败:', r.message)
  })()

  void (async () => {
    const st = await window.api.asrIsReady()
    if (st.ready) {
      asrReady.value = true
      console.log('[InterviewPage] ASR 已就绪（主进程预热）')
      return
    }

    const r = await window.api.asrWarmup()
    if (r.ok && r.data.ready) {
      asrReady.value = true
      console.log('[InterviewPage] ASR 就绪（本次预热）')
    } else if (!r.ok) {
      asrReady.value = false
      notice.value = `语音识别启动失败：${r.message}`
      console.error('[InterviewPage] ASR 启动失败', r.message)
    }
  })()

  const res = await window.api.sessionStart({
    workspaceId: props.workspaceId,
    scenarioId: props.scenarioId,
    scoringEnabled: props.scoringEnabled,
    preset: props.preset,
    followupLevel: settings.general.followupLevel,
    withVoice: settings.general.ttsEnabled
  })

  if (!res.ok) {
    errorMsg.value = res.message
    state.value = 'idle'
    failed.value = true
    return
  }

  sessionId = res.data.sessionId
  effective.value = res.data.effectiveConfig
  total.value = res.data.effectiveConfig.question_count
})

onBeforeUnmount(() => {
  if (clock) window.clearInterval(clock)
  unsubscribe?.()
  for (const fn of cleanups) fn()
  ttsPlayer.reset()
  void recorder?.stop()
  recorder = null
})

async function closeSession(): Promise<void> {
  if (!sessionId) return
  const ok = window.confirm(
    '结束这场面试？\n\n结束后本次面试标记为「已关闭」，与「答完最后一题」区分开。历史记录会保留，但无法继续作答。'
  )
  if (!ok) return
  const id = sessionId
  sessionId = null
  await window.api.sessionClose({ sessionId: id })
}

function confirmLeave(): boolean {
  if (finished.value || !sessionId) return true
  return window.confirm(
    '这场面试还没结束。\n\n离开会把本轮标记为「已关闭」，历史记录会保留。确定离开？'
  )
}

async function leaveWithClose(): Promise<void> {
  if (sessionId && !finished.value) {
    const id = sessionId
    sessionId = null
    await window.api.sessionClose({ sessionId: id })
  }
}

defineExpose({ confirmLeave, leaveWithClose })
</script>

<template>
  <div class="panel">
    <div v-if="errorMsg" class="banner banner--err">
      <span class="banner__dot" />
      <span class="banner__text">{{ errorMsg }}</span>
      <button class="banner__x" @click="errorMsg = null">×</button>
    </div>
    <div v-else-if="notice" class="banner banner--info">
      <span class="banner__dot" />
      <span class="banner__text">{{ notice }}</span>
      <button class="banner__x" @click="notice = null">×</button>
    </div>

    <div class="hud">
      <span v-if="failed" class="hud__item hud__item--off">本场未能开始</span>
      <span v-if="effective?.scenario_name" class="hud__item">
        {{ effective.scenario_name }} v{{ effective.scenario_version }}
      </span>
      <span v-if="effective" class="hud__item tnum">共 {{ effective.question_count }} 题</span>
      <span
        class="hud__item"
        :class="{ 'hud__item--off': effective && !effective.scoring_enabled }"
      >
        {{ effective?.scoring_enabled ? '本轮评分开启' : '本轮不评分' }}
      </span>
      <span class="hud__gap" />
      <button v-if="sessionId" class="end-btn" type="button" @click="closeSession">结束面试</button>
      <button v-else-if="failed" class="end-btn" type="button" @click="emit('closed', '')">
        离开并清理
      </button>
    </div>

    <ChatStream :messages="messages" :thinking="state === 'thinking'" />

    <div v-if="partialText" class="partial">
      <span class="partial__dot" />
      <span class="partial__text">{{ partialText }}</span>
    </div>

    <Composer
      :holding="pttHolding"
      :level="pttLevel"
      :held-ms="pttHeldMs"
      :locked="locked || !asrReady"
      :locked-reason="state === 'thinking' ? 'thinking' : undefined"
      @ptt-down="pttApi.start"
      @ptt-up="pttApi.end"
    />
  </div>
</template>

<style scoped>
.end-btn {
  align-self: flex-end;
  margin: 8px 16px 0;
  padding: 6px 14px;
  border-radius: 8px;
  background: var(--surface-2);
}

.hud {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 16px;
  border-bottom: 1px solid var(--stroke-1);
  font-size: 11.5px;
  color: var(--text-3);
}
.hud__item {
  padding: 2px 8px;
  border-radius: var(--r-pill);
  background: var(--chip);
}
.hud__item--off {
  color: var(--warn);
}
.hud__gap {
  flex: 1 1 auto;
}
.end-btn {
  padding: 4px 10px;
  border-radius: var(--r-chip);
  background: var(--danger-dim);
  color: var(--danger);
  font-size: 11.5px;
}
.panel {
  flex: 1 1 auto;
  display: flex;
  flex-direction: column;
  min-height: 0;
  min-width: 0;
}

.banner {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 7px 22px;
  font-size: 11.5px;
  border-bottom: 1px solid var(--stroke-1);
}

.banner--info {
  color: var(--text-3);
  background: color-mix(in srgb, var(--accent-dim) 40%, transparent);
}

.banner--err {
  color: var(--danger);
  background: color-mix(in srgb, var(--danger) 10%, transparent);
}

.banner__dot {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: currentColor;
  flex: 0 0 auto;
}

.banner__text {
  flex: 1 1 auto;
  min-width: 0;
}

.banner__x {
  flex: 0 0 auto;
  width: 16px;
  height: 16px;
  color: inherit;
  opacity: 0.6;
}

.banner__x:hover {
  opacity: 1;
}

.answer {
  flex: 0 0 auto;
  display: flex;
  gap: 8px;
  padding: 10px 22px;
  border-top: 1px solid var(--stroke-1);
}

.answer__input {
  flex: 1 1 auto;
  min-width: 0;
  padding: 8px 10px;
  border-radius: 8px;
  background: var(--chip-input);
  border: 1px solid var(--stroke-1);
  color: var(--text-1);
  font: inherit;
  font-size: 12.5px;
  line-height: 1.5;
  resize: none;
  outline: none;
  user-select: text;
}

.answer__input:focus {
  border-color: var(--accent-line);
}

.answer__input:disabled {
  opacity: 0.5;
}

.answer__side {
  flex: 0 0 auto;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.answer__btn {
  padding: 0 12px;
  height: 28px;
  border-radius: 7px;
  font-size: 12px;
  white-space: nowrap;
}

.answer__btn--ghost {
  background: var(--chip);
  color: var(--text-2);
}

.answer__btn--ghost:hover:not(:disabled) {
  background: var(--chip-hover);
}

.answer__btn--primary {
  background: var(--accent-dim);
  color: var(--accent-hi);
}

.answer__btn--primary:hover:not(:disabled) {
  background: var(--accent-line);
}

.answer__btn:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

.partial {
  flex: 0 0 auto;
  display: flex;
  align-items: flex-start;
  gap: 8px;
  margin: 0 22px 8px;
  padding: 8px 12px;
  border-radius: var(--r-chip);
  background: color-mix(in srgb, var(--accent-dim) 50%, transparent);
  font-size: 12.5px;
  line-height: 1.5;
  color: var(--text-1);
}

.partial__dot {
  flex: 0 0 auto;
  width: 5px;
  height: 5px;
  margin-top: 6px;
  border-radius: 50%;
  background: var(--accent-hi);
  animation: pulse 1.1s var(--ease) infinite;
}

.partial__text {
  flex: 1 1 auto;
  min-width: 0;
}
</style>
