# ADR-0005 · TTS 管线：合成在主进程、播放在渲染层

- 状态：已采纳
- 日期：2026-11-30
- 代码：`src/main/voice/tts.ts`、`src/main/ipc/voice.ts`、`src/renderer/src/lib/useVoicePlayer.ts`

## 背景

需要一个可打断（抢话）、可调音量、能与麦克风做闪避的语音播报链路。

## 决策

### D1 合成在主进程、播放在渲染层

Electron 主进程没有 Web Audio，出声只能 spawn `afplay` 之类外部进程：抢话要杀进程、
无法调音量、无法闪避。因此拆为：

| 位置 | 职责 |
|---|---|
| `resources/tts-local`（Python 子进程） | 合成，吐 int16 PCM 块 |
| `main/voice/tts.ts` | spawn、协议、代（seq）管理、看门狗 |
| `ipc/voice.ts` | 把音频块广播给渲染层 |
| `useVoicePlayer.ts` | 真正出声，播完 ack |

PCM 走 base64 IPC：32 kHz / 16 bit 约 64 KB/s，base64 后 85 KB/s，一句话 < 3 s，可承受。

### D2 世代（seq）双端丢弃

每次 `speak` 分配递增 `seq`。`interrupt()` 把当前代置 -1。旧代音频块在 main 与
renderer **两侧**都丢弃，任一侧漏掉就会听到上一句尾巴。

### D3 解锁麦克风绑「播完」而非「合成完」

合成完只代表音频进了队列。早解锁会让用户听到一半就开口，ASR 把题目声音录进去。
渲染层队列放空后回 `voice:ttsPlaybackDone` 才推进 `TTS_DONE`。

兜底链：spoken=false（无引擎）→ runner 等 600 ms 当说完，避免麦克风永不解锁。

### D4 整句合成后播放（`WHOLE_UTTERANCE`，默认开）

GPT-SoVITS 在本机 CPU 上 RTF 1.0–1.5，分块流式播放时块间空档 1.8–2.4 s，
播放端 1.1 s 预缓冲顶不住，听感是「说两个词停一下」。

改为先扣住音频块，`done` 后一次性交付：代价是开口前多等（整题 5–6 s 音频约合成
6–10 s），换中途不断。想两头都要只能换引擎。

`MIRRORA_TTS_WHOLE=0` 回退流式。

### D5 回调必须合并而非覆盖

`events = { ...events, ...evts }`。启动预热只注册 `onPhase`/`onError`，音频广播
`onAudio` 在 `voice:ttsWarmup` 时注册。若写成 `events = evts` 且 `if (child) return`
在赋值之后，第二次调用直接返回、回调没进 events，症状是「面试官不出声」。
因属历史坑且 `asr.ts` 仍存在同一问题的变体，见 `docs/issues/0001`。

### D6 预合成与首包延迟

LLM 流式出题时第一句一到即排队合成，等 `speak()` 接管时音频已在缓冲，首声从 3–5 s
压到 1 s 级。只有第一段短切；后续攒成一段——每次切分都是一次完整引擎推理
（参考特征重算 + 首包 1–3.5 s），实测同一题切 3 段需 17 s，切 2 段约 8 s。

### D7 看门狗

合成完但渲染层不 ack（AudioContext 挂起、进程忙、设备切换失败）时，看门狗推进状态机。
未加看门狗的症状是「说完话麦克风永不解锁」，比没声音更难查。流式合成期间不挂看门狗
（首包 2–4 s，4 s 看门狗会在首包前超时，曾把整道题静音）。

### D8 Docker 模式为可选

`MIRRORA_TTS_DOCKER=1` 用容器承载 GPT-SoVITS，默认走本地 python3。容器按名
`mirrora-tts-<pid>` 启动，shutdown 时按名停止，避免 `docker run` 客户端被杀后残留。

## 后果

- 预热必须在启动时做（`tts.prime()` 发一次真实合成，付掉 g2pw 多音字与 BERT 特征的
  首次初始化：实测冷启动首包 24.5 s / 整句 32.7 s，稳态 4.3 s / 7.4 s）。
- 硬编码的绝对路径（GPT-SoVITS / CosyVoice venv）见 `docs/issues/0002`。
