#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""报表勾稽断言机检：按规范包 rules[].assertion 对工作簿单元格求值。

用法：
  python checker/assertion_check.py <工作簿.xlsx> <规范.yaml> [--scene report] [--json]

断言语法（可执行 Python 表达式的子集，只允许以下元素）：
  - 单元格引用：E33、$E$33、Sheet1!E33、'汇总表'!E33
  - 区域引用：sum(D2:D31)、Sheet1!F2:F6（区域只出现在函数参数位置）
  - 函数：sum / min / max / abs / round（小写，参数含区域或数值）
  - 运算：+ - * / // % **；比较：== != < <= > >=（浮点相等按 1e-9 容差）
表达式不含字符串、属性访问、下标或 Python 内置函数以外的任何名称。

只读取 .xlsx（zip+XML 标准库解析，不依赖 openpyxl/PyYAML），离线可用。
规范包 YAML 只按 SPEC_SCHEMA 的 scenes.<场景>.rules 结构做行级解析。

退出码：0 无不通过 P1；1 存在不通过 P1（含 P1 断言求值失败：缺单元格/非数值）；
        2 输入错误（工作簿/规范/场景读取失败，或规范包 assertion 语法错误）。
仅依赖 Python 3.10+ 标准库。
"""
from __future__ import annotations

import argparse
import ast
import json
import math
import re
import sys
import zipfile
import xml.etree.ElementTree as ET
from pathlib import Path
from typing import Dict, List, Optional, Sequence, Tuple

_TOL = 1e-9
_NS_MAIN = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
_NS_REL = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}"
_NS_PKG_REL = "{http://schemas.openxmlformats.org/package/2006/relationships}"


class InputError(Exception):
    """Unreadable workbook, spec or scene."""


class EvalError(Exception):
    """Assertion could not be evaluated (missing/blank cell, bad value)."""


class AssertionSyntaxError(EvalError):
    """Assertion expression is not valid executable syntax (spec defect)."""


# ---------------------------------------------------------------------------
#  xlsx（标准库）
# ---------------------------------------------------------------------------

_CELL_REF_RE = re.compile(r"^(\$?)([A-Za-z]{1,3})(\$?)(\d+)$")


def _col_to_index(letters: str) -> int:
    value = 0
    for ch in letters.upper():
        value = value * 26 + (ord(ch) - ord("A") + 1)
    return value


def _split_ref(ref: str) -> Tuple[int, int]:
    """把 A1 转成 (row, col)，1-based。"""
    m = _CELL_REF_RE.match(ref.strip())
    if not m:
        raise InputError(f"无法识别的单元格引用：{ref}")
    return int(m.group(4)), _col_to_index(m.group(2))


def _strip_ns(tag: str) -> str:
    return tag.rsplit("}", 1)[-1]


def _read_shared_strings(zf: zipfile.ZipFile) -> List[str]:
    try:
        xml = zf.read("xl/sharedStrings.xml")
    except KeyError:
        return []
    root = ET.fromstring(xml)
    strings: List[str] = []
    for si in root:
        if _strip_ns(si.tag) != "si":
            continue
        parts: List[str] = []
        for node in si.iter():
            if _strip_ns(node.tag) == "t" and node.text:
                parts.append(node.text)
        strings.append("".join(parts))
    return strings


def _sheet_targets(zf: zipfile.ZipFile) -> List[Tuple[str, str]]:
    """[(sheet 名, zip 内 xml 路径)]，保持工作簿顺序。"""
    workbook = ET.fromstring(zf.read("xl/workbook.xml"))
    rels_xml = ET.fromstring(zf.read("xl/_rels/workbook.xml.rels"))
    rel_targets: Dict[str, str] = {}
    for rel in rels_xml:
        rid = rel.attrib.get("Id")
        target = rel.attrib.get("Target")
        if rid and target:
            rel_targets[rid] = target.lstrip("/")
    sheets: List[Tuple[str, str]] = []
    sheets_node = workbook.find(_NS_MAIN + "sheets")
    if sheets_node is None:
        raise InputError("工作簿缺少 sheets 定义")
    for sheet in sheets_node:
        name = sheet.attrib.get("name", "")
        rid = sheet.attrib.get(_NS_REL + "id")
        target = rel_targets.get(rid or "", "")
        if not target:
            raise InputError(f"找不到工作表 {name} 的 XML 目标")
        if not target.startswith("xl/"):
            target = "xl/" + target
        sheets.append((name, target))
    return sheets


def _parse_sheet(zf: zipfile.ZipFile, path: str, shared: List[str]) -> Dict[str, object]:
    root = ET.fromstring(zf.read(path))
    cells: Dict[str, object] = {}
    for c in root.iter(_NS_MAIN + "c"):
        ref = c.attrib.get("r")
        if not ref:
            continue
        ctype = c.attrib.get("t", "n")
        value_node = c.find(_NS_MAIN + "v")
        raw = value_node.text if value_node is not None else None
        if ctype == "inlineStr":
            inline = c.find(_NS_MAIN + "is")
            text = "".join(t.text or "" for t in inline.iter(_NS_MAIN + "t")) if inline is not None else ""
            value: object = text
        elif raw is None:
            value = None
        elif ctype == "s":
            try:
                value = shared[int(raw)]
            except (ValueError, IndexError):
                value = None
        elif ctype == "b":
            value = raw == "1"
        elif ctype in ("str", "e"):
            value = raw
        else:
            try:
                value = float(raw)
                if value.is_integer():
                    value = int(value)
            except ValueError:
                value = raw
        cells[ref.replace("$", "").upper()] = value
    return cells


class Workbook:
    """只读工作簿：按工作表名与 A1 引用读值。"""

    def __init__(self, path: Path) -> None:
        try:
            self._zip = zipfile.ZipFile(path)
            self._shared = _read_shared_strings(self._zip)
            self._sheets = dict(_sheet_targets(self._zip))
            self._first = next(iter(self._sheets), None)
            self._cache: Dict[str, Dict[str, object]] = {}
        except InputError:
            raise
        except Exception as exc:  # noqa: BLE001 - 统一包装为输入错误
            raise InputError(f"无法读取工作簿 {path}：{exc}") from exc

    def close(self) -> None:
        self._zip.close()

    def sheet_names(self) -> List[str]:
        return list(self._sheets)

    def _sheet(self, name: Optional[str]) -> Dict[str, object]:
        sheet_name = name or self._first
        if not sheet_name or sheet_name not in self._sheets:
            raise EvalError(f"工作表不存在：{sheet_name}")
        if sheet_name not in self._cache:
            try:
                self._cache[sheet_name] = _parse_sheet(
                    self._zip, self._sheets[sheet_name], self._shared)
            except Exception as exc:  # noqa: BLE001 - 工作表 XML 损坏按求值失败上报
                raise EvalError(f"工作表 {sheet_name} 无法解析：{exc}") from exc
        return self._cache[sheet_name]

    def cell(self, sheet: Optional[str], ref: str) -> object:
        row, col = _split_ref(ref)
        key = f"{_column_letters(col)}{row}"
        value = self._sheet(sheet).get(key)
        if value is None:
            raise EvalError(f"{sheet or self._first}!{key} 为空或不存在")
        return value

    def numbers(self, sheet: Optional[str], start: str, end: str) -> List[float]:
        r1, c1 = _split_ref(start)
        r2, c2 = _split_ref(end)
        if r1 > r2:
            r1, r2 = r2, r1
        if c1 > c2:
            c1, c2 = c2, c1
        cells = self._sheet(sheet)
        out: List[float] = []
        for row in range(r1, r2 + 1):
            for col in range(c1, c2 + 1):
                key = f"{_column_letters(col)}{row}"
                if key not in cells or cells[key] is None or cells[key] == "":
                    continue
                num = _as_number(cells[key], f"{sheet or self._first}!{key}")
                out.append(num)
        return out


def _column_letters(col: int) -> str:
    letters = ""
    while col > 0:
        col, rem = divmod(col - 1, 26)
        letters = chr(ord("A") + rem) + letters
    return letters


def _as_number(value: object, where: str) -> float:
    if isinstance(value, bool):
        raise EvalError(f"{where} 是布尔值，不能参与数值计算")
    if isinstance(value, (int, float)):
        return float(value)
    if isinstance(value, str):
        text = value.strip().replace(",", "")
        if not text:
            raise EvalError(f"{where} 为空")
        try:
            return float(text)
        except ValueError as exc:
            raise EvalError(f"{where} 不是数值：{value!r}") from exc
    raise EvalError(f"{where} 不是数值：{value!r}")


# ---------------------------------------------------------------------------
#  断言预处理与求值
# ---------------------------------------------------------------------------

_QUAL = r"(?:'(?P<qsheet>[^']+)'|(?P<sheet>[^\s!()+\-*/%<>=,'\"]+))!"
_REF = r"\$?[A-Za-z]{1,3}\$?\d+"
_COMBINED_REF_RE = re.compile(
    rf"(?:(?:{_QUAL}))?(?:(?P<r1>{_REF})\s*:\s*(?P<r2>{_REF})|(?P<single>{_REF}))(?![A-Za-z0-9_])")


_ALLOWED_FUNCS = {"sum", "min", "max", "abs", "round"}


def _flatten_numbers(args: Sequence[object]) -> List[float]:
    out: List[float] = []
    for arg in args:
        if isinstance(arg, list):
            for item in arg:
                out.append(_require_number(item))
        else:
            out.append(_require_number(arg))
    return out


def _require_number(value: object) -> float:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise EvalError(f"期望数值，得到 {value!r}")
    return float(value)


def _rewrite_refs_call(expr: str, wb: Workbook) -> ast.Expression:
    """把单元格/区域引用替换为 __CELLREF__ 调用，再按 Python 语法解析。"""
    del wb  # 解析阶段不需要工作簿数据

    def ref_sub(m: re.Match) -> str:
        sheet = m.group("qsheet") or m.group("sheet") or ""
        if m.group("r1"):
            return f"__CELLREF__({sheet!r}, {m.group('r1')!r}, {m.group('r2')!r})"
        return f"__CELLREF__({sheet!r}, {m.group('single')!r})"

    text = _COMBINED_REF_RE.sub(ref_sub, expr)
    try:
        return ast.parse(text, mode="eval")
    except SyntaxError as exc:
        raise AssertionSyntaxError(f"断言语法错误：{exc.msg}（{expr}）") from exc


class _Evaluator:
    """AST 求值器，支持 __CELLREF__ 单元格/区域调用。"""

    def __init__(self, wb: Workbook) -> None:
        self.wb = wb

    def eval(self, node: ast.AST) -> object:
        if isinstance(node, ast.Expression):
            return self.eval(node.body)
        if isinstance(node, ast.Constant):
            if isinstance(node.value, bool) or not isinstance(node.value, (int, float)):
                raise EvalError("断言只能使用数值常量")
            return float(node.value)
        if isinstance(node, ast.UnaryOp):
            operand = _require_number(self.eval(node.operand))
            if isinstance(node.op, ast.USub):
                return -operand
            if isinstance(node.op, ast.UAdd):
                return operand
            raise EvalError("断言不支持该一元运算")
        if isinstance(node, ast.BinOp):
            left = _require_number(self.eval(node.left))
            right = _require_number(self.eval(node.right))
            op = node.op
            if isinstance(op, ast.Add):
                return left + right
            if isinstance(op, ast.Sub):
                return left - right
            if isinstance(op, ast.Mult):
                return left * right
            if isinstance(op, ast.Div):
                if right == 0:
                    raise EvalError("断言除数为 0")
                return left / right
            if isinstance(op, ast.FloorDiv):
                if right == 0:
                    raise EvalError("断言除数为 0")
                return left // right
            if isinstance(op, ast.Mod):
                if right == 0:
                    raise EvalError("断言除数为 0")
                return left % right
            if isinstance(op, ast.Pow):
                return left ** right
            raise EvalError("断言不支持该二元运算")
        if isinstance(node, ast.Call):
            if not isinstance(node.func, ast.Name):
                raise EvalError("断言调用形式不合法")
            if node.keywords:
                raise EvalError("断言函数不接受关键字参数")
            name = node.func.id
            if name == "__CELLREF__":
                if len(node.args) == 2:
                    sheet_node, ref_node = node.args
                    sheet = self._sheet_arg(sheet_node)
                    return self.wb.cell(sheet, self._str_arg(ref_node))
                if len(node.args) == 3:
                    sheet_node, a_node, b_node = node.args
                    sheet = self._sheet_arg(sheet_node)
                    return self.wb.numbers(sheet, self._str_arg(a_node), self._str_arg(b_node))
                raise EvalError("单元格引用参数个数错误")
            if name not in _ALLOWED_FUNCS:
                raise EvalError("断言只允许调用 sum/min/max/abs/round")
            args = [self.eval(arg) for arg in node.args]
            if name == "sum":
                return sum(_flatten_numbers(args))
            if name == "min":
                values = _flatten_numbers(args)
                if not values:
                    raise EvalError("min() 没有数值")
                return min(values)
            if name == "max":
                values = _flatten_numbers(args)
                if not values:
                    raise EvalError("max() 没有数值")
                return max(values)
            if name == "abs":
                if len(args) != 1:
                    raise EvalError("abs() 只接受一个参数")
                return abs(_require_number(args[0]))
            if name == "round":
                if len(args) not in (1, 2):
                    raise EvalError("round() 接受 1 或 2 个参数")
                value = _require_number(args[0])
                digits = int(_require_number(args[1])) if len(args) == 2 else None
                return round(value, digits) if digits is not None else round(value)
        if isinstance(node, ast.Compare):
            left = _require_number(self.eval(node.left))
            for op, comparator in zip(node.ops, node.comparators):
                right = _require_number(self.eval(comparator))
                if isinstance(op, ast.Eq):
                    ok = math.isclose(left, right, rel_tol=_TOL, abs_tol=_TOL)
                elif isinstance(op, ast.NotEq):
                    ok = not math.isclose(left, right, rel_tol=_TOL, abs_tol=_TOL)
                elif isinstance(op, ast.Lt):
                    ok = left < right - _TOL
                elif isinstance(op, ast.LtE):
                    ok = left <= right + _TOL
                elif isinstance(op, ast.Gt):
                    ok = left > right + _TOL
                elif isinstance(op, ast.GtE):
                    ok = left >= right - _TOL
                else:
                    raise EvalError("断言不支持该比较运算")
                if not ok:
                    return False
                left = right
            return True
        if isinstance(node, ast.Name):
            raise EvalError(f"断言包含不支持的名称：{node.id}")
        raise EvalError("断言包含不支持的语法")

    @staticmethod
    def _str_arg(node: ast.AST) -> str:
        if isinstance(node, ast.Constant) and isinstance(node.value, str):
            return node.value
        raise EvalError("单元格引用参数错误")

    @staticmethod
    def _sheet_arg(node: ast.AST) -> Optional[str]:
        value = _Evaluator._str_arg(node)
        return value or None


def evaluate_assertion(expr: str, wb: Workbook) -> str:
    """执行一条断言；返回说明文本，不通过或无法执行时抛 EvalError / CompareFalse。"""
    tree = _rewrite_refs_call(expr, wb)
    evaluator = _Evaluator(wb)
    # 顶层比较单独求左右值，便于核对单写出实际数
    if isinstance(tree.body, ast.Compare) and len(tree.body.ops) == 1:
        left_val = _require_number(evaluator.eval(tree.body.left))
        right_val = _require_number(evaluator.eval(tree.body.comparators[0]))
        op = tree.body.ops[0]
        result = evaluator.eval(tree)
        sym = {
            ast.Eq: "==", ast.NotEq: "!=", ast.Lt: "<", ast.LtE: "<=",
            ast.Gt: ">", ast.GtE: ">=",
        }.get(type(op), "?")
        detail = f"左值={_fmt(left_val)}，右值={_fmt(right_val)}（{sym}）"
        if result:
            return f"通过（{detail}）"
        raise ComparisonFailed(f"不通过（{detail}）")
    value = evaluator.eval(tree)
    if isinstance(value, bool):
        if value:
            return "通过"
        raise ComparisonFailed("不通过")
    return f"结果={_fmt(_require_number(value))}"


class ComparisonFailed(Exception):
    """断言求值成功但不成立。"""


def _fmt(value: float) -> str:
    if abs(value - round(value)) < _TOL:
        return str(int(round(value)))
    return format(value, ".10g")


# ---------------------------------------------------------------------------
#  规范包 YAML 行级解析（只取 scenes.<scene>.rules 的 id/severity/assertion）
# ---------------------------------------------------------------------------

def _unquote(text: str) -> str:
    text = text.strip()
    if len(text) >= 2 and text[0] == text[-1] and text[0] in ("'", '"'):
        inner = text[1:-1]
        if text[0] == '"':
            inner = inner.replace('\\"', '"').replace("\\\\", "\\")
        else:
            inner = inner.replace("''", "'")
        return inner
    return text


def _split_comment(text: str) -> str:
    """去掉 YAML 行尾注释（忽略引号内的 #）。"""
    quote = ""
    for idx, ch in enumerate(text):
        if quote:
            if ch == quote:
                quote = ""
        elif ch in ("'", '"'):
            quote = ch
        elif ch == "#" and (idx == 0 or text[idx - 1] in " \t"):
            return text[:idx].rstrip()
    return text.rstrip()


def load_scene_rules(spec_path: Path, scene: Optional[str]) -> Tuple[str, List[dict]]:
    try:
        raw_lines = spec_path.read_text(encoding="utf-8").splitlines()
    except OSError as exc:
        raise InputError(f"无法读取规范文件 {spec_path}：{exc}") from exc
    lines: List[Tuple[int, str]] = []
    for line in raw_lines:
        if not line.strip() or line.lstrip().startswith("#"):
            continue
        cleaned = _split_comment(line)
        if not cleaned.strip():
            continue
        indent = len(cleaned) - len(cleaned.lstrip(" "))
        lines.append((indent, cleaned.strip()))

    # 找到 scenes 块
    scenes_start = None
    scenes_indent = 0
    for idx, (indent, text) in enumerate(lines):
        if text == "scenes:":
            scenes_start = idx
            scenes_indent = indent
            break
    if scenes_start is None:
        raise InputError(f"{spec_path} 缺少 scenes 段")
    # 场景块
    scenes: List[Tuple[str, int, int]] = []  # (name, start_idx, end_idx)
    scene_indent: Optional[int] = None
    current: Optional[Tuple[str, int]] = None
    for idx in range(scenes_start + 1, len(lines)):
        indent, text = lines[idx]
        if indent <= scenes_indent:
            break
        if text.endswith(":") and ":" not in text[:-1] and not text.startswith("-"):
            if scene_indent is None:
                scene_indent = indent
            if indent == scene_indent:
                if current is not None:
                    scenes.append((current[0], current[1], idx))
                current = (text[:-1].strip(), idx)
    if current is not None:
        scenes.append((current[0], current[1], len(lines)))
    if not scenes:
        raise InputError(f"{spec_path} 没有场景定义")
    scene_names = [name for name, _, _ in scenes]
    if scene is None:
        if len(scene_names) != 1:
            raise InputError(f"规范包包含多个场景（{', '.join(scene_names)}），请用 --scene 指定")
        scene = scene_names[0]
    if scene not in scene_names:
        raise InputError(f"规范包没有场景 {scene}（可用：{', '.join(scene_names)}）")
    start, end = next((s, e) for name, s, e in scenes if name == scene)

    # 在场景块中找到 rules:
    rules_indent = None
    rules_start = None
    for idx in range(start + 1, end):
        indent, text = lines[idx]
        if text == "rules:":
            rules_indent = indent
            rules_start = idx + 1
            break
    if rules_start is None:
        return scene, []
    rules: List[dict] = []
    current_rule: Optional[dict] = None
    item_indent: Optional[int] = None
    for idx in range(rules_start, end):
        indent, text = lines[idx]
        if indent <= rules_indent:
            break
        if text.startswith("- "):
            if item_indent is None:
                item_indent = indent
            if indent != item_indent:
                # 子结构（如 assertion 不是唯一标量时的列表项）忽略
                continue
            if current_rule is not None:
                rules.append(current_rule)
            current_rule = {}
            rest = text[2:].strip()
            if ":" in rest:
                key, value = rest.split(":", 1)
                current_rule[key.strip()] = _unquote(value.strip())
        elif current_rule is not None and item_indent is not None and indent > item_indent:
            if ":" in text:
                key, value = text.split(":", 1)
                key = key.strip()
                value = value.strip()
                if value.startswith("|") or value.startswith(">"):
                    continue
                if key in ("id", "severity", "assertion", "check"):
                    current_rule[key] = _unquote(value)
    if current_rule is not None:
        rules.append(current_rule)
    return scene, rules


# ---------------------------------------------------------------------------
#  CLI
# ---------------------------------------------------------------------------

def run(workbook_path: Path, spec_path: Path, scene: Optional[str]) -> dict:
    if workbook_path.suffix.lower() != ".xlsx":
        raise InputError(f"目前只支持 .xlsx 工作簿：{workbook_path}")
    if not workbook_path.is_file():
        raise InputError(f"工作簿不存在：{workbook_path}")
    scene_name, rules = load_scene_rules(spec_path, scene)
    # Syntax errors are a spec defect, not a failing rule: report them as input
    # errors (exit 2) before evaluating anything against the workbook.
    for rule in rules:
        assertion = rule.get("assertion", "").strip()
        if not assertion:
            continue
        try:
            _rewrite_refs_call(assertion, None)  # type: ignore[arg-type]
        except AssertionSyntaxError as exc:
            raise InputError(f"规范规则 {rule.get('id', '?')} 的 assertion 语法错误：{exc}") from exc
    wb = Workbook(workbook_path)
    results: List[dict] = []
    try:
        for rule in rules:
            assertion = rule.get("assertion", "").strip()
            if not assertion:
                continue
            rule_id = rule.get("id", "?")
            severity = rule.get("severity", "P2")
            entry = {
                "id": rule_id,
                "severity": severity,
                "assertion": assertion,
                "passed": False,
                "detail": "",
            }
            try:
                entry["detail"] = evaluate_assertion(assertion, wb)
                entry["passed"] = True
            except ComparisonFailed as exc:
                entry["detail"] = str(exc)
            except AssertionSyntaxError as exc:
                raise InputError(f"规范规则 {rule_id} 的 assertion 语法错误：{exc}") from exc
            except EvalError as exc:
                entry["detail"] = f"无法执行：{exc}"
            results.append(entry)
    finally:
        wb.close()
    blocking = [r for r in results if not r["passed"] and r["severity"] == "P1"]
    return {
        "workbook": str(workbook_path),
        "spec": str(spec_path),
        "scene": scene_name,
        "passed": not blocking,
        "counts": {
            "checked": len(results),
            "passed": sum(1 for r in results if r["passed"]),
            "failed": sum(1 for r in results if not r["passed"]),
            "blocking_p1": len(blocking),
        },
        "results": results,
    }


def format_text(report: dict) -> str:
    lines = [
        "=== 报表勾稽断言 ===",
        f"工作簿：{report['workbook']}",
        f"规范：{report['spec']}（场景 {report['scene']}）",
        f"断言：{report['counts']['passed']}/{report['counts']['checked']} 通过，"
        f"不通过 {report['counts']['failed']} 项（阻断 P1 {report['counts']['blocking_p1']} 项）",
    ]
    if not report["results"]:
        lines.append("本场景规范包没有 assertion 规则，未执行勾稽断言机检。")
        return "\n".join(lines)
    for result in report["results"]:
        status = "通过" if result["passed"] else "不通过"
        lines.append(
            f"[{result['severity']}] {result['id']}：{status} —— {result['assertion']}（{result['detail']}）")
    if report["passed"]:
        lines.append("结论：无阻断断言，可进入人工核对单确认。")
    else:
        lines.append("结论：存在不通过/无法执行的 P1 断言，阻断交付。")
    return "\n".join(lines)


def main(argv: Optional[Sequence[str]] = None) -> int:
    ap = argparse.ArgumentParser(description="按规范包 assertion 对 xlsx 工作簿做勾稽断言机检")
    ap.add_argument("workbook", help="工作簿文件（.xlsx）")
    ap.add_argument("spec", help="规范包 yaml（含 scenes.<场景>.rules[].assertion）")
    ap.add_argument("--scene", default=None, help="场景名（如 report；单场景可省略）")
    ap.add_argument("--json", action="store_true", help="输出 JSON")
    args = ap.parse_args(argv)
    try:
        report = run(Path(args.workbook), Path(args.spec), args.scene)
    except InputError as exc:
        print(f"输入错误：{exc}", file=sys.stderr)
        return 2
    if args.json:
        print(json.dumps(report, ensure_ascii=False, indent=2))
    else:
        print(format_text(report))
    return 0 if report["passed"] else 1


if __name__ == "__main__":
    sys.exit(main())
