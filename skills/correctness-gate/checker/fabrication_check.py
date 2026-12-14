#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""防编造事前机检（词表级，零网络，仅标准库）。

词表与规则模式改编自 linhut/gongwen-skill（MIT License，Copyright (c) 2026 Jose AI）：
https://github.com/linhut/gongwen-skill 的 engine/fabrication_check.py。
本文件保持自包含（不依赖该仓库引擎），并对检出语义做了收紧：有 P1 检出时退出码 1。

检出项：
  FAB-DOC-001    疑似发文字号（高置信 P1）——文号不得凭记忆填写
  FAB-DATA-001   无出处精确数据（中置信 P1）——金额/百分比/规模数字缺出处标注
  FAB-PERSON-001 疑似人物+职务+讲话行为（中置信 P1）——人事信息须来源明确
  FAB-OUT-001    过度承诺/绝对化表述（中置信 P2）

与 ledger_check.py 分工：本脚本是不依赖素材的事前拦截；ledger_check.py 是与素材对账的事后机检。

用法：
  python checker/fabrication_check.py <稿件.md|txt|docx> [--json] [--allow <放行词文件>]
退出码：0 无 P1；1 存在 P1（阻断交付前须处理）；2 输入无法读取。
"""
from __future__ import annotations

import argparse
import json
import re
import sys
import zipfile
import xml.etree.ElementTree as ET
from dataclasses import dataclass, field
from pathlib import Path
from typing import Iterable, List, Optional, Sequence

# ---------------------------------------------------------------------------
#  规则模式（词表与模式来自 linhut/gongwen-skill，MIT）
# ---------------------------------------------------------------------------

_DOC_NO_RE = re.compile(r"[\u4e00-\u9fa5]{1,6}[〔\[]\s*\d{4}\s*[〕\]]\s*\d{1,6}\s*号")

_DATA_RE = re.compile(r"\d+(?:\.\d+)?(?:%|％|亿元|万元|亿|万)(?!年)")
_DATA_ATTRIBUTION = (
    "据", "来源", "统计", "截至", "数据显示", "资料显示", "测算",
    "审计", "公报", "年报", "调研", "简介",
)

_TITLE_ALT = (
    "省委书记|省长|市长|区长|县委书记|区委书记|局长|厅长|部长|主任|书记|"
    "董事长|总经理|院长|校长|行长|司令员|政委"
)
_VERB_ALT = "指出|强调|要求|表示|会见|主持|看望|调研|批示"
_LEADER_NAME_FIRST_RE = re.compile(
    r"([\u4e00-\u9fa5]{1,3})(?:" + _TITLE_ALT + r")(?:" + _VERB_ALT + r")")
_LEADER_TITLE_FIRST_RE = re.compile(
    r"(?:" + _TITLE_ALT + r")([\u4e00-\u9fa5]{1,3})(?:" + _VERB_ALT + r")")
_NAME_STOP_CHARS = set("省市县区乡镇盟旗局厅部处科所院校司办组队会团营连班村街")

_OVERCLAIM_WORDS = (
    "万无一失", "百分之百", "彻底解决", "一劳永逸", "绝对安全",
    "史无前例", "前所未有", "空前", "无比", "极为", "极其",
    "独一无二", "全球领先", "世界领先", "完美",
)

_PLACEHOLDER_RE = re.compile(r"【(?:待补|待核实)[：:][^】\n]*】")
_MIN_PARA_CHARS = 10
# 非出处语境的"根据/依据/数据"等不视为出处标注
_ATTRIBUTION_NOISE_RE = re.compile(r"根据|依据|证据|占据|凭据|收据")
_DOCNO_LEAD_RE = re.compile(r"^(?:根据|依据|按照|参照|印发|下发|转发|关于|落实|执行|贯彻|结合|依照|文件|的)+")


def _clean_docno(token: str) -> str:
    return _DOCNO_LEAD_RE.sub("", token)


@dataclass
class Finding:
    rule_id: str
    severity: str
    confidence: str
    message: str
    paragraph_index: int = 0
    match_text: str = ""
    suggestion: str = ""

    def to_dict(self) -> dict:
        return {
            "rule_id": self.rule_id, "severity": self.severity,
            "confidence": self.confidence, "message": self.message,
            "paragraph_index": self.paragraph_index,
            "match_text": self.match_text, "suggestion": self.suggestion,
        }


@dataclass
class Report:
    document: str = ""
    findings: List[Finding] = field(default_factory=list)

    @property
    def p1_count(self) -> int:
        return sum(1 for f in self.findings if f.severity == "P1")

    @property
    def p2_count(self) -> int:
        return sum(1 for f in self.findings if f.severity == "P2")

    def summary_text(self) -> str:
        lines = [
            "=== 防编造事前机检 ===",
            f"文档：{self.document}",
            f"检出：P1 事实风险 {self.p1_count} 项 / P2 表达风险 {self.p2_count} 项",
        ]
        for f in self.findings:
            lines.append(f"[{f.severity}][{f.rule_id}] 段{f.paragraph_index}：{f.message}")
            if f.suggestion:
                lines.append(f"    -> {f.suggestion}")
        if self.p1_count:
            lines.append("结论：存在 P1 项，处理后方可交付。")
        else:
            lines.append("结论：未发现 P1 项（机检仍需配合 ledger_check 与人工核验）。")
        return "\n".join(lines)

    def to_dict(self) -> dict:
        return {
            "document": self.document,
            "p1_count": self.p1_count,
            "p2_count": self.p2_count,
            "findings": [f.to_dict() for f in self.findings],
        }


def _check_paragraph(idx: int, text: str,
                     allowlist: Sequence[str]) -> List[Finding]:
    findings: List[Finding] = []
    clean = _PLACEHOLDER_RE.sub("", text)
    if len(clean.strip()) < _MIN_PARA_CHARS:
        return findings
    for phrase in allowlist:
        if phrase:
            clean = clean.replace(phrase, "")

    for m in _DOC_NO_RE.finditer(clean):
        token = _clean_docno(m.group(0))
        findings.append(Finding(
            rule_id="FAB-DOC-001", severity="P1", confidence="高",
            message=f"疑似发文字号「{token}」",
            paragraph_index=idx, match_text=token,
            suggestion="发文字号不得凭记忆填写：与来源素材逐字核对，无法确认时用占位"))

    attr_text = _ATTRIBUTION_NOISE_RE.sub("", clean)
    if not any(w in attr_text for w in _DATA_ATTRIBUTION):
        for m in _DATA_RE.finditer(clean):
            findings.append(Finding(
                rule_id="FAB-DATA-001", severity="P1", confidence="中",
                message=f"精确数据「{m.group(0)}」缺少出处标注",
                paragraph_index=idx, match_text=m.group(0),
                suggestion="补充来源（据/统计/截至等）或人工核实；未经确认的数据用占位"))

    for m in _LEADER_NAME_FIRST_RE.finditer(clean):
        name = m.group(1)
        if _NAME_STOP_CHARS & set(name):
            continue
        prev = clean[m.start() - 1] if m.start() > 0 else ""
        if prev and "\u4e00" <= prev <= "\u9fff":
            continue
        findings.append(Finding(
            rule_id="FAB-PERSON-001", severity="P1", confidence="中",
            message=f"疑似人物+职务+讲话行为「{m.group(0)}」",
            paragraph_index=idx, match_text=m.group(0),
            suggestion="人事信息必须来源明确：核对职务与姓名，无法确认时用占位"))
    for m in _LEADER_TITLE_FIRST_RE.finditer(clean):
        if _NAME_STOP_CHARS & set(m.group(1)):
            continue
        findings.append(Finding(
            rule_id="FAB-PERSON-001", severity="P1", confidence="中",
            message=f"疑似人物+职务+讲话行为「{m.group(0)}」",
            paragraph_index=idx, match_text=m.group(0),
            suggestion="人事信息必须来源明确：核对职务与姓名，无法确认时用占位"))

    for word in _OVERCLAIM_WORDS:
        if word in clean:
            findings.append(Finding(
                rule_id="FAB-OUT-001", severity="P2", confidence="中",
                message=f"过度承诺/绝对化表述「{word}」",
                paragraph_index=idx, match_text=word,
                suggestion="改为可核验的具体表述"))

    return findings


def check_texts(texts: Sequence[str], allowlist: Optional[Iterable[str]] = None,
                source: str = "") -> Report:
    allow = list(allowlist or [])
    report = Report(document=source or "（内存段落）")
    for idx, text in enumerate(texts):
        report.findings.extend(_check_paragraph(idx, text, allow))
    return report


# ---------------------------------------------------------------------------
#  文档读取（仅标准库）
# ---------------------------------------------------------------------------

_W_TAG = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"


def read_docx_text(path: Path) -> List[str]:
    """读取 .docx 一段一行的文本（含表格与页眉页脚）。"""
    paras: List[str] = []
    with zipfile.ZipFile(path) as zf:
        names = [n for n in zf.namelist()
                 if n == "word/document.xml"
                 or re.match(r"word/(header|footer)\d*\.xml$", n)]
        for name in names:
            root = ET.fromstring(zf.read(name))
            for p in root.iter(_W_TAG + "p"):
                text = "".join(t.text or "" for t in p.iter(_W_TAG + "t"))
                if text.strip():
                    paras.append(text)
    return paras


def load_texts(path: Path) -> List[str]:
    if path.suffix.lower() == ".docx":
        return read_docx_text(path)
    return path.read_text(encoding="utf-8").splitlines()


def main(argv: Optional[Sequence[str]] = None) -> int:
    ap = argparse.ArgumentParser(description="防编造事前机检")
    ap.add_argument("file", help="稿件文件（.md/.txt/.docx）")
    ap.add_argument("--json", action="store_true", help="输出 JSON")
    ap.add_argument("--allow", help="放行词文件（每行一个短语）", default=None)
    args = ap.parse_args(argv)

    path = Path(args.file)
    if not path.is_file():
        print(f"输入错误：文件不存在 {path}", file=sys.stderr)
        return 2
    try:
        texts = load_texts(path)
    except Exception as exc:  # noqa: BLE001 - 读取失败统一报错退出 2
        print(f"输入错误：无法读取 {path}：{exc}", file=sys.stderr)
        return 2
    allow: List[str] = []
    if args.allow:
        allow = [ln.strip() for ln in Path(args.allow).read_text(encoding="utf-8").splitlines() if ln.strip()]

    report = check_texts(texts, allowlist=allow, source=str(path))
    if args.json:
        print(json.dumps(report.to_dict(), ensure_ascii=False, indent=2))
    else:
        print(report.summary_text())
    return 1 if report.p1_count else 0


if __name__ == "__main__":
    sys.exit(main())
