
from __future__ import annotations

from pathlib import Path

import pytest

from app.core.errors import ParseFailed
from app.ingest.parser import (
    SUPPORTED_SUFFIXES,
    _fold_compat_chars,
    _normalize,
    parse_file,
)

MAX = 1024 * 1024  

FIXTURES = Path(__file__).parent / "fixtures"


@pytest.fixture()
def tmp_text(tmp_path: Path):

    def _make(content: str, name: str = "a.txt", encoding: str = "utf-8") -> Path:
        p = tmp_path / name
        p.write_bytes(content.encode(encoding))
        return p

    return _make




def test_parse_md(tmp_text) -> None:
    p = tmp_text("# 标题\n\n正文第一段。\n\n正文第二段。", "a.md")
    out = parse_file(p, max_bytes=MAX)
    assert "标题" in out
    assert "正文第一段" in out


def test_parse_txt(tmp_text) -> None:
    p = tmp_text("第一段\n\n第二段")
    out = parse_file(p, max_bytes=MAX)
    assert out == "第一段\n\n第二段"


def test_parse_gbk_fallback(tmp_path: Path) -> None:
    p = tmp_path / "gbk.txt"
    p.write_bytes("张三的简历".encode("gbk"))
    out = parse_file(p, max_bytes=MAX)
    assert "张三" in out




def test_missing_file(tmp_path: Path) -> None:
    with pytest.raises(ParseFailed):
        parse_file(tmp_path / "nope.txt", max_bytes=MAX)


def test_unsupported_suffix(tmp_path: Path) -> None:
    p = tmp_path / "a.xyz"
    p.write_text("x", encoding="utf-8")
    with pytest.raises(ParseFailed):
        parse_file(p, max_bytes=MAX)


def test_file_too_large(tmp_path: Path) -> None:
    p = tmp_path / "big.txt"
    p.write_text("x" * 2000, encoding="utf-8")
    with pytest.raises(ParseFailed):
        parse_file(p, max_bytes=1000)


def test_empty_file_raises(tmp_path: Path) -> None:
    p = tmp_path / "empty.txt"
    p.write_text("", encoding="utf-8")
    with pytest.raises(ParseFailed):
        parse_file(p, max_bytes=MAX)


def test_whitespace_only_raises(tmp_path: Path) -> None:
    p = tmp_path / "blank.txt"
    p.write_text("   \n\n   \t  \n", encoding="utf-8")
    with pytest.raises(ParseFailed):
        parse_file(p, max_bytes=MAX)




def test_normalize_crlf() -> None:
    assert _normalize("a\r\nb\rc") == "a\nb\nc"


def test_normalize_collapses_blank_lines() -> None:
    assert _normalize("a\n\n\n\n\nb") == "a\n\nb"


def test_normalize_strips_trailing_spaces() -> None:
    assert _normalize("a   \nb  ") == "a\nb"


def test_normalize_keeps_leading_indent() -> None:
    assert _normalize("  缩进") == "  缩进"


def test_supported_suffixes_listed() -> None:
    assert ".pdf" in SUPPORTED_SUFFIXES
    assert ".md" in SUPPORTED_SUFFIXES
    assert ".docx" in SUPPORTED_SUFFIXES




def test_fold_kangxi_radicals() -> None:
    assert _fold_compat_chars("⼯程师") == "工程师"
    assert _fold_compat_chars("⼯作经历") == "工作经历"
    assert _fold_compat_chars("负责⼈") == "负责人"
    assert _fold_compat_chars("核⼼") == "核心"


def test_fold_fullwidth_alnum() -> None:
    assert _fold_compat_chars("２０２２") == "2022"
    assert _fold_compat_chars("ＱＰＳ") == "QPS"
    assert _fold_compat_chars("ａｂｃ") == "abc"


def test_fold_keeps_fullwidth_punctuation() -> None:
    puncts = "。！？；，：（）【】、"
    assert _fold_compat_chars(puncts) == puncts


def test_fold_preserves_normal_chinese() -> None:
    text = "订单服务重构结果良好"
    assert _fold_compat_chars(text) == text


def test_fold_preserves_ascii() -> None:
    text = "Redis P99 800ms -> 120ms"
    assert _fold_compat_chars(text) == text


def test_normalize_folds_radicals() -> None:
    out = _normalize("后端开发⼯程师")
    assert out == "后端开发工程师"
    assert "⼯" not in out


def test_normalize_keeps_sentence_boundaries() -> None:
    from app.ingest.chunker import _split_sentences

    text = _normalize("第一句。第二句！第三句？")
    assert _split_sentences(text) == ["第一句。", "第二句！", "第三句？"]




def test_parse_pdf_extracts_text() -> None:
    pdf = FIXTURES / "sample_cn.pdf"
    if not pdf.exists():
        pytest.skip("fixture 不存在")

    out = parse_file(pdf, max_bytes=MAX)

    assert "张三" in out
    assert "工作经历" in out          
    assert "工程师" in out            
    assert "⼯" not in out            


def test_parse_pdf_sentence_boundaries_intact() -> None:
    pdf = FIXTURES / "sample_cn.pdf"
    if not pdf.exists():
        pytest.skip("fixture 不存在")

    out = parse_file(pdf, max_bytes=MAX)

    assert "。" in out
    assert "，" in out


def test_parse_pdf_no_text_layer_raises(tmp_path: Path) -> None:
    pytest.importorskip("PIL.Image")
    from PIL import Image

    img = Image.new("RGB", (200, 100), "white")
    pdf_path = tmp_path / "scan.pdf"
    img.save(pdf_path, "PDF")

    with pytest.raises(ParseFailed) as exc:
        parse_file(pdf_path, max_bytes=MAX)

    assert "没有有效文本" in str(exc.value)


def test_parse_pdf_corrupt_raises(tmp_path: Path) -> None:
    p = tmp_path / "fake.pdf"
    p.write_text("this is not a pdf", encoding="utf-8")

    with pytest.raises(ParseFailed):
        parse_file(p, max_bytes=MAX)




def test_parse_docx_extracts_paragraphs() -> None:
    docx = FIXTURES / "sample_resume.docx"
    if not docx.exists():
        pytest.skip("fixture 不存在")

    out = parse_file(docx, max_bytes=MAX)

    assert "张三 - 后端开发工程师" in out
    assert "订单服务负责人" in out


def test_parse_docx_flattens_tables() -> None:
    docx = FIXTURES / "sample_resume.docx"
    if not docx.exists():
        pytest.skip("fixture 不存在")

    out = parse_file(docx, max_bytes=MAX)

    assert "技能 | 熟练度 | 使用年限" in out
    assert "Go | 精通 | 3 年" in out
    assert "MySQL | 熟练 | 5 年" in out


def test_parse_docx_keeps_empty_cell() -> None:
    docx = FIXTURES / "sample_resume.docx"
    if not docx.exists():
        pytest.skip("fixture 不存在")

    out = parse_file(docx, max_bytes=MAX)

    assert "Redis |  | 4 年" in out


def test_parse_docx_preserves_document_order() -> None:
    docx = FIXTURES / "sample_resume.docx"
    if not docx.exists():
        pytest.skip("fixture 不存在")

    out = parse_file(docx, max_bytes=MAX)

    assert out.index("技能 | 熟练度") < out.index("订单服务重构：拆成")


def test_parse_docx_corrupt_raises(tmp_path: Path) -> None:
    p = tmp_path / "fake.docx"
    p.write_text("this is not a docx", encoding="utf-8")

    with pytest.raises(ParseFailed):
        parse_file(p, max_bytes=MAX)
