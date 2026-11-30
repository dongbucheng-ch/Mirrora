
from __future__ import annotations

from dataclasses import dataclass, field
from pathlib import Path


@dataclass(frozen=True)
class ChunkConfig:

    target_chars: int = 420
    overlap_chars: int = 80

    def __post_init__(self) -> None:
        if self.target_chars <= 0:
            raise ValueError(f"target_chars 必须为正数，收到 {self.target_chars}")
        if self.overlap_chars < 0:
            raise ValueError(f"overlap_chars 不能为负，收到 {self.overlap_chars}")
        if self.overlap_chars >= self.target_chars:
            raise ValueError(
                f"overlap_chars({self.overlap_chars}) 必须小于 target_chars({self.target_chars})"
            )


@dataclass(frozen=True)
class Limits:

    max_file_bytes: int = 20 * 1024 * 1024  
    max_chunks_per_doc: int = 20_000


@dataclass(frozen=True)
class RuntimeConfig:

    db_path: Path
    chunk: ChunkConfig = field(default_factory=ChunkConfig)
    limits: Limits = field(default_factory=Limits)

    def __post_init__(self) -> None:
        p = Path(self.db_path)
        if not p.is_absolute():
            raise ValueError(f"db_path 必须是绝对路径，收到 {self.db_path!r}")
        object.__setattr__(self, "db_path", p)

    @classmethod
    def from_params(cls, params: dict) -> "RuntimeConfig":
        raw = params.get("dbPath")
        if not isinstance(raw, str) or not raw:
            raise ValueError("缺少 dbPath 参数（绝对路径）")
        return cls(db_path=Path(raw))
