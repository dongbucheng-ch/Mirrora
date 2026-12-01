from __future__ import annotations

from pathlib import Path

import pytest

from app.ingest.walker import PathOutsideRoot, collect_files, resolve_safe


def test_collects_markdown_and_text(tmp_path: Path) -> None:
    (tmp_path / "a.md").write_text("a", encoding="utf-8")
    (tmp_path / "b.txt").write_text("b", encoding="utf-8")
    (tmp_path / "c.pdf").write_bytes(b"x")
    (tmp_path / "nested").mkdir()
    (tmp_path / "nested" / "d.md").write_text("d", encoding="utf-8")

    files = collect_files(tmp_path)
    relative = sorted(rel for _, rel in files)
    assert relative == ["a.md", "b.txt", "nested/d.md"]


def test_relative_paths_are_preserved(tmp_path: Path) -> None:
    (tmp_path / "sub").mkdir()
    (tmp_path / "sub" / "deep.md").write_text("x", encoding="utf-8")
    files = collect_files(tmp_path)
    assert files[0][1] == "sub/deep.md"


def test_rejects_path_outside_root(tmp_path: Path) -> None:
    root = tmp_path / "root"
    root.mkdir()
    outside = tmp_path / "outside.md"
    outside.write_text("x", encoding="utf-8")

    with pytest.raises(PathOutsideRoot):
        resolve_safe(root, outside)


def test_accepts_path_inside_root(tmp_path: Path) -> None:
    root = tmp_path / "root"
    root.mkdir()
    inner = root / "inner.md"
    inner.write_text("x", encoding="utf-8")
    assert resolve_safe(root, inner) == inner.resolve()


def test_empty_directory_returns_no_files(tmp_path: Path) -> None:
    assert collect_files(tmp_path) == []
