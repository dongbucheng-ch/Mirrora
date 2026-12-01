
from __future__ import annotations

import sqlite3

from ..core.config import RuntimeConfig
from ..core.protocol import method
from ..store import connect
from . import repository as repo
from .textfix import Lexicon, postprocess

_LEXICON_CACHE: dict[tuple[str, str], Lexicon] = {}


def invalidate_lexicon(db_path: str | None = None, profile_id: str | None = None) -> None:
    global _LEXICON_CACHE
    if db_path is None:
        _LEXICON_CACHE.clear()
        return
    keys = [k for k in _LEXICON_CACHE if k[0] == db_path and (profile_id is None or k[1] == profile_id)]
    for k in keys:
        _LEXICON_CACHE.pop(k, None)


def _build_lexicon(conn: sqlite3.Connection, profile_id: str) -> Lexicon:
    return Lexicon.from_texts(repo.load_texts_by_profile(conn, profile_id))


@method("text.postprocess")
def text_postprocess(params: dict) -> dict:
    cfg = RuntimeConfig.from_params(params)
    profile_id = params.get("profileId")
    text = params.get("text")

    if not isinstance(text, str):
        raise ValueError("text 必须是字符串")

    do_correct = params.get("correct", True) is not False

    if not do_correct or not profile_id:
        result = postprocess(text, None)
        return {
            "text": result["text"],
            "raw": result["raw"],
            "corrections": [[a, b] for a, b in result["corrections"]],
        }

    conn = connect(cfg.db_path)
    try:
        if not repo.profile_exists(conn, profile_id):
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
    invalidate_lexicon()
    return {"cleared": True}
