<script setup lang="ts">
/**
 * 面试页。
 *
 * ── 数据来源 ────────────────────────────────────────────────
 *   本页不产出任何题目。所有内容来自主进程的事件流（session:event），
 *   由 src/main/interview/runner.ts 驱动状态机产生。
 *   本页只做两件事：
 *     ① 事件 → 视觉（question:start 就显示题目，tts:finished 就解锁麦克风）
 *     ② 手势 → IPC（按住说话、打字、跳过、结束）
 *
 * ── 为什么 not 本地维护面试状态 ──────────────────────────────
 *   docs/04 开头：「一场面试的唯一真相是 sessions.state + SessionSnapshot」。
 *   本地再维护一份 phase / turnIdx 必然与 main 侧漂移
 *   （典型 bug：界面显示第 3 题，实际已经第 4 题了）。
 *   所以这里只保存"界面需要渲染的"东西：消息列表、输入框、计时器。
 */
import { ref, computed, onMounted, onBeforeUnmount, watch } from 'vue'
import type { Message, Phase, InterviewerState, InterviewSession } from '../types'
import ChatStream from '../components/ChatStream.vue'
import Composer from '../components/Composer.vue'
import { usePtt } from '../lib/usePtt'
import { settings } from '../stores/settings'
import { startRecording, type RecorderHandle } from '../lib/useRecorder'
import { useVoicePlayer } from '../lib/useVoicePlayer'

const props = defineProps<{ session: InterviewSession }>()

/** 把当前阶段/进度上报给外壳的标题栏 */
const emit = defineEmits<{
  (e: 'progress', p: { phase: Phase; idx: number; total: number; elapsed: string }): void
}>()

const PREVIEW = new URLSearchParams(location.search).get('state')

/*
 * 顺序要求（踩过的坑）：
 *   watch / onMounted 必须在所有 ref 声明之后。
 *   watch 注册时会立即求值一次 getter 建立依赖，引用尚未声明的 const 会抛
 *   "Cannot access 'x' before initialization"，而这是 setup 阶段异常，
 *   Vue 会让整个组件渲染失败（main 区空白），表现是"点了会话但界面没变"。
 */

/* ---------------- 界面状态（不参与业务判断）---------------- */

const state = ref<InterviewerState>('thinking')
const phase = ref<Phase>('intro')
const turnIdx = ref(1)
const total = ref(props.session.preset === 'quick' ? 8 : 15)
const elapsed = ref('00:00')
const messages = ref<Message[]>([])
const currentTurnId = ref<string | null>(null)
const listening = ref(false)
/** 录音句柄。按住时创建，松手时 stop 并送 ASR */
let recorder: RecorderHandle | null = null
/**
 * 面试官语音播放器。
 *
 * 为什么放在渲染层：main 进程没有 Web Audio，抢话、闪避、音量
 * 都只能在渲染层的 AudioContext 上做（见 useVoicePlayer.ts 注释）。
 * 播完的 ack 直接驱动状态机解锁麦克风，界面不参与判断。
 */
const ttsPlayer = useVoicePlayer({
  onFinished: (turnId) => window.api.ttsPlaybackDone({ turnId })
})

/** ASR 是否就绪。未就绪时 PTT 禁用并提示。 */
const asrReady = ref(false)
/** 实时识别文本（isFinal=false 的部分结果），显示在 PTT 上方 */
const partialText = ref('')
const errorMsg = ref<string | null>(null)
const notice = ref<string | null>(null)

let sessionId: string | null = null
let clock: number | null = null
let unsubscribe: (() => void) | null = null
/** 所有事件订阅的清理函数 */
const cleanups: (() => void)[] = []

/* ---------------- 派生 ---------------- */

/*
 * PTT 锁。
 *
 * 为什么不锁 speaking：面试官还在念题时，用户开口是正常行为（抢话），
 * 锁住的话用户按下去毫无反应，只能干等题目念完 —— 体感像卡住。
 * 机器层由 PTT_DOWN 在 asking 状态直接推进到 listening（见 machine.ts）。
 */
const locked = computed(() => state.value === 'thinking')

/* ---------------- 上报标题栏 ---------------- */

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

/* ---------------- 工具 ---------------- */

/**
 * Uint8Array → base64。
 *
 * 为什么不用 btoa(String.fromCharCode(...arr))：
 *   spread 会把整个数组展开成参数，PCM 有几十万字节，
 *   超过函数参数上限会抛 RangeError: Maximum call stack size exceeded。
 *   分块处理。
 */
function bytesToBase64(bytes: Uint8Array): string {
  const CHUNK = 0x8000
  let binary = ''
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK))
  }
  return btoa(binary)
}

/* ---------------- 消息 ---------------- */

let uid = 0
function push(role: Message['role'], text: string, extra: Partial<Message> = {}): Message {
  messages.value.push({ id: 'm' + ++uid, role, text, ...extra })
  return messages.value[messages.value.length - 1]
}

/* ---------------- 事件处理 ---------------- */

/**
 * 把主进程的事件翻译成界面变化。
 *
 * 为什么不在这里做业务判断（比如"答完了要不要追问"）：
 *   那是状态机的职责。界面只是显示器 ——
 *   事件说 question:start 就显示题目，说 session:finished 就结束。
 *   有了这条纪律，改追问策略时不用碰这个文件。
 */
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
      // 开启新的一代播报（player 靠它来丢弃上一题的迟到音频）
      ttsPlayer.begin(String(e.turnId ?? ''))
      break

    case 'tts:finished':
      // TTS 播完才解锁麦克风（docs/04：asking → listening 的唯一入口）
      //
      // 注意顺序：先把播放器这一代清掉，再切界面态。
      //   反过来的话，clearTurn 之前到达的音频块会被判为"当前代"继续播放，
      //   表现就是题目文字已经出来、麦克风已解锁，耳机里还响着半句。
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

/* ---------------- 按住说话 ---------------- */

const pttApi = usePtt({
  staticLevel: PREVIEW === 'holding' ? 0.8 : undefined,
  locked: () => locked.value,
  onStart: () => {
    // 按下即开始采集。失败（没权限 / 没设备）要把状态退回去，
    // 否则界面会一直显示"正在说话"但什么都没录到。
    void (async () => {
      /*
       * 抢话：面试官还在念题时按下麦克风。
       *
       * 三步缺一不可：
       *   ① ttsInterrupt() 掐 Python 侧还在合成的音频
       *   ② ttsPlayer.interrupt() 掐渲染层队列里已收到的音频
       *   ③ sessionPttDown 让状态机从 asking 推到 listening ——
       *      少了这步，下面 session:answer 里的 PTT_UP 会被
       *      当作非法迁移静默忽略，ASR_FINAL 跟着被丢弃，
       *      用户说了话完全没反应（踩过的坑）。
       */
      // 手势里顺手解锁 AudioContext（suspended 时播放静默且不回调）
      ttsPlayer.unlock()
      if (state.value === 'speaking') {
        void window.api.ttsInterrupt()
        ttsPlayer.interrupt()
        /*
         * PTT_DOWN 不等结果 —— 状态机推进与开始录音并行。
         *
         * 等它返回（一次 IPC 往返）期间用户已经在说话，
         * 那几十毫秒的起音会被漏掉（吞字）。派发失败的日志
         * 放到 then/catch 里，不阻塞录音启动。
         */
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
        // 流式送音频：按住期间就不断把 PCM 送给 asr-local，
        // 这样松手时只剩最后 ~100ms 要处理，出字延迟从「音频时长」降到几百毫秒。
        recorder = await startRecording({
          // ② 从设置里读输入设备，避免选到不在身边的设备（如 iPhone 连续互通）
          deviceId: settings.general.micDeviceId,
          onChunk: (pcm) => {
            window.api.asrChunk({
              pcmBase64: bytesToBase64(new Uint8Array(pcm)),
              sampleRate: 16000
            })
          }
        })
      } catch (err) {
        // 把真实错误分类，别都用一句"无法打开麦克风"盖住：
        //   NotAllowedError / SecurityError → 权限被拒，要引导去系统设置
        //   NotFoundError                   → 没有输入设备
        //   NotReadableError                → 设备被占用（另一个 App 在录音）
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

      // 注意：这里不直接改 state。
      // 状态机的唯一真相在 main（docs/04），界面自己改会和快照漂移。
      // 识别完成的标志是 session:answer 返回成功，那时 state 会由
      // turn:scored / question:start 事件驱动。

      // 音频在按住期间已经流式送完了（见 onStart 的 onChunk）。
      // 这里 stop 只为拿时长与音量做校验 —— 不再重复送音频。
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

      // 太短的按压不算一次作答
      if (pcm.byteLength < 3200) {
        // 3200 字节 = 0.1 秒 16k 16bit
        notice.value = '没听到声音，请再说一次'
        return
      }

      /*
       * ③ 音量门禁。
       *
       * 为什么要这道检查：
       *   Apple Speech 的 VAD 对音量很敏感 —— 实测同一句话，
       *   avgAmp=99 时识别 0 个字，avgAmp=2581 时识别 19 个字。
       *   与其让用户等 500ms 拿到"没听清"，不如立刻指出真正原因：
       *   麦克风没选对 / 被静音 / 离得太远。
       *
       * 阈值 120 的依据：实测环境底噪 30-100，正常说话 300-3000。
       * 取 120 能过滤掉"只有底噪"的情况，又不会误杀轻声说话。
       */
      if (avgAmp < 120) {
        notice.value =
          `麦克风音量太低（${avgAmp}），几乎没录到声音。` +
          '请检查：① 系统设置 → 声音 → 输入 里音量是否调高；' +
          '② 是否选错了输入设备（不该是 iPhone 连续互通）；' +
          '③ 对着麦克风说大声一点。'
        return
      }

      // 等 150ms 让最后一块音频到达子进程，再 flush 收尾。
      // 流式模式下这个等待可以很短 —— 大部分音频早就识别完了。
      await new Promise((r) => setTimeout(r, 150))

      const __t = Date.now()
      const stop = await window.api.asrStop()
      console.log('[InterviewPage] asrStop 耗时 ' + (Date.now() - __t) + 'ms')
      // 两端字节数对比：不等说明音频在 IPC/子进程侧丢了，等则说明吞字在 ASR 内部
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

      // 走真实的作答链路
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

/**
 * 把 usePtt 返回的 ref 拆成模板可直接用的值。
 *
 * 为什么需要这一步：
 *   Vue 模板会自动解包顶层 ref（holding 而不是 holding.value），
 *   但脚本里必须写 .value。直接在模板写 holding.value 会得到 undefined，
 *   表现就是"按住时按钮不变蓝"（踩过）。
 *   解构成同名的 ref 之后，模板用 holding、脚本用 holding.value，两边都对。
 */
const { holding: pttHolding, level: pttLevel, heldMs: pttHeldMs } = pttApi

/* ---------------- 动作 ---------------- */

/* ---------------- 生命周期 ---------------- */

onMounted(async () => {
  // 计时器：只影响显示，不参与业务
  let sec = 0
  clock = window.setInterval(() => {
    sec += 1
    elapsed.value =
      String(Math.floor(sec / 60)).padStart(2, '0') + ':' + String(sec % 60).padStart(2, '0')
  }, 1000)

  unsubscribe = window.api.onSessionEvent((e) => onEvent(e as { type: string }))

  // 订阅 ASR 阶段与实时字幕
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
    // isFinal=false 是实时上屏；true 是这一段定稿，清掉避免残影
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

  // 预留给 onBeforeUnmount
  cleanups.push(offPhase, offTranscript, offError)

  /*
   * 自动播放策略：AudioContext 在没有用户手势时是 'suspended'，
   * 此时播放器 start() 静默无效且 onended 不触发 —— 症状就是
   * "面试官一句都不响，麦克风等到看门狗超时才解锁"。
   * 这里挂一次全局手势，把 AudioContext 提前解锁；
   * once 保证只跑一次，不会持续监听。
   */
  const unlockOnce = (): void => {
    ttsPlayer.unlock()
  }
  window.addEventListener('pointerdown', unlockOnce, { once: true })
  window.addEventListener('keydown', unlockOnce, { once: true })
  cleanups.push(() => window.removeEventListener('pointerdown', unlockOnce))
  cleanups.push(() => window.removeEventListener('keydown', unlockOnce))

  // 订阅面试官播报：音频块 → 播放器；合成结束 → 放空后 ack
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

  // 预热 TTS。主进程启动时已经预热过，这里只查状态，没就绪才自己拉。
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

  // 主进程启动时已预热 ASR，这里先查状态；
  // 只有没就绪才自己发起一次 warmup（比如主进程预热失败时的补救）。
  // 失败必须显示真实原因 —— 只说"启动失败"没法排查。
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

  // 启动面试。TTS 已接入（T21 完成），面试官播报开启。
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
  // 组件卸载时结束会话，避免 runner 里留孤儿
  if (sessionId) void window.api.sessionEnd({ sessionId, reason: 'user' })
})
</script>

<template>
  <!-- 已有的 .shell 由 App.vue 提供，这里只填内容，不要再套一层 -->
  <div class="panel">
    <!-- 提示条：优先级 错误 > 通知 -->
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

    <!-- 实时识别字幕：让用户看到自己说的话有没有被正确识别 -->
    <div v-if="partialText" class="partial">
      <span class="partial__dot" />
      <span class="partial__text">{{ partialText }}</span>
    </div>

    <!--
      Composer 只有一个「按住说话」按钮。
      输入框、跳过/结束按钮、底部工具栏全部去掉 ——
      用户明确要求面试中只保留语音入口，配置都在设置页。
    -->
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

/* 顶部提示条 */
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

/* 文字作答栏 */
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

/* 实时识别字幕 */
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
