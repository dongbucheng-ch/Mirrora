"""删除 Python 源码里的注释与说明性 docstring。

所有删除区间在**原始文本**坐标里一次算完、一次落刀；
先删行内注释再删 docstring 会让后续偏移全部错位。

docstring 按整行删除，不用 ast 的 col_offset：col_offset 是字节偏移，
tokenize 的列也是字节列，但 ast 的 end_col_offset 与行首缩进组合时
会在中文行上把下一行的缩进一并吃掉。按行删与编码无关。

默认 dry-run，--write 才落盘。
"""

from __future__ import annotations

import ast
import io
import pathlib
import sys
import tokenize

KEEP_TEST_DOCSTRINGS = False


def is_directive(line: str) -> bool:
    return line.lstrip().lower().startswith(
        ("# noqa", "# type: ignore", "# pragma:", "# fmt:", "# pyright:", "# mypy:")
    )


def docstring_blocks(src: str, tree: ast.Module) -> list[tuple[int, int]]:
    lines = src.splitlines(keepends=True)
    offsets = [0]
    for line in lines:
        offsets.append(offsets[-1] + len(line))
    start_lines: set[int] = set()
    end_lines: set[int] = set()
    for node in ast.walk(tree):
        if not isinstance(node, (ast.Module, ast.ClassDef, ast.FunctionDef, ast.AsyncFunctionDef)):
            continue
        body = node.body
        if not body:
            continue
        first = body[0]
        if (
            isinstance(first, ast.Expr)
            and isinstance(first.value, ast.Constant)
            and isinstance(first.value.value, str)
        ):
            start_lines.add(first.value.lineno)
            end_lines.add(first.value.end_lineno)
    out = []
    for start in sorted(start_lines):
        end = start
        while end not in end_lines and end < len(lines):
            end += 1
        out.append((offsets[start - 1], offsets[min(end, len(lines))]))
    return out


def whole_line_cut(src: str, start: int, end: int) -> tuple[int, int]:
    ls = src.rfind("\n", 0, start) + 1
    le = src.find("\n", end)
    if le < 0:
        return start, end
    if src[ls:start].strip() == "" and src[end:le].strip() == "":
        return ls, le + 1
    if end < len(src) and src[end] == " ":
        return start, end + 1
    return start, end


def strip_file(path: pathlib.Path, *, keep_docstrings: bool) -> tuple[str, int]:
    src = path.read_text(encoding="utf-8")
    tree = ast.parse(src)
    lines = src.splitlines(keepends=True)
    offsets = [0]
    for line in lines:
        offsets.append(offsets[-1] + len(line))

    cuts: list[tuple[int, int]] = []
    for tok in tokenize.generate_tokens(io.StringIO(src).readline):
        if tok.type == tokenize.COMMENT and not is_directive(tok.string):
            start = offsets[tok.start[0] - 1] + tok.start[1]
            end = offsets[tok.end[0] - 1] + tok.end[1]
            cuts.append(whole_line_cut(src, start, end))

    if not keep_docstrings:
        cuts.extend(docstring_blocks(src, tree))

    merged: list[list[int]] = []
    for start, end in sorted(cuts):
        if merged and start <= merged[-1][1]:
            merged[-1][1] = max(merged[-1][1], end)
        else:
            merged.append([start, end])

    out = src
    for start, end in reversed(merged):
        out = out[:start] + out[end:]

    out = insert_missing_pass(out)
    return out, len(merged)


def insert_missing_pass(src: str) -> str:
    try:
        tree = ast.parse(src)
    except SyntaxError as exc:
        raise SystemExit(f"strip 产生了非法语法：{exc}") from exc
    empties = [
        n
        for n in ast.walk(tree)
        if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)) and not n.body
    ]
    if not empties:
        return src
    lines = src.splitlines(keepends=True)
    for node in sorted(empties, key=lambda n: -(n.end_lineno or n.lineno)):
        lines.insert(node.end_lineno or node.lineno, " " * (node.col_offset + 4) + "pass\n")
    return "".join(lines)


def main(argv: list[str]) -> None:
    write = "--write" in argv
    roots = [a for a in argv if not a.startswith("--")]
    paths = sorted(
        p for root in roots for p in pathlib.Path(root).rglob("*.py") if "__pycache__" not in p.parts
    )
    total = 0
    for p in paths:
        keep = KEEP_TEST_DOCSTRINGS and "tests" in p.parts
        out, n = strip_file(p, keep_docstrings=keep)
        total += n
        if write:
            p.write_text(out, encoding="utf-8")
    print(f"{'WROTE' if write else 'DRY'} files={len(paths)} removed={total}")


if __name__ == "__main__":
    main(sys.argv[1:])
