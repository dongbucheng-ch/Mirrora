from __future__ import annotations

import re
from typing import Any, Mapping, TypeVar

_CAMEL = re.compile(r"_([a-z0-9])")

T = TypeVar("T", bound=Mapping[str, Any])


def _camel(key: str) -> str:
    return _CAMEL.sub(lambda m: m.group(1).upper(), key)


def to_camel(row: T) -> dict[str, Any]:
    return {_camel(k): row[k] for k in row.keys()}


def pick(row: T, mapping: Mapping[str, str]) -> dict[str, Any]:
    keys = row.keys()
    return {dst: row[src] for src, dst in mapping.items() if src in keys}
