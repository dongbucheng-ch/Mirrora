from __future__ import annotations

import re
import unicodedata
from pathlib import Path

from ..core.errors import ParseFailed

# ============================================================
# 常量定义
# ============================================================

# 当前支持的文件格式。
# 后续新增格式时，需要同步增加对应的解析分支。
SUPPORTED_SUFFIXES: frozenset[str] = frozenset(
    {
        ".txt",
        ".md",
        ".pdf",
        ".docx",
    }
)


# ============================================================
# 核心入口
# ============================================================


def parse_file(path: Path, *, max_bytes: int) -> str:
    """解析文件并返回归一化后的纯文本。

    完整流程：
        1. 检查文件是否存在
        2. 检查文件格式是否支持
        3. 检查文件大小是否超过限制
        4. 根据文件格式选择对应的解析方法
        5. 对解析结果进行文本归一化
        6. 检查最终文本是否为空

    Args:
        path: 文件绝对路径。
        max_bytes: 文件最大允许字节数。

    Returns:
        归一化后的纯文本，段落之间使用两个换行符分隔。

    Raises:
        ParseFailed: 文件不存在、格式不支持、超出大小限制
                     或解析失败、解析结果为空。
    """

    # 1. 检查文件是否存在
    if not path.exists() or not path.is_file():
        raise ParseFailed(f"文件不存在或不是普通文件: {path}")

    # 2. 检查文件格式
    suffix = path.suffix.lower()

    if not suffix in SUPPORTED_SUFFIXES:
        raise ParseFailed(f"不支持的文件格式: {suffix}")

    # 3. 检查文件大小
    if max_bytes < 0:
        raise ValueError("max_bytes 不能小于 0")

    if path.stat().st_size > max_bytes:
        raise ParseFailed(f"文件超过大小限制: {path.stat().st_size} > {max_bytes}")

    # 4. 根据文件格式选择解析方法
    try:
        if suffix in {".txt", ".md"}:
            text = _read_text(path)

        elif suffix == ".pdf":
            text = _read_pdf(path)

        elif suffix == ".docx":
            text = _read_docx(path)

        else:
            # 防止 SUPPORTED_SUFFIXES 与解析分支不一致
            raise ParseFailed(f"尚未实现该格式的解析: {suffix}")

    except ParseFailed:
        raise

    except Exception as exc:
        raise ParseFailed(f"文件解析失败: {path.name}") from exc

    # 5. 统一归一化文本
    text = _normalize(text)

    # 6. 检查解析结果
    # 这里不能直接返回空字符串，因为空文本可能意味着解析失败。
    if not text:
        raise ParseFailed(f"文件解析后没有有效文本: {path.name}")

    return text


# ============================================================
# 文件格式解析
# ============================================================


def _read_text(path: Path) -> str:
    """读取 TXT / MD 文件。

    编码策略：
        1. 优先使用 UTF-8
        2. UTF-8 解码失败时，回退到 GBK
        3. GBK 也失败时，抛出异常，由 parse_file 统一处理
    """

    try:
        return path.read_text(encoding="utf-8")

    except UnicodeDecodeError:
        # 国内部分简历和历史文档可能使用 GBK 编码
        try:
            return path.read_text(encoding="gbk")

        except UnicodeDecodeError as exc:
            raise ParseFailed(f"无法识别文件编码: {path.name}") from exc


def _read_pdf(path: Path) -> str:
    """用 pdfplumber 抽取 PDF 文本层。

    设计要点：
        1. 只抽文字层，不做 OCR —— 扫描件没有文字层，走「解析结果为空」分支。
           这是产品决策（docs/07 验收 B3）：明确失败 > 猜测性成功。
        2. 页与页之间用两个换行分隔，让 chunker 把它们当作段落边界，
           避免一个 chunk 横跨两页的开头和结尾。
        3. pdfplumber 抽不出的页（纯图）返回 None，跳过但不报错 ——
           只要整份文档还有一页有文字，就算解析成功。
    """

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
                    # 单页解析失败（异常字体/损坏对象）不影响其它页
                    page_text = None

                if page_text:
                    pages.append(page_text)

    except ParseFailed:
        raise

    except Exception as exc:
        # 加密、损坏、非 PDF（改后缀）都会到这里
        raise ParseFailed(f"PDF 解析失败: {path.name}") from exc

    # 没有一页抽到文字 → 交给上层报「无有效文本」
    # 典型原因：扫描件、纯图片 PDF、加密后只渲染不提取
    return "\n\n".join(pages)


def _read_docx(path: Path) -> str:
    """用 python-docx 抽取 DOCX 的段落与表格。

    设计要点：
        1. **表格必须单独遍历**。python-docx 的 document.paragraphs
           不包含表格里的文字，而简历的经历/技能几乎都是表格 —
           只读 paragraphs 会大面积丢内容。
        2. 表格按「每行一行、单元格用 " | " 分隔」摊平成文本，
           既是人能读的形式，也让 jieba 能正常分词。
        3. 顺序问题：python-docx 只提供 document.element.body 的
           原始 XML 顺序，paragraphs 和 tables 是两个独立列表，
           各自拼接会打乱原文顺序。这里按 body 的 child 顺序遍历，
           保证「段落 → 表格 → 段落」的原始排版不丢。

    Args:
        path: DOCX 文件绝对路径。

    Returns:
        段落之间用两个换行分隔的纯文本。
    """

    try:
        from docx import Document
        from docx.table import Table
        from docx.text.paragraph import Paragraph
    except ImportError as exc:  # pragma: no cover - 依赖缺失属于环境问题
        raise ParseFailed("缺少 python-docx，无法解析 DOCX") from exc

    try:
        document = Document(str(path))
    except Exception as exc:
        # 加密、损坏、非法 zip 都会到这里
        raise ParseFailed(f"DOCX 解析失败: {path.name}") from exc

    blocks: list[str] = []

    # 按 body 的原始顺序遍历，避免 paragraphs 与 tables 分别拼接后错序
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
    """把表格摊平成文本：每行一行，单元格之间用 " | " 分隔。

    空单元格保留空位（"a |  | c"），因为「这一列是空的」本身
    是有信息量的 —— 简历里常见「技能 | 熟练度 | 」
    """
    rows: list[str] = []

    for row in table.rows:
        cells = [(cell.text or "").strip() for cell in row.cells]
        # 整行都空的跳过，避免大量空行撑大 char_count
        if not any(cells):
            continue
        rows.append(" | ".join(cells))

    return "\n".join(rows)


# ============================================================
# 文本处理工具
# ============================================================


# 需要折叠的码位区间：(下界, 上界)
#
# 为什么不是简单地 unicodedata.normalize("NFKC", text)：
#   NFKC 会把全角标点一起折成半角（！→! ？→? ；→; ，→, ），
#   而 chunker._SENTENCE_END 依赖全角句末标点做句子切分。
#   实测：全文本 NFKC 后「第一句；第二句」不再被切成两句，
#   所有 chunk 退化成整段，检索粒度直接失效。
#
# 所以只折叠「字符本身有标准写法、且不影响断句」的三类：
#   U+2E80–U+2EFF  CJK 部首补充
#   U+2F00–U+2FDF  康熙部首（PDF 文字层最常见的问题来源）
#   U+F900–U+FAFF  CJK 兼容汉字
#
# 额外折叠全角字母数字（U+FF10–FF19 / FF21–FF3A / FF41–FF5A）：
#   "ＱＰＳ" → "QPS"，"２０２２" → "2022"，
#   否则 jieba 的英文/数字规则 [a-z0-9+#._-]+ 匹配不到，词表里
#   的 QPS / 2022 永远命中不了。全角字母数字不参与断句，安全。
_FOLD_RANGES: tuple[tuple[int, int], ...] = (
    (0x2E80, 0x2EFF),  # CJK 部首补充
    (0x2F00, 0x2FDF),  # 康熙部首
    (0xF900, 0xFAFF),  # CJK 兼容汉字
    (0xFF10, 0xFF19),  # 全角数字 ０-９
    (0xFF21, 0xFF3A),  # 全角大写 Ａ-Ｚ
    (0xFF41, 0xFF5A),  # 全角小写 ａ-ｚ
)


def _fold_compat_chars(text: str) -> str:
    """把兼容区字符折叠成标准写法，但保留全角标点不动。

    逐字符判断而不是整串 NFKC —— 整串 NFKC 会连带把 ！？；， 也折成
    半角，破坏 chunker 的句子边界识别（见 _FOLD_RANGES 上方说明）。

    只对落在 _FOLD_RANGES 里的字符做 NFKC，其余字符原样保留。
    折叠后若变成多字符（极少数兼容字符），保守起见保留原字符。
    """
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
    """归一化文本格式。

    处理规则：
        0. **兼容字符折叠** —— 康熙部首 / 兼容汉字 / 全角字母数字 → 标准写法
        1. 将 Windows 和旧式 Mac 换行符统一转换为 \\n
        2. 删除每行末尾的空格和制表符
        3. 将连续三个及以上换行符压缩为两个
        4. 删除整个文本首尾的空白

    为什么第 0 步必不可少：
        PDF 的文字层常用「康熙部首」区（U+2F00–U+2FDF）字符代替
        常规汉字，例如用 U+2F2F「⼯」代替 U+5DE5「工」。
        两者肉眼看不出差别，但对 jieba 是不同字符：
            含部首 → ['开发', '⼯', '程师']
            折叠后 → ['开发', '工程师']
        后果是词表里的「工程师」永远命中不了，检索召回直接归零。

    为什么不全文本 NFKC：
        会把 ！？；， 折成半角，chunker 的句子切分失效。
        详见 _FOLD_RANGES 上方说明。

    注意：
        保留行首缩进，避免破坏 Markdown 代码块等内容。
    """

    # 0. 兼容字符折叠：部首/兼容汉字/全角字母数字 → 标准写法
    text = _fold_compat_chars(text)

    # 1. 统一换行符
    text = text.replace("\r\n", "\n").replace("\r", "\n")

    # 2. 删除每行末尾的空白字符
    lines = [line.rstrip() for line in text.split("\n")]

    # 3. 重新组合文本
    text = "\n".join(lines)

    # 4. 连续空行压缩为一个空行
    text = re.sub(r"\n{3,}", "\n\n", text)

    # 5. 去掉首尾的空行，但保留首行自身的缩进
    #    不能用 text.strip() —— 那会把 "  缩进" 变成 "缩进"，
    #    破坏 Markdown 代码块和列表的层级。
    lines = text.split("\n")

    while lines and not lines[0].strip():
        lines.pop(0)
    while lines and not lines[-1].strip():
        lines.pop()

    return "\n".join(lines)
