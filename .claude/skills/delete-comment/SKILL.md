---
name: delete-comment
description: 审计并删除一个目录下的说明性注释。把注释分成 Tautology / Excuse / Stale / Decision Record 四类，删除前三类、把 Decision Record 迁入 ADR，为 Excuse 立本地缺陷记录，最后用 ratchet 校验。当用户要求清理注释、禁止注释、把注释搬进 ADR，或运行 /delete-comment 时使用。
---

# /delete-comment

把一个目录里的说明性注释清干净，并把「为什么」搬到能检索的地方。

这个仓库的约定（ADR-0003）：

- **源码里不写说明性注释**，理由进 `docs/decisions/`。
- **功能性指令不受限**：`/// <reference>`、`@ts-ignore`、`eslint-disable`、`noqa`、
  `type: ignore`、`pragma: no cover`、`fmt:`。它们参与构建，不是说明。
- **测试文件的注释同样删除**；用例意图靠用例名表达。
- **Python 注释用 `scripts/comment-audit/check_py.py` 校验**（ruff 未安装，不新增依赖）。
- **ratchet**：`eslint-comments-baseline.json` 记录每个文件允许残留的条数，只降不升。

## 参数

`/delete-comment [路径]`，默认 `src`。路径可以是 `backend/app`、`src/main` 等。

## 步骤

### 1. 先测量，别先删

```bash
node scripts/comment-audit/verify.mjs <路径>        # 注释条数 + 抽取器自检
node scripts/comment-audit/inventory.mjs            # 每条注释的 file:line
.venv/bin/python scripts/comment-audit/extract_py.py <python 路径>
```

把清单读一遍再动手。**不要跳过**：本仓库的注释里藏着 127 处指向不存在文档的引用
（`docs/01`–`docs/17`、`native/apple-speech/main.swift`）与多处与代码矛盾的描述。

### 2. 分类每条注释

| 类别 | 判据 | 处置 |
|---|---|---|
| Tautology | 复述代码本身（`// 返回数据库路径`） | 删 |
| Excuse | 用注释掩盖未完成/不正确的实现（`// 这里先这样`、描述了一个实际没生效的修复） | 删 + 立 issue |
| Stale | 引用已不存在的路径/文档/符号，或描述的行为已变 | 删 |
| Decision Record | 记录非显然的取舍、实测数据、被否决方案 | 迁 ADR 后删 |

**Excuse 要核实**：注释声称「已修复 X」，就去读代码确认 X 真的修好了。本仓库有过
「注释写着合并回调、代码却覆盖赋值」的真实案例（`docs/issues/0001`）。

### 3. Decision Record 按主题合并进 ADR

- 编号接 `docs/decisions/` 现有最大值。
- **按模块主题合并，不逐条建文件**（一个 ADR 可承接一个模块的全部取舍）。
- 保留实测数字、被否决方案与理由 —— ADR 的价值就在这些不可从代码推出的信息。
- 写完把 ADR 编号补进 `docs/decisions/README`（若有）与本次提交说明。

### 4. Excuse 类立本地缺陷记录

`mirrora` 无远端、无 issue tracker，缺陷写在 `docs/issues/NNNN-slug.md`：

- 含严重度、状态、`file:line` 证据、现象、影响、修复方向。
- 更新 `docs/issues/README.md` 的索引表。

### 5. 删除

```bash
node scripts/comment-audit/verify.mjs <路径>          # 先确认抽取器 0 problems
node scripts/comment-audit/strip.mjs <路径> --write   # dry-run 去掉 --write 先看条数
node scripts/comment-audit/strip_py.py <py路径> --write
node scripts/comment-audit/collapse.mjs               # catch {} 里的空块收成 catch {}
```

`strip.mjs` / `strip_py.py` 会保留功能性指令。Python 的 docstring 按整行删除
（按 col_offset 删会吃掉缩进，见工具头注释）。

### 6. 验证（缺一不可）

```bash
npm run typecheck
npm run build
npx eslint src
.venv/bin/python scripts/comment-audit/check_py.py
cd backend && ../.venv/bin/python -m pytest -q
```

四条全绿才算完成。`npx eslint` 的 `mirrora/no-comments` 必须 0 error。

### 7. 更新 ratchet 基线

清扫后残留（应当只有功能性指令或明确的遗留项）：

```bash
# TS/Vue：把基线改小到当前实际值，只降不升
# Python：把当前值写成新基线
.venv/bin/python scripts/comment-audit/check_py.py --update
```

### 8. 汇报

给出：删除条数、迁入的 ADR 列表、新立 issue 列表、剩余条数与原因、行数变化。

## 反模式

- ❌ 直接全删再补 ADR —— 会丢掉不可重建的实测数据。
- ❌ 用 `s/^ *\/\/.*$//` 之类正则批量删 —— 会误删字符串里的 `//`（`https://`）、
  破坏模板字符串与正则字面量。用 `strip.mjs` 的解析器。
- ❌ 删完不跑 pytest —— Python 删除最容易把「只有注释的块」删成空块。
- ❌ 把基线调大来让 lint 通过 —— 那就不是 ratchet 了。
