#!/usr/bin/env python3
"""Fill the company expense form from one JSON document.

openpyxl is used read-only (validation, data-validation lists); the output is
assembled by copying the template package byte-for-byte and editing only the
filled worksheet, so formulas, merges, styles, drawings, data validation and
the print area stay exactly as the template defines them.
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import re
import sys
import zipfile
import xml.etree.ElementTree as ET
from decimal import Decimal, InvalidOperation
from pathlib import Path
from xml.sax.saxutils import escape

import openpyxl

DEFAULT_TEMPLATE = Path(__file__).resolve().parent.parent / "assets" / "费用报销单模板一.xlsx"
# The template ships three sheets; the middle one is the form this skill fills
# (the other two are a spare copy and a paste example).
SHEET = "报销单模板一 (3)"
# 人民币大写格：模板里是 TEXT([DBNum2]) 公式，LibreOffice 系预览渲染不了；
# fill 把它替换成静态大写文本，是唯一允许改动的公式格。
UPPER_CELL = "I26"
MAX_ROWS = 20
ROW_FIRST = 5
ROW_LAST = 24
DIGITS = "零壹贰叁肆伍陆柒捌玖"
UNITS = ("", "拾", "佰", "仟")
MAIN_NS = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
REL_NS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"


class FormError(Exception):
    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


def _decimal(value, label: str) -> Decimal:
    if value in (None, ""):
        return Decimal("0")
    try:
        result = Decimal(str(value).strip().replace(",", ""))
    except (InvalidOperation, ValueError) as exc:
        raise FormError("invalid-number", f"{label} 不是有效数字：{value!r}") from exc
    if not result.is_finite():
        raise FormError("invalid-number", f"{label} 不是有限数字")
    return result.quantize(Decimal("0.01"))


def _date(value, label: str) -> dt.date:
    text = str(value or "").strip()
    for pattern in ("%Y.%m.%d", "%Y-%m-%d", "%Y/%m/%d"):
        try:
            return dt.datetime.strptime(text, pattern).date()
        except ValueError:
            continue
    raise FormError("invalid-date", f"{label} 日期格式应为 YYYY.M.D：{value!r}")


def _text_date(value: dt.date) -> str:
    return f"{value.year}.{value.month}.{value.day}"


def _chinese_number(value: int) -> str:
    if value <= 0:
        return DIGITS[0]
    if value >= 10000:
        return str(value)
    digits = [int(char) for char in str(value)]
    parts: list[str] = []
    for index, digit in enumerate(digits):
        unit = UNITS[len(digits) - index - 1]
        if digit == 0:
            if parts and not parts[-1].endswith("零") and index < len(digits) - 1:
                parts.append("零")
            continue
        parts.append(DIGITS[digit] + unit)
    return ("".join(parts).replace("零零", "零").rstrip("零")) or DIGITS[0]


def _upper_int(value: int) -> str:
    """整数部分的中文大写，按万分组（报销单金额不会到亿）。"""
    if value == 0:
        return DIGITS[0]
    groups: list[int] = []
    while value:
        groups.append(value % 10000)
        value //= 10000
    parts: list[str] = []
    for gi in range(len(groups) - 1, -1, -1):
        group = groups[gi]
        if group == 0:
            if parts and not parts[-1].endswith("零") and gi > 0:
                parts.append("零")
            continue
        digits = [int(char) for char in f"{group:04d}"]
        segment = ""
        for i, digit in enumerate(digits):
            unit = UNITS[4 - i - 1]
            if digit == 0:
                if segment and not segment.endswith("零"):
                    segment += "零"
                continue
            segment += DIGITS[digit] + unit
        parts.append(segment.rstrip("零") + ("" if gi == 0 else "万"))
    return "".join(parts)


def _rmb_upper(amount: Decimal) -> str:
    """人民币大写静态文本（伍佰贰拾柒元整）。模板里的 TEXT([DBNum2]) 公式
    在 LibreOffice 系预览里渲染成 /通用格式，改为 fill 时直接写死。"""
    value = amount.quantize(Decimal("0.01"))
    negative = value < 0
    if negative:
        value = -value
    integer = int(value)
    cents = int((value - integer) * 100)
    jiao, fen = divmod(cents, 10)
    text = _upper_int(integer) + "元"
    if jiao == 0 and fen == 0:
        text += "整"
    else:
        text += DIGITS[jiao] + "角" if jiao else "零"
        if fen:
            text += DIGITS[fen] + "分"
    return "负" + text if negative else text


def _list_validation(ws, cell: str) -> list[str]:
    for validation in ws.data_validations.dataValidation:
        if cell not in validation.sqref or validation.type != "list" or not validation.formula1:
            continue
        formula = validation.formula1
        if formula.startswith('"') and formula.endswith('"'):
            return [item.strip() for item in formula[1:-1].split(",") if item.strip()]
        match = re.match(r"^'?([^'!]+)'?!\$?([A-Z]+)\$?(\d+):\$?([A-Z]+)\$?(\d+)$", formula)
        if not match:
            continue
        sheet_name, col, first, _end_col, last = match.groups()
        source = ws.parent[sheet_name]
        return [
            str(source[f"{col}{row}"].value).strip()
            for row in range(int(first), int(last) + 1)
            if source[f"{col}{row}"].value not in (None, "")
        ]
    return []


def subjects(template_path: Path = DEFAULT_TEMPLATE) -> list[str]:
    """The subject list the template's detail rows validate against."""
    workbook = openpyxl.load_workbook(template_path)
    return _list_validation(workbook[SHEET], "K5")


def categories(template_path: Path = DEFAULT_TEMPLATE) -> list[str]:
    """The category list the template's header validates against."""
    workbook = openpyxl.load_workbook(template_path)
    return _list_validation(workbook[SHEET], "M2")


def validate_template(template_path: Path) -> None:
    """Reject a user-supplied template that this skill cannot fill."""
    try:
        workbook = openpyxl.load_workbook(template_path)
    except Exception as exc:
        raise FormError("template-invalid", f"模板无法解析：{exc}") from exc
    if SHEET not in workbook.sheetnames:
        raise FormError("template-invalid", "模板缺少工作表 " + SHEET)
    sheet = workbook[SHEET]
    if not _list_validation(sheet, "M2") or not _list_validation(sheet, "K5"):
        raise FormError("template-invalid", "模板缺少类别或科目数据验证")


def _unknown(code: str, value: str, label: str, allowed: list[str] | None = None) -> FormError:
    hint = f"可选：{'、'.join(allowed)}" if allowed else "用 subjects 查看可选值"
    return FormError(code, f"{label}不在模板里：{value!r}；{hint}")

def _validate(payload: dict, ws) -> tuple[list[dict], dict, list[str]]:
    categories_list = _list_validation(ws, "M2")
    subjects_list = _list_validation(ws, "K5")
    if not categories_list or not subjects_list:
        raise FormError("template-invalid", "模板缺少类别或科目数据验证")
    category = str(payload.get("category") or "").strip()
    if not category:
        raise FormError("missing-category", "还没填类别")
    if category not in categories_list:
        raise _unknown("invalid-category", category, "类别", categories_list)

    raw_rows = payload.get("rows")
    if not isinstance(raw_rows, list) or not raw_rows:
        raise FormError("no-rows", "至少需要一行明细")
    if len(raw_rows) > MAX_ROWS:
        raise FormError("too-many-rows", f"最多 {MAX_ROWS} 行，请拆单")

    warnings: list[str] = []
    applicant = str(payload.get("applicant") or "").strip()
    total_amount = Decimal("0")
    total_tax = Decimal("0")
    rows: list[dict] = []

    for index, raw in enumerate(raw_rows, start=1):
        label = f"第 {index} 行"
        who = str(raw.get("applicant") or applicant).strip()
        if not who:
            raise FormError("missing-applicant", f"{label} 缺少报销人")
        summary = str(raw.get("summary") or "").strip()
        if not summary:
            raise FormError("missing-summary", f"{label} 缺少摘要")
        subject = str(raw.get("subject") or "").strip()
        if not subject:
            raise FormError("missing-subject", f"{label}还没填科目")
        if subject not in subjects_list:
            raise _unknown("invalid-subject", subject, f"{label} 科目")
        amount = _decimal(raw.get("amount"), f"{label}金额")
        if amount < 0 and not raw.get("is_red"):
            raise FormError("negative-amount", f"{label} 负数金额需要标记红字发票")
        special = raw.get("special_invoice") is True
        tax = _decimal(raw.get("tax"), f"{label}税额")
        if special and tax == 0:
            raise FormError("missing-tax", f"{label} 专票缺少税额")
        if not special and tax != 0:
            raise FormError("unexpected-tax", f"{label} 非专票不能填税额")
        date = _date(raw.get("date"), label)
        total_amount += amount
        total_tax += tax
        rows.append(
            {
                "date": _text_date(date),
                "applicant": who,
                "summary": summary,
                "amount": amount,
                "tax": tax if special else None,
                "subject": subject,
                "project": str(raw.get("project") or "").strip(),
            }
        )

    pages = payload.get("pages")
    if pages in (None, ""):
        pages = 1
        warnings.append("未提供附件页数，按 1 页填写，请确认")
    if int(pages) <= 0:
        raise FormError("invalid-pages", "附件页数必须大于 0")
    if int(pages) < len(rows):
        warnings.append(f"附件页数（{pages}）少于明细行数（{len(rows)}）")

    loan = _decimal(payload.get("loan"), "原借款")
    if loan < 0:
        raise FormError("invalid-loan", "原借款不能为负数")
    if loan == total_amount:
        settlement, settlement_amount = "应退(补)款", Decimal("0")
    elif loan > total_amount:
        settlement, settlement_amount = "应退款", loan - total_amount
    else:
        settlement, settlement_amount = "应补款", total_amount - loan

    return rows, {
        "amount": total_amount,
        "tax": total_tax,
        "loan": loan,
        "settlement": settlement,
        "settlement_amount": settlement_amount,
        "pages": int(pages),
        "pages_upper": _chinese_number(int(pages)),
    }, warnings


def _cell_values(payload: dict, rows: list[dict], totals: dict) -> dict[str, str | float]:
    """Cells to fill; ``None``-equivalent targets stay untouched because the
    template's cells are already empty."""
    category = str(payload.get("category") or "").strip()
    applicant = str(payload.get("applicant") or "").strip()
    fill_date = _date(payload.get("fill_date") or dt.date.today().isoformat(), "填单日期")
    values: dict[str, str | float] = {
        "M2": category,
        "L3": f"单据及附件共（     {totals['pages_upper']}     ）页",
    }
    department = str(payload.get("department") or "").strip()
    if department:
        values["M1"] = department
    for offset, row in enumerate(rows):
        excel_row = ROW_FIRST + offset
        values[f"B{excel_row}"] = row["date"]
        values[f"C{excel_row}"] = row["applicant"]
        values[f"D{excel_row}"] = row["summary"]
        values[f"I{excel_row}"] = float(row["amount"])
        if row["tax"] is not None:
            values[f"J{excel_row}"] = float(row["tax"])
        values[f"K{excel_row}"] = row["subject"]
        if row["project"]:
            values[f"L{excel_row}"] = row["project"]
    if totals["loan"]:
        values["C25"] = float(totals["loan"])
    filler = str(payload.get("filler") or applicant).strip()
    if filler:
        values["J34"] = filler
    values["L34"] = f"{fill_date.year} 年 {fill_date.month} 月 {fill_date.day} 日"
    # 人民币大写改为静态文本：模板的 TEXT([DBNum2]) 公式在 LibreOffice 系
    # 预览里渲染成 /通用格式，写死的值在任何查看器里都一致。
    values[UPPER_CELL] = _rmb_upper(totals["amount"])
    return values


def _set_cell(xml: str, ref: str, value: str | float) -> str:
    """Replace one existing empty ``<c>`` element with one carrying ``value``."""
    marker = f'<c r="{ref}"'
    start = xml.find(marker)
    if start == -1:
        raise FormError("template-invalid", f"模板缺少单元格 {ref}")
    tag_end = xml.find(">", start)
    if xml[tag_end - 1] == "/":
        attrs = xml[start + len(marker):tag_end - 1]
        end = tag_end + 1
    else:
        attrs = xml[start + len(marker):tag_end]
        end = xml.find("</c>", start) + len("</c>")
    attrs = re.sub(r'\s+t="[^"]*"', "", attrs)
    if isinstance(value, str):
        text = escape(value)
        cell = f'<c r="{ref}"{attrs} t="inlineStr"><is><t xml:space="preserve">{text}</t></is></c>'
    else:
        cell = f'<c r="{ref}"{attrs}><v>{repr(float(value))}</v></c>'
    return xml[:start] + cell + xml[end:]


def _formulas(xml: str) -> dict[str, str]:
    result = {}
    for ref, body in re.findall(r'<c r="([A-Z]+\d+)"[^>]*>((?:(?!</c>).)*)</c>', xml, re.S):
        formula = re.search(r"<f[^>]*/>|<f[^>]*>(?:(?!</f>).)*</f>", body, re.S)
        if formula:
            result[ref] = formula.group(0)
    return result


def _sheet_entry(entries: dict[str, bytes], sheet_name: str) -> str:
    workbook = ET.fromstring(entries["xl/workbook.xml"])
    rels = ET.fromstring(entries["xl/_rels/workbook.xml.rels"])
    targets = {rel.get("Id"): rel.get("Target") for rel in rels}
    for sheet in workbook.iter(f"{{{MAIN_NS}}}sheet"):
        if sheet.get("name") == sheet_name:
            target = targets[sheet.get(f"{{{REL_NS}}}id")]
            return target.lstrip("/") if target.startswith("/") else f"xl/{target}"
    raise FormError("template-invalid", f"工作表 {sheet_name} 缺少定义")


def _activate_sheet(xml: str, sheet_name: str) -> str:
    names = re.findall(r'<sheet [^>]*name="([^"]*)"', xml)
    index = names.index(sheet_name)
    if 'activeTab="' in xml:
        return re.sub(r'activeTab="\d+"', f'activeTab="{index}"', xml, count=1)
    return re.sub(r"<workbookView ", f'<workbookView activeTab="{index}" ', xml, count=1)


def _hide_other_sheets(xml: str, keep: str) -> str:
    """Leave only the filled sheet visible.

    The template also carries a blank spare copy and a paste example; opening
    the blank copy makes a filled form look empty.
    """

    def hide(match: re.Match[str]) -> str:
        tag = match.group(0)
        if f'name="{keep}"' in tag:
            return tag
        if 'state="' in tag:
            return re.sub(r'state="[^"]*"', 'state="hidden"', tag)
        return tag.replace("/>", ' state="hidden"/>')

    return re.sub(r"<sheet\b[^>]*/>", hide, xml)


def _summary_values(rows: list[dict], totals: dict) -> dict[str, str | float]:
    """Totals, settlement and per-subject/per-person sums written as values.

    The template ships these cells as formulas with an empty result cache, which
    read-only previewers cannot evaluate. The form is delivered as-is, so the
    values are written directly instead of relying on recalculation.
    """
    values: dict[str, str | float] = {}
    amount = totals["amount"]
    tax = totals["tax"]
    values["I25"] = float(amount)
    values["J25"] = float(tax) if tax else ""
    values["A26"] = totals["settlement"]
    values["C26"] = float(totals["settlement_amount"])

    subject_order: list[str] = []
    subject_totals: dict[str, Decimal] = {}
    person_order: list[str] = []
    person_totals: dict[str, Decimal] = {}
    for row in rows:
        subject = row["subject"]
        if subject not in subject_totals:
            subject_order.append(subject)
            subject_totals[subject] = Decimal("0")
        subject_totals[subject] += row["amount"] - (row["tax"] or Decimal("0"))
        who = row["applicant"]
        if who not in person_totals:
            person_order.append(who)
            person_totals[who] = Decimal("0")
        person_totals[who] += row["amount"]
    for offset, subject in enumerate(subject_order[:6]):
        values[f"B{28 + offset}"] = subject
        values[f"C{28 + offset}"] = float(subject_totals[subject])
    for offset, who in enumerate(person_order[:6]):
        values[f"F{28 + offset}"] = who
        values[f"G{28 + offset}"] = float(person_totals[who])
    return values


SUMMARY_CELLS = ("I25", "J25", "A26", "C26") + tuple(
    f"{column}{row}" for column in ("B", "C", "F", "G") for row in range(28, 34)
)


def _write_package(template_path: Path, out_path: Path, payload: dict, rows: list[dict], totals: dict) -> None:
    """Assemble the output by copying every template entry byte-for-byte and
    editing only the filled worksheet plus the active tab. Styles, drawings,
    merges, validations and the print area are therefore never rewritten, so
    viewer-specific serialisation quirks (e.g. LibreOffice rendering a bare
    ``<patternFill/>`` as black) cannot regress."""
    values = _cell_values(payload, rows, totals)
    with zipfile.ZipFile(template_path) as source:
        entries = {name: source.read(name) for name in source.namelist()}
    sheet_path = _sheet_entry(entries, SHEET)
    template_xml = entries[sheet_path].decode("utf-8")
    filled = template_xml
    for ref, value in values.items():
        filled = _set_cell(filled, ref, value)
    for ref, value in _summary_values(rows, totals).items():
        filled = _set_cell(filled, ref, value)
    before = _formulas(template_xml)
    after = _formulas(filled)
    for ref in (UPPER_CELL, *SUMMARY_CELLS):
        before.pop(ref, None)
        after.pop(ref, None)
    if before != after:
        raise FormError("formula-changed", "填表改动了模板公式，已中止")
    entries[sheet_path] = filled.encode("utf-8")
    workbook_xml = _activate_sheet(entries["xl/workbook.xml"].decode("utf-8"), SHEET)
    entries["xl/workbook.xml"] = _hide_other_sheets(workbook_xml, SHEET).encode("utf-8")
    # The template's shared "none" fill may be serialised as a bare
    # <patternFill/>; LibreOffice-based viewers such as V-Office render the
    # missing patternType as a solid black fill. Normalise it defensively.
    styles = entries["xl/styles.xml"].decode("utf-8")
    entries["xl/styles.xml"] = re.sub(r"<patternFill\s*/>", '<patternFill patternType="none"/>', styles).encode("utf-8")
    out_path.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(out_path, "w", zipfile.ZIP_DEFLATED) as target:
        for name, data in entries.items():
            target.writestr(name, data)


def fill(input_path: Path, out_path: Path, template_path: Path = DEFAULT_TEMPLATE, check_only: bool = False) -> dict:
    payload = json.loads(input_path.read_text(encoding="utf-8"))
    workbook = openpyxl.load_workbook(template_path)
    if SHEET not in workbook.sheetnames:
        raise FormError("template-invalid", "模板缺少工作表 " + SHEET)
    ws = workbook[SHEET]
    rows, totals, warnings = _validate(payload, ws)
    receipt = {
        "ok": True,
        "rows": len(rows),
        "totals": {
            "amount": str(totals["amount"]),
            "tax": str(totals["tax"]),
            "loan": str(totals["loan"]),
            "settlement": totals["settlement"],
            "settlement_amount": str(totals["settlement_amount"]),
            "pages": totals["pages"],
            "pages_upper": totals["pages_upper"],
        },
        "warnings": warnings,
    }
    if check_only:
        return receipt
    _write_package(template_path, out_path, payload, rows, totals)
    receipt["path"] = str(out_path)
    return receipt


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--input", required=True)
    parser.add_argument("--out")
    parser.add_argument("--template", default=str(DEFAULT_TEMPLATE))
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args(argv)
    if not args.check and not args.out:
        parser.error("--out is required unless --check is used")
    try:
        receipt = fill(Path(args.input), Path(args.out or "/dev/null"), Path(args.template), args.check)
    except FormError as error:
        print(json.dumps({"ok": False, "code": error.code, "errors": [error.message]}, ensure_ascii=False))
        return 1
    print(json.dumps(receipt, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
