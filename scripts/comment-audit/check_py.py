"""Python 侧注释禁令（等价于 ESLint 的 mirrora/no-comments）。

ruff 未安装，且 CLAUDE.md 要求未经确认不新增依赖，所以用标准库实现同样的检查。
降级方案存在的原因写在这里而不是源码里：注释禁令本身也要对 Python 生效，
否则只覆盖 TS/Vue 一半。

用法：
    python scripts/comment-audit/check_py.py            # 检查，超预算退出码 1
    python scripts/comment-audit/check_py.py --update   # 把当前值写成新基线
"""

from __future__ import annotations

import io
import json
import pathlib
import sys
import tokenize

BASELINE = pathlib.Path("eslint-comments-baseline.json")
DIRECTIVES = ("# noqa", "# type: ignore", "# pragma:", "# fmt:", "# pyright:", "# mypy:")


def is_directive(text: str) -> bool:
    return text.lstrip().lower().startswith(DIRECTIVES)


def count_file(path: pathlib.Path) -> int:
    try:
        tokens = tokenize.generate_tokens(io.StringIO(path.read_text(encoding="utf-8")).readline)
    except (tokenize.TokenError, SyntaxError):
        return 0
    return sum(1 for t in tokens if t.type == tokenize.COMMENT and not is_directive(t.string))


def main(argv: list[str]) -> int:
    baseline = json.loads(BASELINE.read_text(encoding="utf-8")) if BASELINE.exists() else {}
    files = sorted(
        p
        for p in pathlib.Path("backend").rglob("*.py")
        if "__pycache__" not in p.parts
    )
    current = {str(p): count_file(p) for p in files}
    current = {k: v for k, v in current.items() if v}

    if "--update" in argv:
        baseline.update({k: v for k, v in current.items()})
        for k in list(baseline):
            if baseline[k] == 0:
                del baseline[k]
        BASELINE.write_text(json.dumps(baseline, ensure_ascii=False, indent=2, sort_keys=True) + "\n", encoding="utf-8")
        print(f"baseline updated: {sum(current.values())} python comments in {len(current)} files")
        return 0

    violations = 0
    for f, n in current.items():
        allowed = baseline.get(f, 0)
        if n > allowed:
            violations += n - allowed
            print(f"{f}: {n} 条说明性注释（基线 {allowed}）")
    total = sum(current.values())
    budget = sum(baseline.values())
    print(f"python comments: {total} (budget {budget})")
    return 1 if violations else 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
