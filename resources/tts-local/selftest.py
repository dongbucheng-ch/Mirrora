#!/usr/bin/env python3
"""tts-local 协议自测 —— 不依赖 GPT-SoVITS，用 say 降级引擎跑通全链路。

覆盖：
  1. init → ready（引擎名、采样率）
  2. synthesize → 多块 audio → done（字节数 > 0，流式语义）
  3. 合成途中 interrupt → interrupted（抢话核心路径）
  4. 被打断之后新 seq 照常合成完成
  5. stop → stopped，进程正常退出

跑法：python3 resources/tts-local/selftest.py
退出码 0 = 全部通过。
"""
import json
import os
import select
import subprocess
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
MAIN = os.path.join(HERE, "main.py")

passed = []
failed = []


def check(name, cond, detail=""):
    (passed if cond else failed).append(name)
    print(("PASS " if cond else "FAIL ") + name + (("  " + detail) if detail else ""))


class LineReader:
    """按行读子进程 stdout，带超时（select 在 fd 层做，不用额外依赖）。"""

    def __init__(self, proc):
        self.proc = proc
        self.buf = ""

    def next(self, timeout=15):
        fd = self.proc.stdout.fileno()
        deadline = time.time() + timeout
        while True:
            if "\n" in self.buf:
                line, self.buf = self.buf.split("\n", 1)
                line = line.strip()
                if line:
                    return json.loads(line)
            remaining = deadline - time.time()
            if remaining <= 0:
                return None
            r, _, _ = select.select([fd], [], [], remaining)
            if not r:
                return None
            data = os.read(fd, 65536).decode("utf-8", "replace")
            if not data:
                return None
            self.buf += data

    def wait_for(self, pred, timeout=15):
        while True:
            msg = self.next(timeout)
            if msg is None:
                return None
            if pred(msg):
                return msg


def main():
    proc = subprocess.Popen(
        [sys.executable, MAIN],
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
    )
    reader = LineReader(proc)

    def send(obj):
        proc.stdin.write(json.dumps(obj) + "\n")
        proc.stdin.flush()

    try:
        # 1. init → ready
        send({"type": "init", "engine": "say", "voice": "hutao"})
        ready = reader.wait_for(lambda m: m.get("type") == "ready", timeout=20)
        check("init → ready", ready is not None, "engine=%s" % (ready or {}).get("engine"))
        check("ready 引擎是 say", (ready or {}).get("engine") == "say")

        # 2. synthesize → 多块 audio → done
        long_text = "首先，请做一个简短的自我介绍，包括你的教育背景和最近一段项目经历。"
        send({"type": "synthesize", "seq": 1, "text": long_text})
        audio = []
        t0 = time.time()
        while len(audio) < 3 and time.time() - t0 < 10:
            msg = reader.next(timeout=5)
            if msg is None:
                break
            if msg.get("type") == "audio" and msg.get("seq") == 1:
                audio.append(msg)
        check("synthesize → 至少 3 块 audio", len(audio) >= 3, "收到 %d 块" % len(audio))
        check(
            "audio 块带采样率与非空 pcm",
            all(a.get("sampleRate") and a.get("pcm") for a in audio),
        )

        # 3. 合成途中 interrupt → interrupted（抢话）
        send({"type": "interrupt"})
        inter = reader.wait_for(lambda m: m.get("type") == "interrupted", timeout=10)
        check("interrupt → interrupted", inter is not None, "seq=%s" % (inter or {}).get("seq"))

        # 4. 打断后新 seq 照常完成
        send({"type": "synthesize", "seq": 2, "text": "接下来请介绍你最得意的一个项目。"})
        done = reader.wait_for(
            lambda m: m.get("type") == "done" and m.get("seq") == 2, timeout=30
        )
        check("打断后新 seq → done", done is not None, "bytes=%s" % (done or {}).get("bytes"))
        check("done 字节数 > 0", bool((done or {}).get("bytes", 0) > 0))

        # 5. stop → stopped + 干净退出
        send({"type": "stop"})
        stopped = reader.wait_for(lambda m: m.get("type") == "stopped", timeout=10)
        check("stop → stopped", stopped is not None)
        try:
            code = proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            code = None
        check("进程正常退出", code == 0, "returncode=%s" % code)
    finally:
        if proc.poll() is None:
            proc.kill()
        try:
            proc.stdin.close()
            proc.stdout.close()
            proc.stderr.close()
        except OSError:
            pass

    print()
    print("通过 %d，失败 %d" % (len(passed), len(failed)))
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
