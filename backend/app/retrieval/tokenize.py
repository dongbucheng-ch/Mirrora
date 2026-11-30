"""中文分词 —— 把一段文本切成 BM25 能用的 token 列表。

契约（docs/05 §2）：
    1. jieba 精确模式切中文
    2. 英文/数字按 [a-z0-9+#._-]+ 切，转小写
    3. 过滤：单字、纯标点、停用词
    4. 专业词补充：英文缩写保留为一个 token

降级策略（必须实现）：
    jieba 可用   → 用 jieba
    jieba 不可用 → 连续汉字切 2-gram，往 stderr 打一行 warn，不崩

为什么分词在 Python 而不是 TS：
    docs/05 §2 明确「TS 侧不实现分词」。jieba 是纯 Python 包，无需编译；
    Node 侧只保留 normalize() 供证据校验比对。

为什么要在引擎启动时预热：
    jieba 首次加载词典 0.3–0.8 秒。如果第一次检索时才加载，
    第一道题会明显卡顿。见 warmup()。
"""

from __future__ import annotations

import re
from typing import Iterable

from ..core.logging import warn

# ============================================================
# 停用词
# ============================================================
#
# 只放「高频且无区分度」的词。宁可少放也不要多放：
# 多放一个停用词 = 该词永远无法命中；少放一个只是多占一点索引空间。
#
# 特别注意不要放进去的：
#   "不" "没" "无"  —— 否定词，"不熟悉 MySQL" 和 "熟悉 MySQL" 必须区分
#   "年" "月" "日"  —— "3 年经验" 里的「年」是有效信息
_STOPWORDS: frozenset[str] = frozenset(
    {
        # 结构助词
        "的",
        "地",
        "得",
        "了",
        "着",
        "过",
        "之",
        "所",
        # 代词
        "我",
        "你",
        "他",
        "她",
        "它",
        "我们",
        "你们",
        "他们",
        "这",
        "那",
        "这些",
        "那些",
        "这个",
        "那个",
        "其",
        "此",
        "该",
        # 介词 / 连词 / 语气
        "在",
        "有",
        "和",
        "与",
        "及",
        "或",
        "就",
        "都",
        "也",
        "还",
        "又",
        "而",
        "且",
        "但",
        "但是",
        "如果",
        "因为",
        "所以",
        "因此",
        "由于",
        "对",
        "于",
        "为",
        "为了",
        "以",
        "以及",
        "被",
        "把",
        "给",
        "从",
        "到",
        "是",
        "很",
        "更",
        "最",
        "等",
        "等等",
        # 无区分度的通用词
        "进行",
        "通过",
        "使用",
        "可以",
        "能够",
        "需要",
        "应该",
        "一个",
        "一些",
        "一种",
        "方面",
        "情况",
        "问题",
        "内容",
        "相关",
        "有关",
        # 英文
        "a",
        "an",
        "the",
        "and",
        "or",
        "of",
        "to",
        "in",
        "on",
        "for",
        "is",
        "are",
        "was",
        "were",
        "be",
        "been",
        "with",
        "as",
        "at",
        "by",
    }
)

# ============================================================
# 正则
# ============================================================

# 英文 / 数字 / 常见技术符号。
# 与 docs/05 §2 约定的 [a-z0-9+#._-]+ 一致：
#   覆盖 C++ / C# / .NET / k8s / P99 / 3.5 / example.com
# 注意点号在字符类里是字面量，不是通配符。
_ASCII_TOKEN = re.compile(r"[a-z0-9][a-z0-9+#._-]*", re.IGNORECASE)

# 纯标点 / 空白 / 控制字符
_PUNCT_ONLY = re.compile(r"^[\W_]+$", re.UNICODE)

# 连续汉字（用于 2-gram 降级）
_CJK_RUN = re.compile(r"[\u4e00-\u9fff]+")

# 单个汉字
_SINGLE_CJK = re.compile(r"^[\u4e00-\u9fff]$")

# 「过滤单字」规则的例外：本身带实义的单字。
#
# 为什么需要这份白名单：
#   jieba 会把「不熟悉」切成 ['不', '熟悉']。如果无脑过滤单字，
#   「不」被丢掉，查询「不熟悉 MySQL」和「熟悉 MySQL」得到完全相同的
#   token —— 否定语义彻底消失，检索结果会把「精通 MySQL」当成命中。
#
# 收录标准：只收「单独出现时仍在改变语义」的字。
#   否定：不 没 无 未 非 别 勿
#   程度：很 最 更 太（这类其实偏弱，但保留成本低）
_MEANINGFUL_SINGLE_CJK: frozenset[str] = frozenset(
    {"不", "没", "无", "未", "非", "别", "勿", "很", "最", "更", "太"}
)

# ============================================================
# jieba 状态（懒加载 + 降级标记）
# ============================================================

_jieba = None
_jieba_ready = False
_jieba_failed = False


def _load_jieba():
    """首次调用时加载 jieba；加载失败则永久降级到 2-gram。

    返回 jieba 模块，或 None（表示不可用）。
    """
    global _jieba, _jieba_ready, _jieba_failed

    if _jieba_ready:
        return _jieba
    if _jieba_failed:
        return None

    try:
        import jieba

        # 关掉 jieba 的启动日志，它会往 stderr 打「Building prefix dict...」
        # 虽不污染 stdout，但会干扰日志解析
        jieba.setLogLevel(60)  # 60 = logging.CRITICAL

        _jieba = jieba
        _jieba_ready = True
        return _jieba

    except Exception as exc:  # noqa: BLE001 —— 任何失败都必须降级而不是崩
        _jieba_failed = True
        warn("jieba unavailable, fallback to 2-gram", error=str(exc))
        return None


def warmup() -> None:
    """预热：加载词典并触发一次分词。

    **必须在引擎启动时调用一次**，否则第一道题的检索会卡 0.3–0.8 秒。
    放在这而不是模块顶层 import，是因为模块 import 时加载会让
    python -c "import app" 也变慢，而那只想看 help 的人不需要词典。
    """
    jb = _load_jieba()
    if jb is not None:
        jb.lcut("预热分词词典")  # 触发词典加载


def is_jieba_available() -> bool:
    """当前是否在用 jieba（False 表示已降级到 2-gram）。"""
    return _load_jieba() is not None


def add_words(words: Iterable[str]) -> int:
    """把岗位关键词注册进 jieba 词典，返回实际注册数量。

    什么时候用（docs/05 §2）：
        入库前先扫一遍 JD 抽高频词，用 add_word 注册。
        否则「索引优化」可能被切成「索引 / 优化」两词。

    注意：只在使用 jieba 时有意义；降级模式下是空操作。
    """
    jb = _load_jieba()
    if jb is None:
        return 0

    count = 0
    for w in words:
        w = (w or "").strip()
        # 单字不注册：jieba 对单字的切法本来就固定，注册反而可能干扰
        if len(w) < 2:
            continue
        jb.add_word(w)
        count += 1
    return count


# ============================================================
# 主函数
# ============================================================


def tokenize(text: str) -> list[str]:
    """把文本切成 BM25 用的 token 列表。

    处理顺序：
        1. 抽出所有 ASCII 词（英文/数字/技术符号），转小写
        2. 剩下的中文片段交给 jieba（或 2-gram 降级）
        3. 过滤单字、纯标点、停用词
        4. 去重保序

    为什么要先抽 ASCII 再交给 jieba：
        jieba 会把 example.com 切成 [example, ., com]，
        点被过滤后变成两个词，检索 example.com 就命中不了。
        先用正则整体抽出 [a-z0-9+#._-]+ 能保住这类 token。

    为什么单字要过滤：
        jieba 对未登录词会拆成单字（「微服务」→「微」+「服务」）。
        保留单字会让 BM25 的 |D| 虚高、IDF 被稀释。
        代价是「微」这类单字信息丢失 —— 但中文检索里单字区分度本来就低。

    Args:
        text: 已归一化（parser._normalize 处理过）的文本。

    Returns:
        小写 token 列表，保持出现顺序，已去重。
    """
    if not text or not text.strip():
        return []

    tokens: list[str] = []
    consumed: list[tuple[int, int]] = []

    # 1. 先抽 ASCII token（保留 example.com / C++ / k8s 这类整体）
    for m in _ASCII_TOKEN.finditer(text):
        tokens.append(m.group(0).lower())
        consumed.append((m.start(), m.end()))

    # 2. 去掉已消费的区间，剩下的是中文和标点
    rest_parts: list[str] = []
    cursor = 0
    for start, end in consumed:
        if start > cursor:
            rest_parts.append(text[cursor:start])
        cursor = max(cursor, end)
    if cursor < len(text):
        rest_parts.append(text[cursor:])

    rest = " ".join(rest_parts)

    # 3. 中文部分交给 jieba 或 2-gram
    jb = _load_jieba()
    if jb is not None:
        for piece in jb.lcut(rest):
            piece = piece.strip()
            if piece:
                tokens.append(piece.lower())
    else:
        tokens.extend(_bigram_fallback(rest))

    # 4. 过滤 + 去重保序
    return _filter_tokens(tokens)


def _bigram_fallback(text: str) -> list[str]:
    """jieba 不可用时的降级：连续汉字切 2-gram。

    「索引优化」→ [索引, 引优, 优化]

    为什么是 2-gram 而不是单字：
        单字区分度太低（的、是 到处都是），2-gram 能保留
        索引、优化 这类真正的词边界信息。
    为什么不是 3-gram：
        覆盖率骤降 —— 三字组合太具体，检索时几乎命不中。
    """
    tokens: list[str] = []

    for run in _CJK_RUN.findall(text):
        if len(run) == 1:
            tokens.append(run)
        else:
            tokens.extend(run[i : i + 2] for i in range(len(run) - 1))

    return tokens


def _filter_tokens(tokens: Iterable[str]) -> list[str]:
    """过滤单字 / 纯标点 / 停用词，并去重保序。"""
    seen: set[str] = set()
    out: list[str] = []

    for tok in tokens:
        tok = tok.strip()
        if not tok:
            continue

        # 停用词（含英文）
        if tok in _STOPWORDS:
            continue

        # 纯标点
        if _PUNCT_ONLY.match(tok):
            continue

        # 单个汉字：默认过滤，但实义单字（否定词等）保留
        if _SINGLE_CJK.match(tok) and tok not in _MEANINGFUL_SINGLE_CJK:
            continue

        # 单个 ASCII 字母（"a" "b" 这种没什么检索价值），但单个数字保留
        if len(tok) == 1 and tok.isascii() and not tok.isdigit():
            continue

        if tok in seen:
            continue
        seen.add(tok)
        out.append(tok)

    return out


def term_frequencies(tokens: Iterable[str]) -> dict[str, int]:
    """统计词频，写入 chunks.term_freqs。

    这个字段是 BM25 的预统计（schema 注释：{"词": 频次} 的 JSON）。
    入库时算一次，检索时直接读，避免每次查询都重新分词全库。
    """
    freq: dict[str, int] = {}
    for tok in tokens:
        freq[tok] = freq.get(tok, 0) + 1
    return freq
