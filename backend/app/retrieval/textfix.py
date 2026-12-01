from __future__ import annotations

import re
from typing import Iterable

_PURE_FILLERS = re.compile(r"[呃嗯诶唉]")

_CONTEXT_FILLERS = re.compile(r"(^|[，,。！？])\s*[啊哦哎]+\s*(?=[，,。！？]|$)")

_COLLOQUIAL = [
    (re.compile(r"那个(?=我|你|他|就|这|那|方案|问题|事情|项目)"), ""),
    (re.compile(r"就是说(?=[，,])"), "，"),
    (re.compile(r"这样子的?一个"), "一个"),
    (re.compile(r"然后呢(?=[，,])"), "然后"),
]


def clean_fillers(text: str) -> str:
    if not text:
        return ""

    t = text

    t = _PURE_FILLERS.sub("", t)

    t = _CONTEXT_FILLERS.sub(r"\1", t)

    for pattern, repl in _COLLOQUIAL:
        t = pattern.sub(repl, t)

    t = re.sub(r"\s+", " ", t)
    t = re.sub(r"([，,])\s*[，,]+", r"\1", t)
    t = re.sub(r"([。！？])\s*[。！？]+", r"\1", t)
    t = re.sub(r"[，,]\s*([。！？])", r"\1", t)
    t = re.sub(r"([，,。！？])\s+", r"\1", t)
    t = re.sub(r"\s+([，,。！？])", r"\1", t)
    t = re.sub(r"^[，,。、\s]+", "", t)

    for _ in range(3):
        t = re.sub(r"(.{3,8})\1", r"\1", t)

    t = re.sub(r"([\u4e00-\u9fff])\s+([A-Za-z0-9])", r"\1\2", t)
    t = re.sub(r"([A-Za-z0-9])\s+([\u4e00-\u9fff])", r"\1\2", t)

    return t.strip(" ，,。")


_CJK_RUN = re.compile(r"[\u4e00-\u9fff]+")

_BUILTIN_PINYIN_TERMS: tuple[str, ...] = (
    "全栈",
    "前端",
    "后端",
    "微服务",
    "单体",
    "分布式",
    "高并发",
    "高可用",
    "降级",
    "熔断",
    "限流",
    "幂等",
    "重试",
    "超时",
    "雪崩",
    "扩容",
    "压测",
    "灰度",
    "回滚",
    "热更新",
    "双写",
    "分库分表",
    "读写分离",
    "主从",
    "哨兵",
    "集群",
    "分片",
    "负载均衡",
    "服务发现",
    "注册中心",
    "配置中心",
    "网关",
    "缓存",
    "穿透",
    "击穿",
    "预热",
    "淘汰",
    "持久化",
    "事务",
    "回查",
    "索引",
    "慢查询",
    "分页",
    "游标",
    "分治",
    "回溯",
    "贪心",
    "并查集",
    "递归",
    "迭代",
    "哈希",
    "链表",
    "二叉树",
    "红黑树",
    "堆栈",
    "队列",
    "线程",
    "进程",
    "协程",
    "锁",
    "自旋",
    "互斥",
    "死锁",
    "线程池",
    "序列化",
    "反序列化",
    "编解码",
    "协议",
    "心跳",
    "长连接",
    "短连接",
    "拉流",
    "推流",
    "转码",
    "连麦",
    "弹幕",
    "直播间",
    "美颜",
    "滤镜",
    "首屏",
    "秒开",
    "白屏",
    "卡顿",
    "掉帧",
    "包体积",
    "启动器",
    "埋点",
    "上报",
    "漏斗",
    "留存",
    "转化率",
    "点击率",
    "曝光",
    "中台",
    "前台",
    "后台",
    "客户端",
    "服务端",
    "跨端",
    "容器化",
    "声明式",
    "响应式",
    "组件化",
    "插件化",
    "模块化",
    "脚手架",
    "低代码",
    "联调",
    "提测",
    "封板",
    "发版",
    "灰度",
    "复盘",
    "对齐",
    "闭环",
    "面试",
    "简历",
    "笔试",
    "面评",
    "定级",
    "晋升",
    "述职",
    "答辩",
    "需求",
    "排期",
    "评审",
    "迭代",
    "版本",
    "里程碑",
    "优先级",
    "排期表",
    "幂等性",
    "可用性",
    "一致性",
    "可靠性",
    "实时性",
)

_BUILTIN_ALPHA_WHITELIST: frozenset[str] = frozenset(
    w.lower()
    for w in (
        "cm",
        "h5",
        "app",
        "pc",
        "web",
        "ui",
        "ux",
        "sdk",
        "api",
        "ide",
        "qps",
        "tps",
        "rt",
        "uv",
        "pv",
        "dau",
        "mau",
        "gmv",
        "roi",
        "kpi",
        "ios",
        "rn",
        "rn页",
        "cdn",
        "dns",
        "tcp",
        "udp",
        "http",
        "https",
        "websocket",
        "grpc",
        "rpc",
        "mq",
        "sql",
        "nosql",
        "redis",
        "kafka",
        "mysql",
        "es",
        "k8s",
        "gpu",
        "cpu",
        "jwt",
        "oauth",
        "sso",
        "abtest",
        "ai",
        "ar",
        "vr",
        "ocr",
        "asr",
        "tts",
        "nlp",
        "llm",
        "aigc",
        "rtc",
        "oss",
        "aar",
        "apk",
        "ipa",
        "flutter",
        "weex",
        "js",
        "ts",
        "vue",
        "react",
        "node",
        "java",
        "go",
        "rust",
        "python",
        "swift",
        "kotlin",
        "oc",
        "c++",
        "xml",
        "json",
        "yaml",
        "html",
        "css",
    )
)


def is_alpha_whitelisted(word: str) -> bool:
    return word.lower() in _BUILTIN_ALPHA_WHITELIST


_DIGITS = "零一二三四五六七八九"


def _normalize_for_lexicon(text: str) -> str:
    t = re.sub(r"\d", lambda m: _DIGITS[int(m.group())], text)
    t = re.sub(r"\s+", "", t)
    return t


def _fuzzy_syllable(s: str) -> str:
    if s.startswith("zh"):
        s = "z" + s[2:]
    elif s.startswith("ch"):
        s = "c" + s[2:]
    elif s.startswith("sh"):
        s = "s" + s[2:]
    elif s.startswith(("j", "x", "q")):
        s = "J" + s[1:]
    if s.endswith("ing"):
        s = s[:-3] + "in"
    elif s.endswith("eng"):
        s = s[:-3] + "en"
    elif s.endswith("ang"):
        s = s[:-3] + "an"
    return s


class Lexicon:

    __slots__ = ("_exact", "_fuzzy", "_words")

    def __init__(self) -> None:
        self._exact: dict[str, str] = {}
        self._fuzzy: dict[str, str] = {}
        self._words: set[str] = set()

    def __len__(self) -> int:
        return len(self._words)

    @classmethod
    def from_texts(cls, texts: Iterable[str]) -> "Lexicon":
        import jieba
        from pypinyin import lazy_pinyin

        jieba.setLogLevel(60)

        lex = cls()
        for text in texts:
            if not text:
                continue
            for w in jieba.lcut(text):
                w = w.strip()
                if len(w) >= 2 and all("\u4e00" <= ch <= "\u9fff" for ch in w):
                    lex._words.add(w)

        lex._words.update(_BUILTIN_PINYIN_TERMS)

        for w in lex._words:
            syllables = lazy_pinyin(w)
            key = "-".join(syllables)
            fuzzy_key = "-".join(_fuzzy_syllable(s) for s in syllables)
            if key not in lex._exact or len(w) < len(lex._exact[key]):
                lex._exact[key] = w
            if fuzzy_key not in lex._fuzzy or len(w) < len(lex._fuzzy[fuzzy_key]):
                lex._fuzzy[fuzzy_key] = w

        return lex

    def correct(self, text: str) -> tuple[str, list[tuple[str, str]]]:
        if not text:
            return "", []

        import jieba
        from pypinyin import lazy_pinyin

        jieba.setLogLevel(60)

        changes: list[tuple[str, str]] = []
        out: list[str] = []

        for w in jieba.lcut(text):
            if len(w) < 2 or not all("\u4e00" <= ch <= "\u9fff" for ch in w):
                out.append(w)
                continue

            if is_alpha_whitelisted(w):
                out.append(w)
                continue

            if w in self._words:
                out.append(w)
                continue

            syllables = lazy_pinyin(w)
            key = "-".join(syllables)
            fuzzy_key = "-".join(_fuzzy_syllable(s) for s in syllables)

            candidate = self._exact.get(key) or self._fuzzy.get(fuzzy_key)

            if candidate and len(candidate) == len(w):
                out.append(candidate)
                changes.append((w, candidate))
            else:
                out.append(w)

        return "".join(out), changes


def postprocess(
    text: str,
    lexicon: Lexicon | None = None,
) -> dict:
    cleaned = clean_fillers(text)
    corrections: list[tuple[str, str]] = []

    if lexicon is not None:
        cleaned, corrections = lexicon.correct(cleaned)
        cleaned = clean_fillers(cleaned)

    return {
        "text": cleaned,
        "raw": text,
        "corrections": corrections,
    }


def postprocess_text(text: str, lexicon: Lexicon | None = None) -> str:
    return postprocess(text, lexicon)["text"]
