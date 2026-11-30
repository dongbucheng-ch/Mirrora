"""Python 注释抽取：tokenize 精确区分注释与字符串内的 #。

同时标出每个注释是否属于「功能性指令」（noqa / type: ignore / pragma / fmt），
以及每个 docstring 的类别（module / class / function / expr），
后者删除时必须补 pass 或保留结构。
"""

from __future__ import annotations

import ast
import io
import json
import pathlib
import sys
import tokenize

DIRECTIVE_PREFIXES = (
    "# noqa",
    "# type: ignore",
    "# pragma:",
    "# fmt:",
    "# pyright:",
    "# mypy:",
)


def is_directive(text: str) -> bool:
    return text.lstrip().lower().startswith(DIRECTIVE_PREFIXES)


def collect(path: pathlib.Path) -> dict:
    src = path.read_text(encoding="utf-8")
    tree = ast.parse(src)

    # docstring 的真实位置：模块 / 类 / 函数体的首条表达式语句
    doc_positions: list[dict] = []
    for node in ast.walk(tree):
        if not isinstance(
            node, (ast.Module, ast.ClassDef, ast.FunctionDef, ast.AsyncFunctionDef)
        ):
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
            kind = type(node).__name__
            doc_positions.append(
                {
                    "startLine": first.value.lineno,
                    "endLine": first.value.end_lineno,
                    "kind": kind,
                    "soleStatement": len(body) == 1,
                    "docstring": first.value.value,
                }
            )

    comments = []
    for tok in tokenize.generate_tokens(io.StringIO(src).readline):
        if tok.type != tokenize.COMMENT:
            continue
        comments.append(
            {
                "line": tok.start[0],
                "col": tok.start[1],
                "text": tok.string,
                "directive": is_directive(tok.string),
            }
        )

    return {"path": str(path), "comments": comments, "docstrings": doc_positions}


def main(argv: list[str]) -> None:
    roots = argv or ["backend"]
    paths = sorted(
        p
        for root in roots
        for p in pathlib.Path(root).rglob("*.py")
        if "__pycache__" not in p.parts
    )
    data = [collect(p) for p in paths]
    print(json.dumps(data, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main(sys.argv[1:])
