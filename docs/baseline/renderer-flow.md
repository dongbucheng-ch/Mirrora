# 当前渲染层流程基线

- 基线提交：`c08821d`（2026-12-01）
- 来源：`docs/records/0.3-behavior-baseline.md` §2、§5、§6、§8
- 用途：渲染层流程、录音与播放的事实参照

---

## 一、入口与视图

| 项 | 事实 |
|---|---|
| 启动落点 | `?view=` 或默认 `sessions` `src/renderer/src/router/index.ts:17-21` |
| 视图 | `sessions`、`interview`、`rag`、`settings`、`setup` `router/index.ts:5` |
| 新建面试 | SessionsPage → `startNew()` → setup |
| 进入面试 | 会话列表行点击 → `enterSession()` → interview；**向导第 1 步被 JD 条件阻断** |
| 面试启动 | InterviewPage 挂载时调用 `session:start` `InterviewPage.vue:355-360` |
| 面试结束 | 组件卸载时调用 `session:end` `InterviewPage.vue:378`；无结束按钮/快捷键 |

## 二、渲染层状态机（SM-02）

`src/renderer/src/lib/sessionView.ts` 是纯函数归约器：

```ts
applySessionEvent(view, event) → { next, effects }
```

| 事件 | 状态变化 | effects |
|---|---|---|
| `session:ready` | total=plannedTurns，state=thinking | — |
| `phase:changed` | phase | — |
| `question:start` | state=speaking，追加 interviewer 消息，currentTurnId | — |
| `tts:started` | 不变 | `ttsBegin` |
| `tts:finished` | state=listening | `ttsClear` |
| `listening:on/off` | listening 布尔 | — |
| `answer:committed` | 追加 candidate 消息 | — |
| `followup:planned` | notice=第 N 次追问 | — |
| `session:finished` | state=idle，notice=面试结束 | `stopClock` |
| `session:error` | state=idle，errorMsg | — |
| `notice` | notice | — |
| 未知事件 | 原对象 | — |

- 实际可达状态：thinking / speaking / listening / idle。
- `transcribing` 只在类型中，`applySessionEvent` 从不设置。
- 状态由主进程事件派生；渲染层不维护业务真相。
- `session:snapshot` 未在 preload 暴露，漏事件后无法重同步。

## 三、PTT 与录音

### 3.1 PTT

| 项 | 事实 |
|---|---|
| 触发 | Composer pointerdown/up `Composer.vue:20-28`；空格键 `usePtt.ts:60-72` |
| 锁定 | `locked = state === 'thinking'` `InterviewPage.vue:44`；Composer 额外叠加 `!asrReady` |
| 短按 | <300 ms 视为取消 `usePtt.ts:52` |
| 失焦 | 取消当前按住 `usePtt.ts:74-76` |
| 电平 | 正弦波 + `Math.random()` 模拟，不是真实麦克风电平 `usePtt.ts:34-38` |

### 3.2 录音

| 项 | 事实 |
|---|---|
| 约束 | 单声道、`echoCancellation:false`、`noiseSuppression:false`、`autoGainControl:true` `useRecorder.ts:44-49` |
| 设备 | 指定 `deviceId`，`Overconstrained/NotFound` 回退默认 `useRecorder.ts:51-68` |
| 采样 | `ScriptProcessorNode` 4096 帧，线性抽取到 16 kHz `useRecorder.ts:86-112` |
| 流式 | 每约 100 ms 通过 `onChunk` 送 ASR `useRecorder.ts:107-111` |
| 首部静音 | 200 ms `useRecorder.ts:114-117` |
| 松手 | 等 120 ms → 摘回调 → 补 `sendBuf` 残留 → 补 500 ms 静音 `useRecorder.ts:142-158` |
| 电平统计 | `avgAmp` / `peak` 来自真实样本 `useRecorder.ts:90-95,171-172` |
| 门禁 | <3200 字节或 avgAmp<120 → 提示，不提交 `InterviewPage.vue:197-209` |

### 3.3 音频到 ASR

```
onChunk(ArrayBuffer) → bytesToBase64 → window.api.asrChunk({pcmBase64, sampleRate:16000})
→ ipcRenderer.send('voice:asrChunk') → main ipc/voice → asr.pushPcm
```

- ASR 未 ready 时 `pushPcm` 静默丢弃 `src/main/voice/asr.ts:246-249`。
- 松手后 `voice:asrStop` → `asr.stopAndFlush()`；最多等 2.5 s。

## 四、TTS 播放

| 项 | 事实 |
|---|---|
| 合成 | 主进程 `tts.ts` spawn 子进程，音频块经 `voice:ttsAudio` 广播 |
| 播放 | `useVoicePlayer` 用 AudioContext 解码 Int16 PCM 并播放 `useVoicePlayer.ts:61-130` |
| 预缓冲 | 1.1 s 或 900 ms，二者先到 `useVoicePlayer.ts:26-27,149-183` |
| 世代 | `begin(turnId)` 切换世代；旧块丢弃 `useVoicePlayer.ts:155-163,195-207` |
| 合成完成 | `voice:ttsSynthDone` → `markSynthDone`；队列放空 + `synthDone` 才 ack `useVoicePlayer.ts:138-147` |
| 播放完成 | `onFinished(turnId)` → `window.api.ttsPlaybackDone` → 主进程 `TTS_DONE` |
| 打断 | PTT 按下时 `ttsInterrupt` + `ttsPlayer.interrupt()` `InterviewPage.vue:125-141` |
| 兜底 | 单块播放定时器 `时长 + 500 ms`，最低 200 ms `useVoicePlayer.ts:122-123` |

## 五、事件订阅与生命周期

- 订阅 `session:event`、`voice:asrPhase`、`voice:asrTranscript`、`voice:asrError`、`voice:ttsAudio`、`voice:ttsSynthDone`、`voice:ttsPhase`、`voice:ttsError`。
- `onMounted` 预热 TTS 与 ASR，再 `session:start`。
- `onBeforeUnmount` 清时钟、退订、重置播放器、停止录音、`session:end`。
- 时钟每秒更新 `elapsed`。

## 六、失败处理

| 失败 | 渲染层行为 |
|---|---|
| `session:start` 失败 | `errorMsg` + state=idle |
| ASR 启动失败 | notice「语音识别启动失败」，PTT 锁定 |
| ASR 运行错误 | asrReady=false + notice |
| 录音权限/设备错误 | 按 `NotAllowedError`/`NotFoundError`/`NotReadableError` 给不同提示 |
| 录音过短/音量低 | notice，不提交 |
| ASR 空文本 | notice「没听清，请再说一次」 |
| TTS 失败 | 只 console.warn；主进程 600 ms 兜底推进 |
| `session:error` | state=idle + errorMsg |
| 报告 | 无报告页面/内容 |

## 七、不可达/未接线路径

- `transcribing` 渲染状态不可达。
- 文本作答控件不存在，`sessionAnswer(source:'text')` 无 UI 入口。
- 面试结束按钮/快捷键不存在。
- 抢话分支之外的 `lockedReason='speaking'` 不可达。
- PTT 电平是模拟值。
- `session:snapshot` 未暴露。
