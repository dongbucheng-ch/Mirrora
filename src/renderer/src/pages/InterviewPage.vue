<script setup lang="ts">
import { ref, computed, onMounted, onBeforeUnmount, watch } from 'vue'
import type { Message, Phase, InterviewerState, InterviewSession } from '../types'
import ChatStream from '../components/ChatStream.vue'
import Composer from '../components/Composer.vue'
import { usePtt } from '../lib/usePtt'
import { settings } from '../stores/settings'
import { startRecording, type RecorderHandle } from '../lib/useRecorder'
import { useVoicePlayer } from '../lib/useVoicePlayer'

const props = defineProps<{ session: InterviewSession }>()

const emit = defineEmits<{
  (e: 'progress', p: { phase: Phase; idx: number; total: number; elapsed: string }): void
}>()

const PREVIEW = new URLSearchParams(location.search).get('state')

const state = ref<InterviewerState>('thinking')
const phase = ref<Phase>('intro')
const turnIdx = ref(1)
const total = ref(props.session.preset === 'quick' ? 8 : 15)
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

let uid = 0
function push(role: Message['role'], text: string, extra: Partial<Message> = {}): Message {
  messages.value.push({ id: 'm' + ++uid, role, text, ...extra })
  return messages.value[messages.value.length - 1]
}

function onEvent(e: { type: string; [k: string]: unknown }): void {
  switch (e.type) {
    case 'session:ready':
      total.value = Number(e.plannedTurns ?? total.value)
      state.value = 'thinking'
      break

    case 'phase:changed':
      phase.value = e.phase as Phase
      break

    case 'question:start': {
      const text = String(e.text ?? '')
      currentTurnId.value = String(e.turnId ?? '')
      turnIdx.value = Number(e.idx ?? turnIdx.value)
      phase.value = e.phase as Phase
      state.value = 'speaking'
      push('interviewer', text, {
        phase: phase.value,
        turn: turnIdx.value
      })
      break
    }

    case 'tts:started':
      ttsPlayer.begin(String(e.turnId ?? ''))
      break

    case 'tts:finished':
      ttsPlayer.clearTurn(String(e.turnId ?? ''))
      state.value = 'listening'
      break

    case 'listening:on':
      listening.value = true
      break

    case 'listening:off':
      listening.value = false
      break

    case 'answer:committed':
      push('candidate', String(e.text ?? ''))
      break

    case 'turn:scored':
      notice.value = null
      state.value = 'thinking'
      break

    case 'followup:planned':
      notice.value = `第 ${Number(e.depth ?? 1)} 次追问`
      break

    case 'session:finished':
      state.value = 'idle'
      notice.value = '面试结束'
      if (clock) {
        window.clearInterval(clock)
        clock = null
      }
      break

    case 'session:error':
      errorMsg.value = String(e.message ?? '出错了')
      state.value = 'idle'
      break

    case 'notice':
      notice.value = String(e.message ?? '')
      break

    default:
      break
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
    profileId: props.session.id,
    preset: props.session.preset,
    followupLevel: 'standard',
    withVoice: true
  })

  if (!res.ok) {
    errorMsg.value = res.message
    state.value = 'idle'
    return
  }

  sessionId = res.data.sessionId
})

onBeforeUnmount(() => {
  if (clock) window.clearInterval(clock)
  unsubscribe?.()
  for (const fn of cleanups) fn()
  ttsPlayer.reset()
  void recorder?.stop()
  recorder = null
  if (sessionId) void window.api.sessionEnd({ sessionId, reason: 'user' })
})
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
