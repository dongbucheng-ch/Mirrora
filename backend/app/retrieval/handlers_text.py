"""语音文本后处理的引擎方法。

为什么在 Python 侧：
    pypinyin、jieba、语料都在这里。放 Node 要么传整个词表，要么再引拼音库。
"""

from __future__ import annotations

import sqlite3
from typing import Any

from ..core.config import RuntimeConfig
from ..core.errors import NotFound
from ..core.protocol import method
from ..store import connect
from .textfix import Lexicon, postprocess

# 词表缓存：(db_path, profile_id) → Lexicon
# 为什么缓存：建一次词表要跑 jieba + pypinyin 一万多次，约 200-400ms。
# 面试中每题都建一次不可接受。语料变化时用 invalidate_lexicon() 清缓存。
_LEXICON_CACHE: dict[tuple[str, str], Lexicon] = {}


def invalidate_lexicon(db_path: str | None = None, profile_id: str | None = None) -> None:
    """清词表缓存。入库/删除文档后调用。"""
    global _LEXICON_CACHE
    if db_path is None:
        _LEXICON_CACHE.clear()
        return
    keys = [k for k in _LEXICON_CACHE if k[0] == db_path and (profile_id is None or k[1] == profile_id)]
    for k in keys:
        _LEXICON_CACHE.pop(k, None)


def _build_lexicon(conn: sqlite3.Connection, profile_id: str) -> Lexicon:
    """从某档案的全部 chunk 建词表。"""
    rows = conn.execute("SELECT text FROM chunks WHERE profile_id = ?", (profile_id,)).fetchall()
    return Lexicon.from_texts([r["text"] for r in rows])


@method("text.postprocess")
def text_postprocess(params: dict) -> dict:
    """清洗 ASR 文本：去语气词 + 语料锚定纠错。

    params:
        dbPath:    绝对路径
        profileId: 档案 id（用于建词表）
        text:      ASR 原始文本
        correct?:  是否做语料纠错，默认 true

    returns:
        {text, raw, corrections}
        text  = 处理后（用于展示与提交）
        raw   = 原始（证据校验必须用这个）
        corrections = [(原词, 新词), ...]
    """
    cfg = RuntimeConfig.from_params(params)
    profile_id = params.get("profileId")
    text = params.get("text")

    if not isinstance(text, str):
        raise ValueError("text 必须是字符串")

    do_correct = params.get("correct", True) is not False

    # 不做纠错 → 只清洗，不用碰数据库
    if not do_correct or not profile_id:
        result = postprocess(text, None)
        return {
            "text": result["text"],
            "raw": result["raw"],
            "corrections": [[a, b] for a, b in result["corrections"]],
        }

    conn = connect(cfg.db_path)
    try:
        # 档案不存在时降级为只清洗，不报错 ——
        # 用户可能还没传资料就开始练，不该因此卡住。
        row = conn.execute("SELECT 1 FROM profiles WHERE id = ?", (profile_id,)).fetchone()
        if row is None:
            result = postprocess(text, None)
            return {
                "text": result["text"],
                "raw": result["raw"],
                "corrections": [],
            }

        cache_key = (str(cfg.db_path), profile_id)
        lexicon = _LEXICON_CACHE.get(cache_key)
        if lexicon is None:
            lexicon = _build_lexicon(conn, profile_id)
            _LEXICON_CACHE[cache_key] = lexicon

        result = postprocess(text, lexicon)
        return {
            "text": result["text"],
            "raw": result["raw"],
            "corrections": [[a, b] for a, b in result["corrections"]],
        }
    finally:
        conn.close()


@method("text.invalidateLexicon")
def text_invalidate_lexicon(params: dict) -> dict:
    """清词表缓存。入库/删除文档后调用。

    为什么需要显式清：
        词表是 lazy 建的（第一次 text.postprocess 时），
        新入库的文档不会自动反映到已有词表里。
        用户传了新简历后，纠错还在用旧词表 —— 表现为"新词的错字纠不出来"。
    """
    invalidate_lexicon()
    return {"cleared": True}
