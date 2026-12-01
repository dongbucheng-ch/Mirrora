#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
tts-local —— 面试官语音合成子进程（stdio JSON lines 协议）。

与 resources/asr-local 同构：
  main 进程 spawn 本文件，用 stdin/stdout 一行一个 JSON 驱动。

  → {"type":"init","engine":"auto","voice":"hutao"}
  ← {"type":"status","phase":"loading","message":"加载 GPT-SoVITS"}
  ← {"type":"ready","engine":"sovits","sampleRate":32000,"voice":"hutao"}

  → {"type":"synthesize","seq":7,"text":"请先做个自我介绍"}
  ← {"type":"audio","seq":7,"pcm":"<int16le base64>","sampleRate":32000}   × N
  ← {"type":"done","seq":7}

  → {"type":"interrupt"}      打断当前合成（抢话）
  ← {"type":"interrupted","seq":7}

  → {"type":"stop"}
  ← {"type":"stopped"}

── 为什么分成"合成线程 + 读 stdin 线程" ──────────────────────
  GPT-SoVITS 一次合成要 1~3 秒，期间主线程若卡在推理里，
  stdin 的 interrupt 消息根本读不到 —— 抢话就失效了。
  所以：读 stdin 永远在一个线程里（收到 interrupt 只把
  _cancel_seq 改成 -1），合成在另一个线程里每产出一块就检查一次。

── 为什么引擎可以降级到 say ────────────────────────────────
  没有装 GPT-SoVITS（或模型没配好）时，整条链路仍然要能跑通，
  否则界面在"等面试官说话"和"永远不说话"之间只能选死等。
  降级到 macOS say 后：协议、IPC、播放、抢话全部照常工作，
  只是音色不是胡桃。等模型就位后 engine=auto 自动切回 sovits。
"""

import base64
import json
import os
import re
import subprocess
import sys
import tempfile
import threading
import wave

_HERE = os.path.dirname(os.path.abspath(__file__))
_PROJECT = os.path.abspath(os.path.join(_HERE, "..", ".."))

_lock = threading.Lock()
_cancel_seq = -1          # 当前允许合成的 seq；-1 表示全部作废
_current_seq = None
_synth_lock = threading.Lock()   # 合成串行化：pipeline 不是线程安全的
_engine = None            # "sovits" | "say"
_sr = 32000
_cfg = {}

# 合成任务队列（FIFO 单工位）。
# 为什么不是每次请求起一个线程：LLM 流式出题会把一句话拆成多次
# synthesize/append 投递，多线程抢 _synth_lock 的顺序不保证 → 句子会乱序。
# 单一 worker 顺序消费，队列里同时充当"还有几段没合成"的计数器。
_jobs = None
_worker = None
seq_bytes = {}            # seq -> 已产出字节数（供 done 里报总量）


# -- 协议通道与库输出隔离 ------------------------------
# GPT-SoVITS 内部大量 print()（"semantic_tokens shape:..." 等）写 fd 1，
# 与 JSON 行共用 stdout，多线程交错会把 audio 行切碎 → Node 解析失败
# → 音频块被丢 → 现象是"合成在跑但听不到声音"。
# 把 fd 1 复制一份专供协议，再把 fd 1 指向 stderr，库 print 全进 stderr。
_proto_out = os.fdopen(os.dup(1), "w", encoding="utf-8", buffering=1)
os.dup2(2, 1)
sys.stdout = sys.stderr


def emit(obj):
    """所有输出都走这里，保证一行一个 JSON。"""
    with _lock:
        _proto_out.write(json.dumps(obj, ensure_ascii=False) + "\n")
        _proto_out.flush()


# tqdm 进度条：GPT-SoVITS 的 AR 生成按 1500 步打进度条，
# 每次都刷一行到 stderr，Electron 侧会变成几百行 [tts] 日志。
# 直接改类默认值 disable=True（TTS.py 的 from tqdm import tqdm 拿的是同一个类对象）。
_tqdm_disable_patch = True
try:
    import tqdm as _tqdm_mod

    _tqdm_orig_init = _tqdm_mod.tqdm.__init__

    def _tqdm_init(self, *args, **kwargs):
        kwargs.setdefault("disable", True)
        _tqdm_orig_init(self, *args, **kwargs)

    _tqdm_mod.tqdm.__init__ = _tqdm_init
except Exception:  # noqa: BLE001
    pass


def log(msg):
    # stderr 会被 Node 侧折叠成 [tts] 前缀的 console.warn
    sys.stderr.write(str(msg) + "\n")
    sys.stderr.flush()


# ─────────────────────────── 配置 ───────────────────────────


def load_voice(name):
    """voices/<name>.json，缺失时返回空 dict 由调用方决定降级。

    环境变量覆盖（换音色/换参考不用改文件、不用重启改配置）：
      MIRRORA_TTS_REF     参考音频绝对路径
      MIRRORA_TTS_PROMPT  参考音频对应的文本（必须逐字一致，否则音色跑偏）
      MIRRORA_TTS_GPT     GPT 权重（微调后的 s1 ckpt）
      MIRRORA_TTS_SOVITS  SoVITS 权重（微调后的 s2 ckpt）
    """
    path = os.path.join(_HERE, "voices", name + ".json")
    if not os.path.exists(path):
        cfg = {}
    else:
        with open(path, "r", encoding="utf-8") as f:
            cfg = json.load(f)
    for env_key, cfg_key in (
        ("MIRRORA_TTS_REF", "ref_audio"),
        ("MIRRORA_TTS_PROMPT", "prompt_text"),
        ("MIRRORA_TTS_GPT", "gpt_model"),
        ("MIRRORA_TTS_SOVITS", "sovits_model"),
    ):
        val = os.environ.get(env_key)
        if val:
            cfg[cfg_key] = os.path.expanduser(val)
    return cfg


def cosyvoice_home():
    """CosyVoice 仓库位置（含 cosyvoice/ 包与 third_party/Matcha-TTS）。"""
    env = os.environ.get("MIRRORA_COSYVOICE_HOME")
    if env:
        return os.path.expanduser(env)
    if _cfg.get("cosyvoice_home"):
        return os.path.expanduser(_cfg["cosyvoice_home"])
    # 本机实际布局（clone 到 open-source 下），省得每次都写环境变量
    # resources/tts-local/main.py → 上 4 层才是 workspace 根
    local = os.path.abspath(
        os.path.join(os.path.dirname(__file__), "..", "..", "..", "..", "open-source", "CosyVoice2")
    )
    for cand in (os.path.expanduser("~/CosyVoice2"), local):
        if os.path.isdir(cand):
            return cand
    return os.path.expanduser("~/CosyVoice2")


def cosyvoice_model_dir():
    """CosyVoice2-0.5B 权重目录（llm.pt / flow.pt / hift.pt / *.onnx）。"""
    env = os.environ.get("MIRRORA_COSYVOICE_MODEL")
    if env:
        return os.path.expanduser(env)
    if _cfg.get("cosyvoice_model"):
        return os.path.expanduser(_cfg["cosyvoice_model"])
    for cand in (
        os.path.join(cosyvoice_home(), "pretrained_models", "CosyVoice2-0.5B"),
        os.path.abspath(
            os.path.join(
                os.path.dirname(__file__), "..", "..", "..", "..",
                "open-source", "CosyVoice2-pretrained", "CosyVoice2-0.5B",
            )
        ),
    ):
        if os.path.isdir(cand):
            return cand
    return os.path.join(cosyvoice_home(), "pretrained_models", "CosyVoice2-0.5B")


def sovits_home():
    """GPT-SoVITS 仓库位置。优先级：env > voices/*.json 的 home > ~/GPT-SoVITS。"""
    env = os.environ.get("MIRRORA_SOVITS_HOME")
    if env:
        return os.path.expanduser(env)
    if _cfg.get("home"):
        return os.path.expanduser(_cfg["home"])
    return os.path.expanduser("~/GPT-SoVITS")


# ─────────────────────────── 引擎：GPT-SoVITS ───────────────────────────


class SovitsEngine:
    """
    GPT-SoVITS 推理封装。

    ── 为什么要写两套调用路径 ──────────────────────────────
      GPT-SoVITS 的公开入口在不同版本里变过：
        · 新版（TTS_infer_pack）：TTS_Config(configs_dict) + TTS(configs)，
          权重在构造时按 configs 的 t2s/vits/bert/cnhuhbert 路径加载，
          run(inputs: dict) 用关键字入参，无 change_*_weights 方法。
        · 老版（inference_webui）：change_gpt_weights + change_sovits_weights
          + get_tts_wav(...) 函数式。
      本机装哪版无法预知，先试新版 TTS_Config 类，失败再试函数式，
      两条都失败就把错误原样抛出去，走 say 降级。
    """

    # 新版 TTS_Config 传 dict 时，只有 custom 键会进入生效配置
    # （self.configs = configs_.get("custom", configs_["v2"])），
    # 所以覆盖 v2 默认必须包在 custom 段里。
    def _v2_configs(self, home):
        pre = os.path.join(home, "GPT_SoVITS", "pretrained_models")
        gsv = os.path.join(pre, "gsv-v2final-pretrained")
        return {
            "custom": {
                # M1 Pro 纯 CPU 跑 AR 生成要 ~18s 首包；MPS 能显著加速。
                # env 覆盖：MIRRORA_TTS_DEVICE=mps / cpu（默认 cpu 保守）。
                "device": os.environ.get("MIRRORA_TTS_DEVICE", "cpu"),
                "is_half": False,
                "version": "v2",
                "t2s_weights_path": self.gpt_model
                or os.path.join(gsv, "s1bert25hz-5kh-longer-epoch=12-step=369668.ckpt"),
                "vits_weights_path": self.sovits_model
                or os.path.join(gsv, "s2G2333k.pth"),
                "bert_base_path": cfg_get(self.cfg, "bert_base_path")
                or os.path.join(pre, "chinese-roberta-wwm-ext-large"),
                "cnhuhbert_base_path": cfg_get(self.cfg, "cnhuhbert_base_path")
                or os.path.join(pre, "chinese-hubert-base"),
            }
        }

    def __init__(self, cfg):
        self.cfg = cfg
        home = sovits_home()
        # g2pw（中文多音字）按相对路径 GPT_SoVITS/text/G2PWModel 解析，
        # download_and_decompress 用 os.path.exists 判断后再去 modelscope 下载。
        # cwd 必须是仓库根（容器 WORKDIR 如此），本地跑必须显式 chdir。
        os.chdir(home)
        if not os.path.isdir(home):
            raise RuntimeError("找不到 GPT-SoVITS 仓库：%s（设 MIRRORA_SOVITS_HOME）" % home)
        # eres2net 目录要显式加入 sys.path：sv.py 用 os.getcwd() 拼路径，
        # 容器里 WORKDIR 是仓库根所以路径对；本地 cwd 是 mirrora 根，
        # ERes2NetV2 / kaldi 在 eres2net/ 下，必须显式加，否则 TTS.py
        # 顶层 import sv 直接 ModuleNotFoundError。
        for p in (
            home,
            os.path.join(home, "GPT_SoVITS"),
            os.path.join(home, "GPT_SoVITS", "eres2net"),
        ):
            if p not in sys.path:
                sys.path.insert(0, p)

        pre = os.path.join(home, "GPT_SoVITS", "pretrained_models")
        gsv = os.path.join(pre, "gsv-v2final-pretrained")
        # gpt/sovits 权重不强制必填：不填就用 v2 预训练默认
        self.gpt_model = cfg.get("gpt_model") or os.path.join(
            gsv, "s1bert25hz-5kh-longer-epoch=12-step=369668.ckpt"
        )
        self.sovits_model = cfg.get("sovits_model") or os.path.join(gsv, "s2G2333k.pth")
        self.ref_audio = _req(cfg, "ref_audio")
        self.prompt_text = cfg.get("prompt_text", "")
        self.prompt_lang = cfg.get("prompt_lang", "zh")
        self.text_lang = cfg.get("text_lang", "zh")
        self.speed = float(cfg.get("speed", 1.0))

        self.tts = None
        self._mode = None
        try:
            # 新版入口：GPT_SoVITS/TTS_infer_pack/TTS.py
            from GPT_SoVITS.TTS_infer_pack.TTS import TTS  # noqa: F401

            self.tts = TTS(self._v2_configs(home))
            self._mode = "class"
        except Exception as e:  # noqa: BLE001
            log("[sovits] 新版 TTS 类不可用（%s），尝试老版函数式入口" % e)
            try:
                from GPT_SoVITS.inference_webui import (  # noqa: F401
                    change_gpt_weights,
                    change_sovits_weights,
                    get_tts_wav,
                )

                change_gpt_weights(self.gpt_model)
                change_sovits_weights(self.sovits_model)
                self._get_tts_wav = get_tts_wav
                self._mode = "func"
            except Exception as e2:  # noqa: BLE001
                raise RuntimeError("sovits 新旧入口均不可用：%s / %s" % (e, e2))

    def stream(self, text, seq, head=True):
        """yield (sample_rate, int16 bytes)。首段短切后逐段合成。

        ── 为什么首句要单独切出来 ────────────────────────────────
          引擎在本机 RTF≈1.6–2.2（gtx 无 GPU），一句话越长首包越晚：
          60 字要 5–9s 才出第一个音。把开头 ≤12 字先合成，首包降到
          ~1.5s，用户"听到声音"的等待感知几乎消失；后面整段照旧流式。
          切点优先落在标点，避免句子被硬拆出奇怪停顿。
        """
        # head=False：调用方已经把"开头一小段"单独送过来了，这里不再切。
        # 每一刀都是一次完整的推理调用（参考音频/参考文本特征都要重算），
        # 切得越碎总耗时越长 —— 只在需要压低首包时才切。
        if head:
            h, rest = _split_head(text, int(self.cfg.get("head_max_len", 12)))
            pieces = [p for p in (h, rest) if p]
        else:
            pieces = [text] if (text or "").strip() else []
        for piece in pieces:
            if _cancelled(seq):
                return
            for item in self._stream_one(piece, seq):
                yield item

    def _stream_one(self, text, seq):
        """合成一段文本，流式产出 (sr, int16 bytes)。"""
        if self._mode == "class":
            inputs = {
                "text": text,
                "text_lang": self.text_lang,
                "ref_audio_path": self.ref_audio,
                "prompt_text": self.prompt_text,
                "prompt_lang": self.prompt_lang,
                "top_k": int(self.cfg.get("top_k", 20)),
                "top_p": float(self.cfg.get("top_p", 0.6)),
                "temperature": float(self.cfg.get("temperature", 0.6)),
                "text_split_method": self.cfg.get("text_split_method", "cut5"),
                "batch_size": 1,
                "speed_factor": self.speed,
                "sample_steps": int(self.cfg.get("sample_steps", 32)),
                "streaming_mode": True,
            }
            gen = self.tts.run(inputs)
        else:
            gen = self._get_tts_wav(
                ref_wav_path=self.ref_audio,
                prompt_text=self.prompt_text,
                prompt_language=self.prompt_lang,
                text=text,
                text_language=self.text_lang,
                top_k=int(self.cfg.get("top_k", 20)),
                top_p=float(self.cfg.get("top_p", 0.6)),
                temperature=float(self.cfg.get("temperature", 0.6)),
                speed=self.speed,
                ref_free=not self.prompt_text,
                if_freeze=False,
                inp_refs=None,
                sample_steps=int(self.cfg.get("sample_steps", 32)),
                if_sr=False,
            )

        for item in gen:
            if _cancelled(seq):
                return
            if isinstance(item, tuple) and len(item) == 2:
                sr, audio = item
            else:
                sr, audio = 32000, item
            yield int(sr), to_int16(audio)


_HEAD_BREAK = "，。！？；：、,.!?;:—…"


def _split_head(text, max_len=12):
    """把文本切成 (首段, 剩余)，首段尽量以标点收尾且不超过 max_len 字。

    首段太短（<4 字）时优先往后找标点，找不到就按 max_len 硬切；
    剩余不足 2 字则整句都进首段，避免出现单字尾段。
    """
    s = (text or "").strip()
    if not s:
        return "", ""
    if len(s) <= max_len:
        return s, ""
    cut = -1
    lo = 4
    for i in range(lo - 1, min(len(s), max_len)):
        if s[i] in _HEAD_BREAK:
            cut = i + 1
            break
    if cut <= 0:
        cut = max_len
    head, rest = s[:cut].strip(), s[cut:].strip()
    if len(rest) < 2 or not head:
        return s, ""
    return head, rest


def to_int16(audio):
    """numpy 数组 / bytes → int16 LE bytes。"""
    try:
        import numpy as np
    except Exception:  # noqa: BLE001
        return audio if isinstance(audio, (bytes, bytearray)) else b""
    arr = np.asarray(audio)
    if arr.dtype == np.int16:
        return arr.tobytes()
    if arr.dtype.kind == "f":  # float32/float64，范围 [-1,1]
        arr = np.clip(arr, -1.0, 1.0)
        return (arr * 32767.0).astype(np.int16).tobytes()
    return arr.astype(np.int16).tobytes()


# ─────────────────────────── 引擎：CosyVoice2 ───────────────────────────


class CosyvoiceEngine:
    """
    CosyVoice2-0.5B 零样本克隆。

    ── 为什么换掉 GPT-SoVITS ────────────────────────────────
      GPT-SoVITS 在 M1 Pro 纯 CPU 上 RTF≈1.0~1.5（实测），稳态首包 2.4s、
      块间隔 2~3s，声音出来是一句一句蹦的。CosyVoice2 是 LLM+flow-matching
      的流式架构，官方给的 CPU RTF≈0.2~0.3，首包 200~400ms —— 播放队列
      永远填得上，听感才是连续的。

    ── 为什么协议层完全不用改 ───────────────────────────────
      依然是 stream(text, seq, head) 产出 (sampleRate, int16 bytes)，
      上层 worker / done / interrupt 全部复用。唯一变化是采样率从
      32000 变成 24000，audio 消息里自带 sampleRate，渲染层按块取。

    ── head 参数为什么直接忽略 ──────────────────────────────
      首句短切是为了压首包。CosyVoice2 首包本来就 200~400ms，
      再切一次只是多花一次前端特征计算的固定开销，纯亏。
    """

    def __init__(self, cfg):
        self.cfg = cfg
        home = cosyvoice_home()
        model_dir = cosyvoice_model_dir()
        if not os.path.isdir(home):
            raise RuntimeError("找不到 CosyVoice 仓库：%s（设 MIRRORA_COSYVOICE_HOME）" % home)
        if not os.path.isdir(model_dir):
            raise RuntimeError(
                "找不到 CosyVoice2 权重：%s（设 MIRRORA_COSYVOICE_MODEL）" % model_dir
            )
        # cosyvoice/ 从仓库根 import；third_party/Matcha-TTS 是 flow 的依赖
        for path in (home, os.path.join(home, "third_party", "Matcha-TTS")):
            if path not in sys.path:
                sys.path.insert(0, path)

        # ── 关掉 wetext 文本前端 ────────────────────────────────
        # wetext 的 Normalizer 在 __init__ 里会去 modelscope 拉语言模型，
        # 没有 token 就是 403 + 每语言 8 秒重试，启动白等 1 分钟以上
        # （日志：Authentication token does not exist / no frontend is avaliable）。
        # 我们送进去的都是已经分好句的中文文本，数字归一化自己处理就够了。
        # 需要时用 MIRRORA_COSYVOICE_TN=1 打开。
        if os.environ.get("MIRRORA_COSYVOICE_TN", "0") != "1":
            sys.modules["wetext"] = None  # from wetext import X → ImportError → 前端置空

        import torch  # noqa: F401  先 import，失败信息更直观

        from cosyvoice.cli.cosyvoice import CosyVoice2

        # load_jit/load_trt/load_vllm 全部关掉：本机无 CUDA，装上只会白等
        self.model = CosyVoice2(model_dir, load_jit=False, load_trt=False, load_vllm=False, fp16=False)
        self.sr = int(self.model.sample_rate)
        self.ref_audio = _req(cfg, "ref_audio")
        self.prompt_text = cfg.get("prompt_text", "")
        self.speed = float(cfg.get("speed", 1.0))
        self.seed = int(cfg.get("seed", 20240101))
        if not os.path.isfile(self.ref_audio):
            raise RuntimeError("找不到参考音频：%s" % self.ref_audio)

        # ── 参考音频特征只算一次 ────────────────────────────────
        # add_zero_shot_spk 会把 prompt 的 speech_token / speech_feat /
        # speaker embedding 全部算好缓存进 frontend.spk2info。之后每句
        # 只走 frontend_zero_shot(..., zero_shot_spk_id=...) 的空分支，
        # 不再重算 —— 这是每段几百毫秒的固定开销，流式下每段都付会显著变慢
        # （GPT-SoVITS 那边每段重算参考特征要 1.1~3.4s，就是同一个坑）。
        self.spk_id = "mirrora_" + str(cfg.get("voice", "hutao"))
        self.model.add_zero_shot_spk(self.prompt_text, self.ref_audio, self.spk_id)
        log("[cosy2] 就绪 sr=%d ref=%s spk=%s" % (self.sr, self.ref_audio, self.spk_id))

    def stream(self, text, seq, head=True):
        """yield (sampleRate, int16 bytes)。head 参数忽略（见类注释）。"""
        try:
            import torch
        except Exception:  # noqa: BLE001
            return
        if not (text or "").strip():
            return
        torch.manual_seed(self.seed)
        # 复用缓存的音色特征：frontend_zero_shot 走 spk2info 分支，
        # 不再重算 prompt 的 token/feat/embedding。
        # 也不走 inference_zero_shot —— 它内部会再按标点 split 一次
        # 并调 text_normalize（本机 wetext 拉不到，前端本来就是关的）。
        model_input = self.model.frontend.frontend_zero_shot(
            text, "", None, self.sr, self.spk_id
        )
        # stream=True 时引擎按 ~15 个 token（约 0.6s 音频）一块吐，
        # 块与块之间没有等待，播放端队列持续有货。
        for out in self.model.model.tts(**model_input, stream=True, speed=self.speed):
            if _cancelled(seq):
                return
            speech = out.get("tts_speech")
            if speech is None or speech.numel() == 0:
                continue
            yield self.sr, to_int16(speech.squeeze(0).detach().cpu().numpy())


# ─────────────────────────── 引擎：say 降级 ───────────────────────────


class SayEngine:
    """
    macOS say 降级引擎。

    ── 为什么用 say -o 再读文件，而不是边播边合成 ──────────────
      say 支持 --data-format 直接输出 WAV，一次拿全量最简单可靠；
      本机合成一句话 < 200ms，一次性取回比边播边拼更稳。
      为了不破坏"流式"语义，读出来后按 0.4 秒切块发，
      渲染层的播放队列逻辑对两种引擎完全一致。
    """

    def __init__(self, cfg):
        self.voice = cfg.get("say_voice", "Ting-Ting")  # 普通话
        self.sr = int(cfg.get("say_sample_rate", 22050))
        self.rate = int(cfg.get("say_rate", 190))

    def stream(self, text, seq, head=True):
        fd, path = tempfile.mkstemp(suffix=".wav")
        os.close(fd)
        try:
            cmd = [
                "say",
                "-v",
                self.voice,
                "-r",
                str(self.rate),
                "-o",
                path,
                "--data-format=LEI16@%d" % self.sr,
                "--file-format=WAVE",
                text,
            ]
            subprocess.run(cmd, check=True, timeout=30)
            if _cancelled(seq):
                return
            with wave.open(path, "rb") as w:
                sr = w.getframerate()
                frames = w.readframes(w.getnframes())
            step = int(sr * 0.4) * 2  # 0.4 秒，16bit
            for i in range(0, len(frames), step):
                if _cancelled(seq):
                    return
                yield sr, frames[i : i + step]
        finally:
            try:
                os.unlink(path)
            except OSError:
                pass


# ─────────────────────────── 合成线程 ───────────────────────────


_cancel_tasks: set = set()


def _cancelled(seq):
    return _cancel_seq != seq


def _task_cancelled(task_id):
    return bool(task_id) and task_id in _cancel_tasks


def start_worker():
    """启动唯一的合成 worker（首次 boot 后调用）。

    队列元素：(kind, seq, text, head)，kind 取 "text"（合成一段）或 "end"（收尾）。
    head=False 表示这一段不需要再切首句（首句已经单独送过了）。
    end 只负责把 done 发出去 —— 它排在所有 text 之后，天然保证
    "全部音频都发完才 done"，这是流式追加能正确收尾的关键。
    """
    global _jobs, _worker
    if _worker is not None:
        return
    import queue as _queue

    _jobs = _queue.Queue()

    def loop():
        while True:
            job = _jobs.get()
            if job is None:
                return
            kind, seq, text, head, task_id, generation = job
            if _cancelled(seq) or _task_cancelled(task_id):
                continue
            if kind == "end":
                emit(
                    {
                        "type": "done",
                        "seq": seq,
                        "bytes": seq_bytes.pop(seq, 0),
                        "taskId": task_id,
                        "generation": generation,
                    }
                )
                continue
            # 等锁期间持续检查作废：抢话后不该再排 20 秒的队
            while not _synth_lock.acquire(timeout=0.2):
                if _cancelled(seq):
                    break
            else:
                try:
                    got = _synthesize_locked(seq, text, head, task_id, generation)
                    seq_bytes[seq] = seq_bytes.get(seq, 0) + got
                finally:
                    _synth_lock.release()
                continue
            # 作废：跳出等锁，什么都不做

    _worker = threading.Thread(target=loop, daemon=True)
    _worker.start()


def _synthesize_locked(seq, text, head=True, task_id=None, generation=None):
    """合成一段文本并逐块 emit audio，返回本段字节数。

    done 不在这里发 —— 流式追加时一段结束不代表整句结束，
    由 worker 处理队列里的 "end" 任务时才收尾。
    """
    text = clean(text)
    if not text:
        return 0

    engine = _engine
    if engine is None:
        emit({"type": "error", "seq": seq, "message": "引擎未初始化"})
        return 0

    try:
        total = 0
        for sr, pcm in engine.stream(text, seq, head):
            if _cancelled(seq) or _task_cancelled(task_id):
                emit({"type": "interrupted", "seq": seq})
                return total
            total += len(pcm)
            emit(
                {
                    "type": "audio",
                    "seq": seq,
                    "pcm": base64.b64encode(pcm).decode("ascii"),
                    "sampleRate": sr,
                }
            )
        if _cancelled(seq):
            emit({"type": "interrupted", "seq": seq})
        return total
    except Exception as e:  # noqa: BLE001
        log("[tts] 合成失败: %r" % e)
        emit({"type": "error", "seq": seq, "message": "合成失败：%s" % e})
        return 0


_FILLERS = re.compile(r"[*#~\x00-\x08\x0b-\x1f]")


def clean(text):
    """合成前清洗：去掉 markdown 记号和控制字符，避免念出"星号井号"。"""
    t = _FILLERS.sub(" ", str(text))
    t = re.sub(r"\s+", " ", t).strip()
    return t


def _req(cfg, key):
    v = cfg.get(key)
    if not v:
        raise RuntimeError("voices/*.json 缺少字段 %s" % key)
    return os.path.expanduser(v)


def cfg_get(cfg, key):
    """可选配置项：未填返回 None（调用方走默认），不抛错。"""
    v = cfg.get(key)
    return os.path.expanduser(v) if v else None


# ─────────────────────────── 主循环 ───────────────────────────


def _norm_engine(name):
    """引擎别名归一。cosyvoice / cosy2 / cosyvoice2 都指向同一个实现。"""
    n = (name or "").strip().lower()
    if n in ("cosyvoice", "cosyvoice2", "cosy2", "cosy"):
        return "cosyvoice2"
    return n


def boot(msg):
    global _engine, _sr, _cfg
    voice = msg.get("voice") or "hutao"
    # 引擎选择优先级：env > init 消息 > auto
    # env 覆盖是为了"改一行环境变量就能退回 GPT-SoVITS"，不用改代码。
    want = _norm_engine(os.environ.get("MIRRORA_TTS_ENGINE") or msg.get("engine") or "auto")
    _cfg = load_voice(voice)
    _cfg.setdefault("say_voice", "Ting-Ting")

    emit({"type": "status", "phase": "loading", "message": "加载语音引擎"})

    # auto 的尝试顺序：GPT-SoVITS → CosyVoice2 → say。
    # 前两个都可能因为权重缺失失败，say 保证界面永远有声音。
    #
    # ── 为什么 auto 把 sovits 放前面（实测结论，别再改回去）────────
    # 本机 M1 Pro 纯 CPU 实测（同一句 23 字）:
    #   GPT-SoVITS   RTF 1.0~1.5   首包 2.4s    (torch 2.6)
    #   CosyVoice2   RTF 4.6~5.0   首包 12~15s  (torch 2.3/2.6 都一样)
    # 瓶颈在 CosyVoice2 的 0.5B 自回归 LLM：实测只有 12.7 tok/s（MPS 6.8、
    # int8 动态量化在 macOS 无引擎），而中文语音要 25 tok/s 才堪堪 1.0 RTF。
    # 也就是说 CosyVoice2 的 0.2 RTF 是 GPU 数字，本机 CPU 上比 GPT-SoVITS
    # 还慢 4 倍。要用它必须显式 MIRRORA_TTS_ENGINE=cosyvoice2。
    order = ["sovits", "cosyvoice2", "say"] if want == "auto" else [want]
    errors = []
    for name in order:
        try:
            if name == "cosyvoice2":
                _engine = CosyvoiceEngine(_cfg)
                _sr = _engine.sr
            elif name == "sovits":
                _engine = SovitsEngine(_cfg)
                _sr = 32000
            elif name == "say":
                _engine = SayEngine(_cfg)
                _sr = 32000  # 实际以 audio 消息里的 sampleRate 为准
            else:
                raise RuntimeError("未知引擎 %s" % name)
            start_worker()
            emit(
                {
                    "type": "ready",
                    "engine": name,
                    "sampleRate": _sr,
                    "voice": voice,
                    "degraded": name != want and want != "auto",
                }
            )
            return
        except Exception as e:  # noqa: BLE001
            errors.append("%s: %s" % (name, e))
            log("[tts] 引擎 %s 不可用：%s" % (name, e))

    emit({"type": "error", "message": "；".join(errors) or "没有可用引擎", "fatal": True})


def main():
    global _cancel_seq, _current_seq
    for raw in sys.stdin:
        line = raw.strip()
        if not line:
            continue
        try:
            msg = json.loads(line)
        except json.JSONDecodeError:
            log("[tts] 非 JSON 输入: %s" % line[:120])
            continue

        t = msg.get("type")
        if t == "init":
            boot(msg)
        elif t == "synthesize":
            seq = int(msg.get("seq") or 0)
            _cancel_seq = seq
            _current_seq = seq
            task_id = msg.get("taskId")
            generation = msg.get("generation")
            _jobs.put(
                (
                    "text",
                    seq,
                    msg.get("text") or "",
                    bool(msg.get("head", True)),
                    task_id,
                    generation,
                )
            )
            # final 默认 True：老客户端（一次性整句）行为不变
            if msg.get("final", True):
                _jobs.put(("end", seq, "", False, task_id, generation))
        elif t == "synth_end":
            # 流式追加收尾：此时该 seq 的所有 text 都已排在前面
            seq = int(msg.get("seq") or 0)
            _jobs.put(
                ("end", seq, "", False, msg.get("taskId"), msg.get("generation"))
            )
        elif t == "cancel":
            task_id = msg.get("taskId")
            if task_id:
                _cancel_tasks.add(task_id)
            emit({"type": "cancelled", "taskId": task_id, "generation": msg.get("generation")})
        elif t == "interrupt":
            _cancel_tasks.clear()
            _cancel_seq = -1
            emit({"type": "interrupted", "seq": _current_seq})
        elif t == "stop":
            _cancel_seq = -1
            emit({"type": "stopped"})
            return
        else:
            log("[tts] 未知消息类型 %r" % t)


if __name__ == "__main__":
    main()
