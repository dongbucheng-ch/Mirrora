"""运行时配置。

设计原则：**路径一律由调用方（Node）传入。**

原因见 docs/09 §7：PyInstaller 打包后 __file__ 与 sys.executable 都会变，
任何硬编码或基于 __file__ 推算的相对路径在打包后必然失效。

这里只负责：
  1. 承载默认值（切片长度、单文件上限等）
  2. 在构造时校验（绝对路径、正数范围）
  3. 不做任何 IO
"""

from __future__ import annotations

from dataclasses import dataclass, field
from pathlib import Path


@dataclass(frozen=True)
class ChunkConfig:
    """切片参数。与 docs/05 保持一致。"""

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
    """安全上限。防止用户误传超大文件把进程撑爆。"""

    max_file_bytes: int = 20 * 1024 * 1024  # 20 MB
    max_chunks_per_doc: int = 20_000


@dataclass(frozen=True)
class RuntimeConfig:
    """一次请求所需的运行时上下文。

    db_path 由 Node 传入，必须绝对路径 —— 相对路径在打包后语义不明。
    """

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
        """从 引擎请求的 params 构造。缺 dbPath 直接抛，不猜默认值。"""
        raw = params.get("dbPath")
        if not isinstance(raw, str) or not raw:
            raise ValueError("缺少 dbPath 参数（绝对路径）")
        return cls(db_path=Path(raw))
