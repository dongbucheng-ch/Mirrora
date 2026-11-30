"""parser 单测。

全部用 tmp_path 造临时文件，不碰真实用户数据。
PDF 用 tests/fixtures/sample_cn.pdf（cupsfilter 生成，文字层含康熙部首）。
"""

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

MAX = 1024 * 1024  # 1 MB，测试用的小上限

FIXTURES = Path(__file__).parent / "fixtures"


@pytest.fixture()
def tmp_text(tmp_path: Path):
    """造一个 txt 文件并返回路径。"""

    def _make(content: str, name: str = "a.txt", encoding: str = "utf-8") -> Path:
        p = tmp_path / name
        p.write_bytes(content.encode(encoding))
        return p

    return _make


# ---------------- 成功路径 ----------------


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
    """国内简历常见 GBK 编码，必须能读。"""
    p = tmp_path / "gbk.txt"
    p.write_bytes("张三的简历".encode("gbk"))
    out = parse_file(p, max_bytes=MAX)
    assert "张三" in out


# ---------------- 失败路径 ----------------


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
    """空文件必须报错，不能返回空字符串。

    返回空字符串会让下游切出 0 个 chunk，
    看起来像"文件是空的"，而实际可能是"PDF 没有文字层"。
    """
    p = tmp_path / "empty.txt"
    p.write_text("", encoding="utf-8")
    with pytest.raises(ParseFailed):
        parse_file(p, max_bytes=MAX)


def test_whitespace_only_raises(tmp_path: Path) -> None:
    p = tmp_path / "blank.txt"
    p.write_text("   \n\n   \t  \n", encoding="utf-8")
    with pytest.raises(ParseFailed):
        parse_file(p, max_bytes=MAX)


# ---------------- 归一化 ----------------


def test_normalize_crlf() -> None:
    assert _normalize("a\r\nb\rc") == "a\nb\nc"


def test_normalize_collapses_blank_lines() -> None:
    assert _normalize("a\n\n\n\n\nb") == "a\n\nb"


def test_normalize_strips_trailing_spaces() -> None:
    assert _normalize("a   \nb  ") == "a\nb"


def test_normalize_keeps_leading_indent() -> None:
    """行首缩进要保留（代码块、列表）。"""
    assert _normalize("  缩进") == "  缩进"


def test_supported_suffixes_listed() -> None:
    assert ".pdf" in SUPPORTED_SUFFIXES
    assert ".md" in SUPPORTED_SUFFIXES
    assert ".docx" in SUPPORTED_SUFFIXES


# ---------------- 兼容字符折叠（康熙部首 / 全角字母数字） ----------------
#
# 为什么这组测试存在：
#   PDF 文字层常把「工」写成康熙部首「⼯」(U+2F2F)，两者肉眼无差，
#   但 jieba 会切成不同的词 —— 词表里的「工程师」永远命中不了。
#   实测见 tests/test_parser.py 里 CHANGELOG 或 docs/05 的说明。


def test_fold_kangxi_radicals() -> None:
    """康熙部首必须折叠成标准汉字。"""
    assert _fold_compat_chars("⼯程师") == "工程师"
    assert _fold_compat_chars("⼯作经历") == "工作经历"
    assert _fold_compat_chars("负责⼈") == "负责人"
    assert _fold_compat_chars("核⼼") == "核心"


def test_fold_fullwidth_alnum() -> None:
    """全角字母数字必须折成半角，否则 jieba 的英文/数字规则匹配不到。"""
    assert _fold_compat_chars("２０２２") == "2022"
    assert _fold_compat_chars("ＱＰＳ") == "QPS"
    assert _fold_compat_chars("ａｂｃ") == "abc"


def test_fold_keeps_fullwidth_punctuation() -> None:
    """全角标点必须原样保留 —— chunker 靠它做句子切分。

    这是本模块最容易被改坏的地方：直接换 unicodedata.normalize("NFKC", text)
    会让 ！？；， 全部变半角，chunker._SENTENCE_END 再也匹配不到，
    所有 chunk 退化成整段。改动此处务必先跑 test_chunker 的切分测试。
    """
    puncts = "。！？；，：（）【】、"
    assert _fold_compat_chars(puncts) == puncts


def test_fold_preserves_normal_chinese() -> None:
    """正常汉字不能被改动。"""
    text = "订单服务重构结果良好"
    assert _fold_compat_chars(text) == text


def test_fold_preserves_ascii() -> None:
    text = "Redis P99 800ms -> 120ms"
    assert _fold_compat_chars(text) == text


def test_normalize_folds_radicals() -> None:
    """_normalize 是 parse_file 的出口，折叠必须在那生效。"""
    out = _normalize("后端开发⼯程师")
    assert out == "后端开发工程师"
    assert "⼯" not in out


def test_normalize_keeps_sentence_boundaries() -> None:
    """折叠后 chunker 仍能按句切分 —— 回归保护。"""
    from app.ingest.chunker import _split_sentences

    text = _normalize("第一句。第二句！第三句？")
    assert _split_sentences(text) == ["第一句。", "第二句！", "第三句？"]


# ---------------- PDF 解析 ----------------


def test_parse_pdf_extracts_text() -> None:
    """真实 PDF 能抽出文本，且康熙部首已折叠。"""
    pdf = FIXTURES / "sample_cn.pdf"
    if not pdf.exists():
        pytest.skip("fixture 不存在")

    out = parse_file(pdf, max_bytes=MAX)

    assert "张三" in out
    assert "工作经历" in out          # 折叠后
    assert "工程师" in out            # 「⼯程师」被折叠
    assert "⼯" not in out            # 部首不能残留


def test_parse_pdf_sentence_boundaries_intact() -> None:
    """PDF 解析出的文本，全角标点必须完整保留。"""
    pdf = FIXTURES / "sample_cn.pdf"
    if not pdf.exists():
        pytest.skip("fixture 不存在")

    out = parse_file(pdf, max_bytes=MAX)

    assert "。" in out
    assert "，" in out


def test_parse_pdf_no_text_layer_raises(tmp_path: Path) -> None:
    """无文字层 PDF（扫描件）必须报 ParseFailed，不能返回空串。

    docs/07 验收 B3 要求：明确失败 + 提示"读不出文字"，
    而不是悄悄入库 0 个 chunk。
    """
    pytest.importorskip("PIL.Image")
    from PIL import Image

    # 造一个只有图片、没有文字层的 PDF
    img = Image.new("RGB", (200, 100), "white")
    pdf_path = tmp_path / "scan.pdf"
    img.save(pdf_path, "PDF")

    with pytest.raises(ParseFailed) as exc:
        parse_file(pdf_path, max_bytes=MAX)

    assert "没有有效文本" in str(exc.value)


def test_parse_pdf_corrupt_raises(tmp_path: Path) -> None:
    """损坏的 PDF（改了后缀的文本）必须报 ParseFailed。"""
    p = tmp_path / "fake.pdf"
    p.write_text("this is not a pdf", encoding="utf-8")

    with pytest.raises(ParseFailed):
        parse_file(p, max_bytes=MAX)


# ---------------- DOCX 解析 ----------------


def test_parse_docx_extracts_paragraphs() -> None:
    """段落要抽出来，段落之间是空行边界。"""
    docx = FIXTURES / "sample_resume.docx"
    if not docx.exists():
        pytest.skip("fixture 不存在")

    out = parse_file(docx, max_bytes=MAX)

    assert "张三 - 后端开发工程师" in out
    assert "订单服务负责人" in out


def test_parse_docx_flattens_tables() -> None:
    """表格必须摊平 —— python-docx 的 paragraphs 不含表格文字。

    简历的经历/技能几乎都是表格，只读 paragraphs 会大面积丢内容。
    """
    docx = FIXTURES / "sample_resume.docx"
    if not docx.exists():
        pytest.skip("fixture 不存在")

    out = parse_file(docx, max_bytes=MAX)

    assert "技能 | 熟练度 | 使用年限" in out
    assert "Go | 精通 | 3 年" in out
    assert "MySQL | 熟练 | 5 年" in out


def test_parse_docx_keeps_empty_cell() -> None:
    """空单元格保留空位 —— "这一列是空的"本身有信息量。"""
    docx = FIXTURES / "sample_resume.docx"
    if not docx.exists():
        pytest.skip("fixture 不存在")

    out = parse_file(docx, max_bytes=MAX)

    assert "Redis |  | 4 年" in out


def test_parse_docx_preserves_document_order() -> None:
    """段落与表格的原始顺序不能被打乱。

    python-docx 的 document.paragraphs 与 document.tables 是两个
    独立列表，分别拼接会让「表格 → 后续段落」的排版顺序错乱。
    实现按 body 的 child 顺序遍历，本测试守住这一点。
    """
    docx = FIXTURES / "sample_resume.docx"
    if not docx.exists():
        pytest.skip("fixture 不存在")

    out = parse_file(docx, max_bytes=MAX)

    # 技能表在「项目经历」段落之前
    assert out.index("技能 | 熟练度") < out.index("订单服务重构：拆成")


def test_parse_docx_corrupt_raises(tmp_path: Path) -> None:
    """损坏的 DOCX（改了后缀的文本）必须报 ParseFailed。"""
    p = tmp_path / "fake.docx"
    p.write_text("this is not a docx", encoding="utf-8")

    with pytest.raises(ParseFailed):
        parse_file(p, max_bytes=MAX)
