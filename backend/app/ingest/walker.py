from __future__ import annotations

from pathlib import Path

SUPPORTED = {".md", ".txt"}


class PathOutsideRoot(Exception):
    pass


def resolve_safe(root: Path, candidate: Path) -> Path:
    root_resolved = root.resolve()
    target = candidate.resolve()
    if root_resolved != target and root_resolved not in target.parents:
        raise PathOutsideRoot(f"路径越界: {candidate}")
    return target


def collect_files(root: Path) -> list[tuple[Path, str]]:
    root_resolved = root.resolve()
    out: list[tuple[Path, str]] = []
    for path in sorted(root_resolved.rglob("*")):
        if not path.is_file():
            continue
        if path.suffix.lower() not in SUPPORTED:
            continue
        resolved = resolve_safe(root_resolved, path)
        out.append((resolved, str(resolved.relative_to(root_resolved))))
    return out
