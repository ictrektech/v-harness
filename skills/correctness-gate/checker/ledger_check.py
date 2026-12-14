#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""逐数对账（台账对账）：交付物里的事实必须全部能在素材中找到。

用法：
  python checker/ledger_check.py <交付物> <素材1> [素材2 ...] [--strict] [--json]

比对内容（只比对正文；【起草说明】及其后内容可选剥离，默认按 --body-only）：
  数字：阿拉伯数字/带量词汉字数字/百分比/分数；千分位、全半角、空格归一化；
        "三百二十万"=3200000，"1.2万"=12000，"3～5万元"与"3万～5万元"等价；
  日期：2026年10月16日 / 2026-10-16（虚位 0 不计）；月份 2026年10月；
  时刻：9:30；发文字号：某政〔2026〕12号；书名号/引号整体比对。
不参与比对：文档占位符【待补…】【待核实…】、行首结构序号（一、/（一）/1. 等）；
疑似序数/概数（如"一是""一个""数十家"以外的单字数字）列为 uncertain 请人工判断。

退出码：0 通过（无新增事实）；1 --strict 且存在"交付物有、素材没有"的事实（阻断交付）；
        2 输入错误（文件不存在/无法读取）。
仅依赖 Python 3.10+ 标准库，可离线运行。
"""
from __future__ import annotations

import argparse
import json
import re
import sys
import zipfile
import xml.etree.ElementTree as ET
from collections import Counter
from dataclasses import dataclass, field
from decimal import Decimal, InvalidOperation
from pathlib import Path
from typing import Dict, List, Optional, Sequence, Tuple

# ---------------------------------------------------------------------------
#  文本读取
# ---------------------------------------------------------------------------

_W_TAG = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"


def load_text(path: Path) -> str:
    if path.suffix.lower() == ".docx":
        paras: List[str] = []
        with zipfile.ZipFile(path) as zf:
            for name in zf.namelist():
                if name == "word/document.xml" or re.match(r"word/(header|footer)\d*\.xml$", name):
                    root = ET.fromstring(zf.read(name))
                    for p in root.iter(_W_TAG + "p"):
                        text = "".join(t.text or "" for t in p.iter(_W_TAG + "t"))
                        if text.strip():
                            paras.append(text)
        return "\n".join(paras)
    return path.read_text(encoding="utf-8")


# ---------------------------------------------------------------------------
#  归一化
# ---------------------------------------------------------------------------

_FW_DIGITS = str.maketrans("０１２３４５６７８９％：～", "0123456789%:~")

PLACEHOLDER_RE = re.compile(r"【(?:待补|待核实)(?:[：:][^】\n]*)?】")
DRAFT_NOTE_RE = re.compile(r"^\s*【起草说明】.*$")

DOCNO_RE = re.compile(
    r"[\u4e00-\u9fa5]{1,6}[〔\[]\s*(\d{4})\s*[〕\]]\s*(\d{1,6})\s*号")
DATE_ISO_RE = re.compile(r"(?<!\d)(\d{4})-(\d{1,2})-(\d{1,2})(?!\d)")
DATE_CN_RE = re.compile(r"(\d{4})\s*年\s*(\d{1,2})\s*月(?:\s*(\d{1,2})\s*日)?")
TIME_RE = re.compile(r"(?<![\d.])(\d{1,2})[:：](\d{2})(?![\d])")
PERCENT_CN_RE = re.compile(r"百分之([零〇一二三四五六七八九十百千万两]+)")
FRACTION_CN_RE = re.compile(r"([零〇一二三四五六七八九十百千万两]+)分之([零〇一二三四五六七八九十百千万两]+)")
CN_NUM_RE = re.compile(
    r"(?<![零〇一二三四五六七八九十百千万亿两])"
    r"(?=[零〇一二三四五六七八九十百千万亿两]*(?:[零〇一二三四五六七八九两]|十))"
    r"([零〇一二三四五六七八九十百千万亿两]+(?:点[零〇一二三四五六七八九]+[万亿]?)?)"
    r"(?![零〇一二三四五六七八九十百千万亿两])")
ARABIC_RE = re.compile(
    r"(?<![\d.,])(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)([万亿])?(?![a-zA-Z\d])")
RANGE_RE = re.compile(
    r"(\d+(?:\.\d+)?)\s*([～~〜至到])\s*(\d+(?:\.\d+)?)([万亿])")
LINE_NO_RE = re.compile(
    r"^(\s*(?:#{1,6}\s*)?)([一二三四五六七八九十]+、|（[一二三四五六七八九十]+）|\(?[一二三四五六七八九十]+\)|（\d+）|\d+[.、)）])",
    re.MULTILINE)
TITLE_RE = re.compile(r"《[^《》\n]{1,200}》")
QUOTE_RE = re.compile(r"“[^“”\n]{1,200}”|‘[^‘’\n]{1,200}’|\"[^\"\n]{1,200}\"")

_CN_DIGITS = {
    "零": 0, "〇": 0, "一": 1, "二": 2, "两": 2, "三": 3, "四": 4,
    "五": 5, "六": 6, "七": 7, "八": 8, "九": 9,
}
_CN_UNITS = {"十": 10, "百": 100, "千": 1000}
_CN_BIG = {"万": 10_000, "亿": 100_000_000}
UNIT_FOLLOW_CHARS = set("个家次年月日人项条件台套元万亿份批期遍届名位余多")


def _cn_to_decimal(text: str) -> Optional[Decimal]:
    """汉字数字转 Decimal（支持 十百千万亿 与 点 小数）。"""
    if not text:
        return None
    if "点" in text:
        int_part, frac_part = text.split("点", 1)
        int_val = _cn_to_decimal(int_part) if int_part else Decimal(0)
        if int_val is None:
            return None
        mult = Decimal(1)
        if frac_part.endswith("亿"):
            mult = Decimal(100_000_000)
            frac_part = frac_part[:-1]
        elif frac_part.endswith("万"):
            mult = Decimal(10_000)
            frac_part = frac_part[:-1]
        frac_digits = "".join(str(_CN_DIGITS.get(ch, "")) for ch in frac_part)
        if not frac_digits:
            return int_val * mult
        try:
            return (int_val + Decimal("0." + frac_digits)) * mult
        except InvalidOperation:
            return None
    total = Decimal(0)
    section = Decimal(0)
    number = 0
    for ch in text:
        if ch in _CN_DIGITS:
            number = _CN_DIGITS[ch]
        elif ch in _CN_UNITS:
            section += Decimal(number or 1) * _CN_UNITS[ch]
            number = 0
        elif ch in _CN_BIG:
            section += Decimal(number)
            total = (total + section) * _CN_BIG[ch] if ch == "亿" else total + section * _CN_BIG[ch]
            section = Decimal(0)
            number = 0
        else:
            return None
    return total + section + Decimal(number)


def _norm_dec(value: Decimal) -> str:
    value = value.normalize()
    if value == value.to_integral_value():
        return str(int(value))
    return format(value, "f").rstrip("0").rstrip(".")


@dataclass
class Facts:
    items: List[Tuple[str, str, str]] = field(default_factory=list)  # (kind, value, excerpt)
    uncertain: List[str] = field(default_factory=list)
    placeholders: int = 0

    def keyed(self) -> Counter:
        return Counter((k, v) for k, v, _ in self.items)


def extract_facts(raw_text: str, body_only: bool = True) -> Facts:
    """从文本中提取待比对事实集合。"""
    facts = Facts()
    text = raw_text.translate(_FW_DIGITS)
    if body_only:
        lines = []
        for line in text.splitlines():
            if "【起草说明】" in line:
                break
            lines.append(line)
        text = "\n".join(lines)
    facts.placeholders = len(PLACEHOLDER_RE.findall(text))
    text = PLACEHOLDER_RE.sub(" ", text)
    text = LINE_NO_RE.sub(lambda m: m.group(1) + " ", text)

    def take(kind: str, value: str, start: int, end: int) -> None:
        excerpt = text[max(0, start - 8):min(len(text), end + 8)].replace("\n", " ")
        facts.items.append((kind, value, excerpt))

    # 1. 发文字号（先抽并遮蔽）
    def mask_docno(m: re.Match) -> str:
        take("docno", f"{m.group(1)}-{m.group(2)}", m.start(), m.end())
        return " " * (m.end() - m.start())
    text = DOCNO_RE.sub(mask_docno, text)

    # 2. 日期/月份/时刻
    def mask_date(m: re.Match) -> str:
        y, mo, d = int(m.group(1)), int(m.group(2)), int(m.group(3))
        take("date", f"{y:04d}-{mo:02d}-{d:02d}", m.start(), m.end())
        return " " * (m.end() - m.start())
    text = DATE_ISO_RE.sub(mask_date, text)

    def mask_cn_date(m: re.Match) -> str:
        y, mo, d = int(m.group(1)), int(m.group(2)), m.group(3)
        if d:
            take("date", f"{y:04d}-{mo:02d}-{int(d):02d}", m.start(), m.end())
        else:
            take("month", f"{y:04d}-{mo:02d}", m.start(), m.end())
        return " " * (m.end() - m.start())
    text = DATE_CN_RE.sub(mask_cn_date, text)

    def mask_time(m: re.Match) -> str:
        take("time", f"{int(m.group(1))}:{m.group(2)}", m.start(), m.end())
        return " " * (m.end() - m.start())
    text = TIME_RE.sub(mask_time, text)

    # 3. 区间单位补全（"3～5万元" -> "3万～5万"）
    text = RANGE_RE.sub(lambda m: f"{m.group(1)}{m.group(4)}{m.group(2)}{m.group(3)}{m.group(4)}", text)

    # 4. 百分之X / X分之Y
    def mask_pct_cn(m: re.Match) -> str:
        val = _cn_to_decimal(m.group(1))
        if val is not None:
            take("pct", _norm_dec(val), m.start(), m.end())
        return " " * (m.end() - m.start())
    text = PERCENT_CN_RE.sub(mask_pct_cn, text)

    def mask_fraction(m: re.Match) -> str:
        a = _cn_to_decimal(m.group(1))
        b = _cn_to_decimal(m.group(2))
        if a is not None and b is not None and b != 0:
            take("num", _norm_dec(a / b), m.start(), m.end())
        return " " * (m.end() - m.start())
    text = FRACTION_CN_RE.sub(mask_fraction, text)

    # 5. 汉字数字（含万/亿/点）
    def mask_cn_num(m: re.Match) -> str:
        token = m.group(1)
        val = _cn_to_decimal(token)
        if val is None:
            return token
        nxt = text[m.end():m.end() + 1]
        has_big = any(ch in token for ch in "万亿")
        if not has_big and val <= 10 and nxt not in UNIT_FOLLOW_CHARS:
            facts.uncertain.append(f"「{m.group(0)}」（疑似序数/概数）")
            return " " * len(token)
        take("num", _norm_dec(val), m.start(), m.end())
        return " " * len(token)
    text = CN_NUM_RE.sub(mask_cn_num, text)

    # 6. 阿拉伯数字（含万/亿、百分比）
    def mask_arabic(m: re.Match) -> str:
        core = m.group(1).replace(",", "")
        mult = m.group(2) or ""
        nxt = text[m.end():m.end() + 1]
        if nxt == "%":
            return m.group(0)  # 由下面的百分比提取器处理
        try:
            val = Decimal(core)
        except InvalidOperation:
            return m.group(0)
        if mult == "万":
            val *= Decimal(10_000)
        elif mult == "亿":
            val *= Decimal(100_000_000)
        take("num", _norm_dec(val), m.start(), m.end())
        return " " * (m.end() - m.start())
    text = ARABIC_RE.sub(mask_arabic, text)

    PCT_ARABIC_RE = re.compile(r"(\d+(?:\.\d+)?)\s*%")
    for m in PCT_ARABIC_RE.finditer(text):
        try:
            take("pct", _norm_dec(Decimal(m.group(1))), m.start(), m.end())
        except InvalidOperation:
            pass

    # 7. 书名号/引号整体比对
    for m in TITLE_RE.finditer(text):
        take("title", m.group(0)[1:-1], m.start(), m.end())
    for m in QUOTE_RE.finditer(text):
        take("quote", m.group(0)[1:-1], m.start(), m.end())

    return facts


@dataclass
class Result:
    artifact: str
    sources: List[str]
    added: List[Tuple[str, str, str]]      # 产物有、素材没有（阻断项）
    missing: List[Tuple[str, str, str]]    # 素材有、产物没有（信息项）
    uncertain: List[str]
    checked: int = 0                       # 交付物中参与对账的事实条数（不含占位）
    pending: int = 0                       # 交付物中的占位标记数（【待补】/【待核实】）

    def summary_text(self) -> str:
        lines = [
            "=== 逐数对账 ===",
            f"交付物：{self.artifact}",
            f"素材：{'、'.join(self.sources)}",
            f"对账 {self.checked} 项 / 待补 {self.pending} 项 / 存疑 {len(self.uncertain)} 项"
            f"（产物新增 {len(self.added)} 项 / 素材未采用 {len(self.missing)} 项）",
        ]
        if self.added:
            lines.append("【不通过】交付物存在素材中没有的事实（阻断交付）：")
            for kind, value, excerpt in self.added:
                lines.append(f"  - [{kind}] {value}  上下文：{excerpt}")
        else:
            lines.append("【通过】交付物中的所有数字/日期/文号/引语均能在素材中找到。")
        if self.missing:
            lines.append("素材中未被采用的事实（请确认是否遗漏关键数据）：")
            for kind, value, excerpt in self.missing[:50]:
                lines.append(f"  - [{kind}] {value}  上下文：{excerpt}")
        if self.uncertain:
            lines.append("存疑项（疑似序数/概数，请人工判断）：")
            for item in self.uncertain[:50]:
                lines.append(f"  - {item}")
        return "\n".join(lines)

    def to_dict(self) -> dict:
        return {
            "artifact": self.artifact,
            "sources": self.sources,
            "passed": not self.added,
            "counts": {
                "checked": self.checked,
                "pending": self.pending,
                "uncertain": len(self.uncertain),
            },
            "added": [{"kind": k, "value": v, "excerpt": e} for k, v, e in self.added],
            "missing": [{"kind": k, "value": v, "excerpt": e} for k, v, e in self.missing],
            "uncertain": self.uncertain,
        }


def reconcile(artifact: Facts, sources: Facts) -> Result:
    art_counter = artifact.keyed()
    src_counter = sources.keyed()
    added_pairs = art_counter - src_counter
    missing_pairs = src_counter - art_counter

    def list_pairs(pairs: Counter, items: List[Tuple[str, str, str]]) -> List[Tuple[str, str, str]]:
        out: List[Tuple[str, str, str]] = []
        seen: Dict[Tuple[str, str], int] = {}
        for kind, value, excerpt in items:
            key = (kind, value)
            need = pairs.get(key, 0)
            if need > seen.get(key, 0):
                out.append((kind, value, excerpt))
                seen[key] = seen.get(key, 0) + 1
        return out

    return Result(
        artifact="", sources=[],
        added=list_pairs(added_pairs, artifact.items),
        missing=list_pairs(missing_pairs, sources.items),
        uncertain=artifact.uncertain,
        checked=len(artifact.items),
        pending=artifact.placeholders,
    )


def main(argv: Optional[Sequence[str]] = None) -> int:
    ap = argparse.ArgumentParser(description="逐数对账：交付物事实必须来自素材")
    ap.add_argument("artifact", help="交付物文件（.md/.txt/.docx）")
    ap.add_argument("sources", nargs="+", help="素材文件（一个或多个）")
    ap.add_argument("--strict", action="store_true", help="存在产物新增事实时退出码 1")
    ap.add_argument("--json", action="store_true", help="输出 JSON")
    ap.add_argument("--full", action="store_true", help="比对全文（默认剔除【起草说明】及其后内容）")
    args = ap.parse_args(argv)

    art_path = Path(args.artifact)
    if not art_path.is_file():
        print(f"输入错误：交付物不存在 {art_path}", file=sys.stderr)
        return 2
    try:
        art_facts = extract_facts(load_text(art_path), body_only=not args.full)
    except Exception as exc:  # noqa: BLE001 - 读取失败统一报错退出 2
        print(f"输入错误：无法读取 {art_path}：{exc}", file=sys.stderr)
        return 2

    src_facts_acc = Facts()
    src_paths: List[Path] = []
    for src in args.sources:
        p = Path(src)
        if not p.is_file():
            print(f"输入错误：素材不存在 {p}", file=sys.stderr)
            return 2
        try:
            f = extract_facts(load_text(p), body_only=True)
        except Exception as exc:  # noqa: BLE001 - 读取失败统一报错退出 2
            print(f"输入错误：无法读取 {p}：{exc}", file=sys.stderr)
            return 2
        src_facts_acc.items.extend(f.items)
        src_paths.append(p)

    result = reconcile(art_facts, src_facts_acc)
    result.artifact = str(art_path)
    result.sources = [str(p) for p in src_paths]

    if args.json:
        print(json.dumps(result.to_dict(), ensure_ascii=False, indent=2))
    else:
        print(result.summary_text())
    if args.strict and result.added:
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
