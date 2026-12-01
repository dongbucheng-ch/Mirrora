from __future__ import annotations

import re
import unicodedata
from pathlib import Path

from ..core.errors import ParseFailed


SUPPORTED_SUFFIXES: frozenset[str] = frozenset(
    {
        ".txt",
        ".md",
        ".pdf",
        ".docx",
    }
)




def parse_file(path: Path, *, max_bytes: int) -> str:

    if not path.exists() or not path.is_file():
        raise ParseFailed(f"文件不存在或不是普通文件: {path}")

    suffix = path.suffix.lower()

    if suffix not in SUPPORTED_SUFFIXES:
        raise ParseFailed(f"不支持的文件格式: {suffix}")

    if max_bytes < 0:
        raise ValueError("max_bytes 不能小于 0")

    if path.stat().st_size > max_bytes:
        raise ParseFailed(f"文件超过大小限制: {path.stat().st_size} > {max_bytes}")

    try:
        if suffix in {".txt", ".md"}:
            text = _read_text(path)

        elif suffix == ".pdf":
            text = _read_pdf(path)

        elif suffix == ".docx":
            text = _read_docx(path)

        else:
            raise ParseFailed(f"尚未实现该格式的解析: {suffix}")

    except ParseFailed:
        raise

    except Exception as exc:
        raise ParseFailed(f"文件解析失败: {path.name}") from exc

    text = _normalize(text)

    if not text:
        raise ParseFailed(f"文件解析后没有有效文本: {path.name}")

    return text




def _read_text(path: Path) -> str:

    try:
        return path.read_text(encoding="utf-8")

    except UnicodeDecodeError:
        try:
            return path.read_text(encoding="gbk")

        except UnicodeDecodeError as exc:
            raise ParseFailed(f"无法识别文件编码: {path.name}") from exc


def _read_pdf(path: Path) -> str:

    try:
        import pdfplumber
    except ImportError as exc:  # pragma: no cover - 依赖缺失属于环境问题
        raise ParseFailed("缺少 pdfplumber，无法解析 PDF") from exc

    pages: list[str] = []

    try:
        with pdfplumber.open(str(path)) as pdf:
            for page in pdf.pages:
                try:
                    page_text = page.extract_text()
                except Exception:
                    page_text = None

                if page_text:
                    pages.append(page_text)

    except ParseFailed:
        raise

    except Exception as exc:
        raise ParseFailed(f"PDF 解析失败: {path.name}") from exc

    return "\n\n".join(pages)


def _read_docx(path: Path) -> str:

    try:
        from docx import Document
        from docx.table import Table
        from docx.text.paragraph import Paragraph
    except ImportError as exc:  # pragma: no cover - 依赖缺失属于环境问题
        raise ParseFailed("缺少 python-docx，无法解析 DOCX") from exc

    try:
        document = Document(str(path))
    except Exception as exc:
        raise ParseFailed(f"DOCX 解析失败: {path.name}") from exc

    blocks: list[str] = []

    for child in document.element.body.iterchildren():
        tag = child.tag.rsplit("}", 1)[-1]

        if tag == "p":
            text = Paragraph(child, document).text.strip()
            if text:
                blocks.append(text)

        elif tag == "tbl":
            table_text = _flatten_table(Table(child, document))
            if table_text:
                blocks.append(table_text)

    return "\n\n".join(blocks)


def _flatten_table(table) -> str:
    rows: list[str] = []

    for row in table.rows:
        cells = [(cell.text or "").strip() for cell in row.cells]
        if not any(cells):
            continue
        rows.append(" | ".join(cells))

    return "\n".join(rows)




_FOLD_RANGES: tuple[tuple[int, int], ...] = (
    (0x2E80, 0x2EFF),  
    (0x2F00, 0x2FDF),  
    (0xF900, 0xFAFF),  
    (0xFF10, 0xFF19),  
    (0xFF21, 0xFF3A),  
    (0xFF41, 0xFF5A),  
)


def _fold_compat_chars(text: str) -> str:
    out: list[str] = []
    for ch in text:
        cp = ord(ch)
        if any(lo <= cp <= hi for lo, hi in _FOLD_RANGES):
            folded = unicodedata.normalize("NFKC", ch)
            out.append(folded if len(folded) == 1 else ch)
        else:
            out.append(ch)
    return "".join(out)


def _normalize(text: str) -> str:

    text = _fold_compat_chars(text)

    text = text.replace("\r\n", "\n").replace("\r", "\n")

    lines = [line.rstrip() for line in text.split("\n")]

    text = "\n".join(lines)

    text = re.sub(r"\n{3,}", "\n\n", text)

    lines = text.split("\n")

    while lines and not lines[0].strip():
        lines.pop(0)
    while lines and not lines[-1].strip():
        lines.pop()

    return "\n".join(lines)
