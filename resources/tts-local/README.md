# resources/tts-local

面试官语音合成子进程。协议与 `resources/asr-local` 同构：stdio + 一行一个 JSON。

## 为什么要独立进程

GPT-SoVITS 依赖 torch（约 2GB），装在 Electron 里既不能打包也不该阻塞主进程。
独立 Python 进程 + stdio 的另一个好处：**崩溃只影响语音**，面试会话不受影响。

## 协议

| 方向 | 消息 | 说明 |
| --- | --- | --- |
| → | `{"type":"init","engine":"auto","voice":"hutao"}` | 启动。engine: auto / sovits / say |
| ← | `{"type":"ready","engine":"say","sampleRate":32000,"voice":"hutao"}` | 就绪 |
| → | `{"type":"synthesize","seq":7,"text":"..."}` | 合成一段 |
| ← | `{"type":"audio","seq":7,"pcm":"<int16le b64>","sampleRate":32000}` | 流式音频块 |
| ← | `{"type":"done","seq":7}` | 本段合成结束 |
| → | `{"type":"interrupt"}` | 抢话打断，作废当前 seq |
| ← | `{"type":"interrupted","seq":7}` | 已中断 |
| → | `{"type":"stop"}` | 退出 |

`seq` 是防串音的钥匙：渲染层只播放"当前代"的音频块，
被打断那一代的晚到块直接丢弃。

## 引擎

### GPT-SoVITS（主）

需要本机有 GPT-SoVITS 仓库，路径解析顺序：
`MIRRORA_SOVITS_HOME` 环境变量 → `voices/<voice>.json` 的 `home` → `~/GPT-SoVITS`。

同时兼容两种入口：v2 系的 `TTS(configs).run(...)` 与老版
`change_*_weights + get_tts_wav(...)`。哪版能导入就用哪版。

参考音频 3~10 秒，`prompt_text` 必须与参考音频**逐字一致**，
否则音色漂移（这是 GPT-SoVITS 最常见的踩坑点）。

### say（降级）

没有 GPT-SoVITS 时自动降级到 macOS `say`（默认 `Ting-Ting` 普通话）。
协议、IPC、播放、抢话全部照常工作，只是音色不是胡桃。
这样整条双工链路可以先跑通、先调延迟，模型后补。

## 本地自测

一条命令跑全链路（init → 流式 audio → interrupt → 新 seq → stop）：

```bash
python3 resources/tts-local/selftest.py
```

覆盖 9 项断言，退出码 0 即全部通过。本机没有 GPT-SoVITS 时走 say 降级，
协议/抢话逻辑与真实引擎完全一致，适合在没有模型时验证双工链路。

手工验证单条链路：

```bash
cd resources/tts-local
printf '%s\n' \
  '{"type":"init","engine":"auto","voice":"hutao"}' \
  '{"type":"synthesize","seq":1,"text":"请先做个自我介绍"}' \
  '{"type":"stop"}' | python3 main.py
```

`synthesize` 会吐若干条 `audio`，最后一条 `done` —— 说明链路通。
