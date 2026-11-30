"""语音文本清洗与纠错 —— 纯函数，不碰数据库。

契约：
    输入 ASR 原始文本（可能带语气词、同音错字）
    输出清洗后的文本

设计原则：
    1. 只做「确定安全」的改动 —— 宁可漏纠，不要错纠
    2. 纠错只替换「语料里真实存在」的词，不凭空造词
    3. 保留原文（调用方用 answerRaw 做证据校验）

为什么放 Python：
    pypinyin 在这里、jieba 在这里，语料也在这里。
    放 Node 侧需要把整个词表传过去，或者再引一个拼音库。
"""

from __future__ import annotations

import re
from typing import Iterable, Mapping

# ============================================================
# 一、语气词清洗
# ============================================================

# 「呃嗯诶唉」在中文里几乎没有实义用法 —— 只作语气词。
# 所以可以无条件全局删，不需要看上下文。
_PURE_FILLERS = re.compile(r"[呃嗯诶唉]")

# 「啊哦哎」有实义（好啊、哦对了、哎我想到一个）。
# 只在「句首 / 标点后」且「后面紧跟标点或空白」时删。
_CONTEXT_FILLERS = re.compile(r"(^|[，,。！？])\s*[啊哦哎]+\s*(?=[，,。！？]|$)")

# 口语赘词。只删明确无意义的位置：
#   "那个我" "那个方案" → 删「那个」
#   "那个" 单独成句（指代）→ 保留
_COLLOQUIAL = [
    (re.compile(r"那个(?=我|你|他|就|这|那|方案|问题|事情|项目)"), ""),
    (re.compile(r"就是说(?=[，,])"), "，"),
    (re.compile(r"这样子的?一个"), "一个"),
    (re.compile(r"然后呢(?=[，,])"), "然后"),
]


def clean_fillers(text: str) -> str:
    """去掉语气词与口语赘词，并整理标点空白。

    处理顺序不能变：先删字，再整理标点 —— 否则会留下「，，」这种空壳。

    Examples:
        >>> clean_fillers("嗯，面试官你好，我叫马志东")
        '面试官你好，我叫马志东'
        >>> clean_fillers("根据实际呃就是在一")
        '根据实际就是在一'
    """
    if not text:
        return ""

    t = text

    # ① 纯语气字：无条件删
    t = _PURE_FILLERS.sub("", t)

    # ② 上下文语气词：只在独立出现时删
    t = _CONTEXT_FILLERS.sub(r"\1", t)

    # ③ 口语赘词
    for pattern, repl in _COLLOQUIAL:
        t = pattern.sub(repl, t)

    # ④ 标点与空白整理
    t = re.sub(r"\s+", " ", t)
    t = re.sub(r"([，,])\s*[，,]+", r"\1", t)
    t = re.sub(r"([。！？])\s*[。！？]+", r"\1", t)
    t = re.sub(r"[，,]\s*([。！？])", r"\1", t)
    t = re.sub(r"([，,。！？])\s+", r"\1", t)
    t = re.sub(r"\s+([，,。！？])", r"\1", t)
    t = re.sub(r"^[，,。、\s]+", "", t)

    # ⑤ 紧邻重复词压缩：只压 3 字以上，避免误伤「看看」「试试」
    for _ in range(3):
        t = re.sub(r"(.{3,8})\1", r"\1", t)

    # ⑥ 中英文之间的多余空格（"用 Redis 做" 保留一个，但 "A I 网关" 合并）
    t = re.sub(r"([\u4e00-\u9fff])\s+([A-Za-z0-9])", r"\1\2", t)
    t = re.sub(r"([A-Za-z0-9])\s+([\u4e00-\u9fff])", r"\1\2", t)

    return t.strip(" ，,。")


# ============================================================
# 二、语料锚定纠错
# ============================================================

# 中文连续片段（判断"是否全中文"用）
_CJK_RUN = re.compile(r"[\u4e00-\u9fff]+")

# ── 内置技术词表 ─────────────────────────────────────────────
# 为什么需要：profile 词表只来自简历/JD，候选人嘴里的技术名词
# （全栈/降级/限流/幂等…）很可能不在语料里，ASR 同音错字就永远纠不了。
# 内置表作为「行业通用语料」并入 Lexicon，与 profile 词表同规则处理。
#
# 分组参考 natively-cluely 的 transcriptEntityExtractor：
#   拼音纠错层 —— 纯中文技术词，进 exact/fuzzy 表参与同音纠错
#   白名单层   —— 字母技术词（cm/h5/qps…），correct() 里短路放行，
#                防止被后续规则误改（对应 natively 的 KNOWN_SKILLS 钉死模式）
_BUILTIN_PINYIN_TERMS: tuple[str, ...] = (
    # 开发/架构
    "全栈", "前端", "后端", "微服务", "单体", "分布式", "高并发", "高可用",
    "降级", "熔断", "限流", "幂等", "重试", "超时", "雪崩", "扩容", "压测",
    "灰度", "回滚", "热更新", "双写", "分库分表", "读写分离", "主从", "哨兵",
    "集群", "分片", "负载均衡", "服务发现", "注册中心", "配置中心", "网关",
    "缓存", "穿透", "击穿", "预热", "淘汰", "持久化", "事务", "回查",
    "索引", "慢查询", "分页", "游标", "分治", "回溯", "贪心", "并查集",
    "递归", "迭代", "哈希", "链表", "二叉树", "红黑树", "堆栈", "队列",
    "线程", "进程", "协程", "锁", "自旋", "互斥", "死锁", "线程池",
    "序列化", "反序列化", "编解码", "协议", "心跳", "长连接", "短连接",
    "拉流", "推流", "转码", "连麦", "弹幕", "直播间", "美颜", "滤镜",
    "首屏", "秒开", "白屏", "卡顿", "掉帧", "包体积", "启动器",
    "埋点", "上报", "漏斗", "留存", "转化率", "点击率", "曝光",
    "中台", "前台", "后台", "客户端", "服务端", "跨端", "容器化",
    "声明式", "响应式", "组件化", "插件化", "模块化", "脚手架", "低代码",
    "联调", "提测", "封板", "发版", "灰度", "复盘", "对齐", "闭环",
    "面试", "简历", "笔试", "面评", "定级", "晋升", "述职", "答辩",
    "需求", "排期", "评审", "迭代", "版本", "里程碑", "优先级", "排期表",
    "幂等性", "可用性", "一致性", "可靠性", "实时性",
)

# 字母技术词白名单：correct() 遇到这些词原样保留，不走拼音纠错。
# 小写存储，匹配时忽略大小写（"CM"/"cm"/"Cm" 视为同一词）。
_BUILTIN_ALPHA_WHITELIST: frozenset[str] = frozenset(
    w.lower()
    for w in (
        "cm", "h5", "app", "pc", "web", "ui", "ux", "sdk", "api", "ide",
        "qps", "tps", "rt", "uv", "pv", "dau", "mau", "gmv", "roi", "kpi",
        "ios", "rn", "rn页", "cdn", "dns", "tcp", "udp", "http", "https",
        "websocket", "grpc", "rpc", "mq", "sql", "nosql", "redis", "kafka",
        "mysql", "es", "k8s", "gpu", "cpu", "jwt", "oauth", "sso", "abtest",
        "ai", "ar", "vr", "ocr", "asr", "tts", "nlp", "llm", "aigc",
        "rtc", "oss", "aar", "apk", "ipa", "flutter", "weex",
        "js", "ts", "vue", "react", "node", "java", "go", "rust", "python",
        "swift", "kotlin", "oc", "c++", "xml", "json", "yaml", "html", "css",
    )
)


def is_alpha_whitelisted(word: str) -> bool:
    """字母词是否在内置技术白名单里（大小写不敏感）。"""
    return word.lower() in _BUILTIN_ALPHA_WHITELIST

# 数字 → 中文。
# 为什么必须做：语料写「近 5 年」，ASR 出「五年」，
# 不做归一化就提不出「近五年」这个 n-gram，永远纠不了。
_DIGITS = "零一二三四五六七八九"

# 模糊拼音：把易混的音归并成一类。
# 依据是真实错误样本：
#   xin(新) vs jin(近)  → j/x/q 同属舌面音，归并
#   zhan(战) vs zhan(栈) → 本来就同音，靠精确表
#   shi(试) vs si(四)   → zh/ch/sh 与 z/c/s 归并


def _normalize_for_lexicon(text: str) -> str:
    """把语料归一化后再提 n-gram。

    两件事：数字转中文、去掉所有空白。
    否则「近 5 年」提不出「近五年」。
    """
    t = re.sub(r"\d", lambda m: _DIGITS[int(m.group())], text)
    t = re.sub(r"\s+", "", t)
    return t


def _fuzzy_syllable(s: str) -> str:
    """模糊化单个音节。按「发音部位」而不是「发音方法」归并。

    注意：这里的映射必须互斥（用 elif），否则 "xin" 会先被 n→l 改掉再被 j/x 改掉。
    """
    if s.startswith("zh"):
        s = "z" + s[2:]
    elif s.startswith("ch"):
        s = "c" + s[2:]
    elif s.startswith("sh"):
        s = "s" + s[2:]
    elif s.startswith(("j", "x", "q")):
        # 舌面音归并：新(xin) / 近(jin) / 亲(qin) 视为同一类
        s = "J" + s[1:]
    if s.endswith("ing"):
        s = s[:-3] + "in"
    elif s.endswith("eng"):
        s = s[:-3] + "en"
    elif s.endswith("ang"):
        s = s[:-3] + "an"
    return s


class Lexicon:
    """语料词表 —— 把同音错字纠正成语料里的写法。

    ── 为什么用 jieba 分词而不是 n-gram（踩过的坑）──────────────
        最初用「2-4 字滑窗」提词表，结果灾难性误纠：
            输入「我叫马志东」 → 输出「我叫马至」    ← 把「马志东」切成「我叫马志」
            输入「然后最终结算是」→「然后最终结算时」 ← 把「结算是」当成错字
        原因：n-gram 里的「我叫马志」「结算是」在语料里也能找到同音词，
        而且它们**不在词表里**（因为词表也是 n-gram 建的，两者交叉），
        于是被判为「识别错误」并替换。滑窗越长越糟。

        jieba 分词给出的是**真正的词边界**：「我叫」/「马志东」/「全战」。
        再以「整词不在语料词表里」为判据，就能只改真错的词。
        实测：词表从 27705 个 n-gram 降到 1691 个真词，
        纠错变成 [('马志东','马至东'), ('全战','全栈')] —— 零误伤。

    ── 安全性 ────────────────────────────────────────────────
        ① 只替换语料里真实存在的词，不凭空造词
        ② 要求长度相同（防止「三年」→「三年前」）
        ③ 整词已在语料里 → 认为识别正确，不碰
    """

    __slots__ = ("_exact", "_fuzzy", "_words")

    def __init__(self) -> None:
        self._exact: dict[str, str] = {}
        self._fuzzy: dict[str, str] = {}
        self._words: set[str] = set()

    def __len__(self) -> int:
        return len(self._words)

    @classmethod
    def from_texts(cls, texts: Iterable[str]) -> "Lexicon":
        """从语料构建词表。

        用 jieba 分词，只保留「≥2 字且全中文」的词 ——
        单字和混合词（"800ms"）不参与纠错，它们的同音替换风险大于收益。
        """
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

        # 内置技术词表并入：profile 语料覆盖不到的行业通用词（全栈/降级/限流…）。
        # 直接放 _words，与语料词走同一套 exact/fuzzy 建表规则，不再单独处理。
        lex._words.update(_BUILTIN_PINYIN_TERMS)

        for w in lex._words:
            syllables = lazy_pinyin(w)
            key = "-".join(syllables)
            fuzzy_key = "-".join(_fuzzy_syllable(s) for s in syllables)
            # 同音多词时取短的（更可能是基础词）
            if key not in lex._exact or len(w) < len(lex._exact[key]):
                lex._exact[key] = w
            if fuzzy_key not in lex._fuzzy or len(w) < len(lex._fuzzy[fuzzy_key]):
                lex._fuzzy[fuzzy_key] = w

        return lex

    def correct(self, text: str) -> tuple[str, list[tuple[str, str]]]:
        """纠正文本里的同音错字。

        Returns:
            (纠正后文本, [(原词, 新词), ...])

        流程：jieba 分词 → 逐词查表 → 拼接。
        这样天然保证「只在词边界上替换」，不会切碎词。
        """
        if not text:
            return "", []

        import jieba
        from pypinyin import lazy_pinyin

        jieba.setLogLevel(60)

        changes: list[tuple[str, str]] = []
        out: list[str] = []

        for w in jieba.lcut(text):
            # 非中文词 / 单字：不参与纠错
            if len(w) < 2 or not all("\u4e00" <= ch <= "\u9fff" for ch in w):
                out.append(w)
                continue

            # 字母技术词白名单：原样放行（"CM" 不会被后续规则动）。
            # 参考 natively 的 KNOWN_SKILLS 钉死模式 —— 白名单即纠错目标本身。
            if is_alpha_whitelisted(w):
                out.append(w)
                continue

            # ③ 整词已在语料里 → 识别正确，不碰
            if w in self._words:
                out.append(w)
                continue

            syllables = lazy_pinyin(w)
            key = "-".join(syllables)
            fuzzy_key = "-".join(_fuzzy_syllable(s) for s in syllables)

            candidate = self._exact.get(key) or self._fuzzy.get(fuzzy_key)

            # ② 长度必须相同
            if candidate and len(candidate) == len(w):
                out.append(candidate)
                changes.append((w, candidate))
            else:
                out.append(w)

        return "".join(out), changes


# ============================================================
# 三、组合入口
# ============================================================


def postprocess(
    text: str,
    lexicon: Lexicon | None = None,
) -> dict:
    """ASR 文本后处理：清洗语气词 + 语料纠错。

    Args:
        text: ASR 原始输出。
        lexicon: 语料词表。None 表示只清洗不纠错。

    Returns:
        {
            "text": 处理后文本,
            "raw": 原始文本（证据校验必须用这个）,
            "corrections": [(原词, 新词), ...],
        }

    为什么同时返回 raw：
        docs/05 §7 的证据校验要求「quote 必须是候选人回答的逐字原文」。
        如果拿清洗后的文本去校验，模型引用带「呃」的原句会找不到，
        整个维度被作废。所以校验用 raw，展示用 text。
    """
    cleaned = clean_fillers(text)
    corrections: list[tuple[str, str]] = []

    if lexicon is not None:
        cleaned, corrections = lexicon.correct(cleaned)
        # 纠错后再清一次标点（纠错可能引入多余空格）
        cleaned = clean_fillers(cleaned)

    return {
        "text": cleaned,
        "raw": text,
        "corrections": corrections,
    }


# 兼容函数名：调用方可能想直接拿文本
def postprocess_text(text: str, lexicon: Lexicon | None = None) -> str:
    return postprocess(text, lexicon)["text"]
