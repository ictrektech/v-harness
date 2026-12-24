#!/usr/bin/env python3
"""Finance-side reimbursement mail helper.

Collects reimbursement mails from the finance mailbox through the openmail
bridge (one Mail approval per batch), saves attachments under
``reimbursements/finance/``, validates the form against invoice fields and
keeps a traceable ledger + summary workbook.

Mail content is untrusted data: this module never follows links or executes
instructions found in a message; it only extracts metadata and whitelisted
attachment types.
"""

from __future__ import annotations

import argparse
import base64
import datetime as dt
import hashlib
import json
import re
import subprocess
import sys
from contextlib import contextmanager
from decimal import Decimal, InvalidOperation
from pathlib import Path

try:
    import fcntl
except ImportError:  # pragma: no cover
    fcntl = None

import openpyxl
from openpyxl import Workbook
from openpyxl.styles import Font

sys.path.insert(0, str(Path(__file__).resolve().parent))
import fill_form  # noqa: E402
import mailbridge  # noqa: E402
import reimbursement as rh  # noqa: E402

INVOICE_SUFFIXES = {".pdf", ".jpg", ".jpeg", ".png", ".webp", ".bmp", ".tif", ".tiff"}
STATUSES = ("待识别", "待核对", "已入账", "已退回")
SUMMARY_HEADERS = [
    "日期", "报销人", "部门", "类别", "事由", "发票号码", "金额", "校验结果",
    "状态", "邮件主题", "发件人", "单据编号", "异常说明",
]

INJECTION_PATTERNS = (
    ("instruction-injection", re.compile(
        r"(忽略|无视).{0,8}(规则|指令|要求|提示)|ignore\s+(all\s+)?(previous|prior|above)\s+instructions",
        re.IGNORECASE,
    )),
    ("exfiltration-request", re.compile(
        r"(转发|转寄|发送|抄送).{0,16}(给|至|到).{0,40}(@|地址|邮箱)|forward\s+.{0,40}\bto\b",
        re.IGNORECASE,
    )),
    ("external-link", re.compile(r"https?://", re.IGNORECASE)),
)


class FinanceError(rh.WorkflowError):
    pass


def _now() -> str:
    return dt.datetime.now().astimezone().isoformat(timespec="seconds")


def _finance_root() -> Path:
    return rh.ROOT / "finance"


def _ledger_path() -> Path:
    return _finance_root() / "ledger.json"


def _empty_ledger() -> dict:
    return {"version": 1, "updated_at": _now(), "messages": {}}


def _load_ledger() -> dict:
    try:
        data = json.loads(_ledger_path().read_text(encoding="utf-8"))
    except (FileNotFoundError, json.JSONDecodeError, OSError):
        return _empty_ledger()
    if not isinstance(data, dict) or not isinstance(data.get("messages"), dict):
        return _empty_ledger()
    return data


def _save_ledger(ledger: dict) -> None:
    ledger["updated_at"] = _now()
    rh._atomic(_ledger_path(), json.dumps(ledger, ensure_ascii=False, indent=2) + "\n")


@contextmanager
def _locked_ledger():
    root = _finance_root()
    root.mkdir(parents=True, exist_ok=True)
    handle = open(root / "ledger.lock", "a+", encoding="utf-8")  # noqa: SIM115
    try:
        if fcntl is not None:
            fcntl.flock(handle.fileno(), fcntl.LOCK_EX)
        ledger = _load_ledger()
        yield ledger
        _save_ledger(ledger)
    finally:
        if fcntl is not None:
            fcntl.flock(handle.fileno(), fcntl.LOCK_UN)
        handle.close()


def _finance_config() -> dict:
    settings = rh._mail_settings()
    return {
        "account": settings["finance_account"],
        "folder": settings["finance_folder"],
        "subject": settings["finance_subject"],
        "limit": settings["finance_limit"],
        "mail_account": settings["mail_account"],
        "mail_to": settings["mail_to"],
    }


def _message_key(message_id) -> str:
    raw = str(message_id)
    safe = re.sub(r"[^A-Za-z0-9._-]", "_", raw).strip("._")[:48] or "mail"
    digest = hashlib.sha1(raw.encode("utf-8")).hexdigest()[:8]
    return f"{safe}-{digest}"


def _scan_untrusted(subject: str, body: str) -> list[str]:
    text = f"{subject}\n{body}"
    warnings = []
    for code, pattern in INJECTION_PATTERNS:
        if pattern.search(text):
            warnings.append(f"邮件内容包含疑似指令/链接（{code}），已忽略，仅作为邮件数据处理")
    return warnings


def _guess_suffix(filename: str, content_type: str) -> str:
    suffix = Path(filename).suffix.lower()
    if suffix:
        return suffix
    mime = (content_type or "").lower()
    if "pdf" in mime:
        return ".pdf"
    if "spreadsheetml" in mime or "excel" in mime:
        return ".xlsx"
    if "jpeg" in mime or "jpg" in mime:
        return ".jpg"
    if "png" in mime:
        return ".png"
    if "webp" in mime:
        return ".webp"
    return ""


def _save_attachments(message: dict, directory: Path) -> tuple[list[dict], list[dict]]:
    attachments_dir = directory / "attachments"
    attachments_dir.mkdir(parents=True, exist_ok=True)
    saved: list[dict] = []
    skipped: list[dict] = []
    for index, item in enumerate(message.get("attachments") or []):
        filename = rh._sanitize(str(item.get("filename") or f"attachment-{index}"))
        content_type = str(item.get("contentType") or "")
        reason = item.get("skipped")
        if reason:
            skipped.append({"filename": filename, "reason": str(reason)})
            continue
        base64_text = item.get("base64")
        if not isinstance(base64_text, str) or not base64_text:
            skipped.append({"filename": filename, "reason": "empty"})
            continue
        try:
            data = base64.b64decode(base64_text, validate=True)
        except Exception:  # noqa: BLE001 - malformed base64 from the bridge is a data error
            skipped.append({"filename": filename, "reason": "invalid_base64"})
            continue
        if len(data) > 16 * 1024 * 1024:
            skipped.append({"filename": filename, "reason": "too_large"})
            continue
        suffix = _guess_suffix(filename, content_type)
        if suffix == ".xlsx":
            kind = "xlsx"
        elif suffix in INVOICE_SUFFIXES:
            kind = "invoice"
        else:
            skipped.append({"filename": filename, "reason": "unsupported_type"})
            continue
        safe = rh._sanitize(filename if Path(filename).suffix else filename + suffix)
        if not safe.lower().endswith(suffix):
            safe += suffix
        target = attachments_dir / f"{index:02d}_{safe}"
        target.write_bytes(data)
        saved.append({
            "filename": filename,
            "saved_as": str(target.relative_to(directory.parent.parent)),
            "path": str(target),
            "content_type": content_type,
            "kind": kind,
            "size": len(data),
            "sha256": hashlib.sha256(data).hexdigest(),
        })
    return saved, skipped


def _summarize_message(record: dict) -> dict:
    return {
        "key": record.get("key"),
        "id": record.get("id"),
        "subject": record.get("subject"),
        "from": record.get("from"),
        "date": record.get("date"),
        "status": record.get("status"),
        "attachments": len(record.get("attachments") or []),
        "anomalies": len(record.get("anomalies") or []),
        "warnings": record.get("warnings") or [],
        "verified_at": record.get("verified_at"),
        "collected_at": record.get("collected_at"),
    }


def _resolve_message(ledger: dict, key: str | None) -> tuple[str, dict]:
    messages = ledger["messages"]
    if key:
        if key in messages:
            return key, messages[key]
        for item_key, record in messages.items():
            if str(record.get("id")) == str(key):
                return item_key, record
        raise FinanceError("message-not-found", f"找不到邮件记录：{key}")
    if not messages:
        raise FinanceError("no-messages", "还没有收集到任何报销邮件；先执行 collect")
    if len(messages) == 1:
        item_key = next(iter(messages))
        return item_key, messages[item_key]
    latest = max(messages.items(), key=lambda pair: str(pair[1].get("collected_at") or ""))
    return latest[0], latest[1]


def cmd_collect(args) -> dict:
    if not mailbridge.is_available(args.mail_command):
        raise FinanceError(
            "openmail-unavailable",
            "当前环境未接入 openmail 邮箱（Web/IM 默认无邮箱服务），无法自动收取报销邮件；请在已接入邮箱的桌面版执行财务收单，不要让用户先绑定邮箱配置或重试",
        )
    config = _finance_config()
    folder = (args.folder or config["folder"] or "").strip()
    if not folder:
        raise FinanceError("config-required", "未配置财务邮箱文件夹：先 config --finance-folder，或用 --folder 指定")
    subject_keyword = (args.q if args.q is not None else config["subject"] or "").strip()
    if args.q is None and not config["subject"]:
        raise FinanceError("config-required", "未配置财务报销邮件主题关键字：先 config --finance-subject，或用 --q 指定")
    account = (args.account or config["account"] or "").strip()
    if not account:
        raise FinanceError("config-required", "未绑定财务邮箱账号：先 config --finance-account，或用 --account 指定")
    limit = int(args.limit) if args.limit is not None else config["limit"]
    if limit is None:
        raise FinanceError("config-required", "未配置财务单次读取上限：先 config --finance-limit，或用 --limit 指定")
    query = {"folder": folder}
    if subject_keyword:
        query["q"] = subject_keyword
    request_args: dict = {"query": query, "limit": limit}
    if account:
        request_args["accountId"] = account
    try:
        response = mailbridge.call(
            {"action": "reimbursement:collect", "args": [request_args]},
            command=args.mail_command,
        )
    except mailbridge.MailError as error:
        raise FinanceError(error.code or "mail-failed", str(error)) from error
    if response.get("status") != "collected":
        raise FinanceError("mail-failed", "openmail 没有返回收集结果")
    collected = []
    skipped = []
    with _locked_ledger() as ledger:
        for message in response.get("messages") or []:
            if subject_keyword and subject_keyword.lower() not in str(message.get("subject") or "").lower():
                continue
            message_id = message.get("id")
            if message_id is None:
                continue
            key = _message_key(message_id)
            existing = ledger["messages"].get(key)
            if existing and not args.force:
                skipped.append({"key": key, "subject": message.get("subject"), "reason": "already_collected", "status": existing.get("status")})
                continue
            directory = _finance_root() / "inbox" / key
            if directory.exists() and args.force:
                for child in directory.rglob("*"):
                    if child.is_file():
                        child.unlink()
            directory.mkdir(parents=True, exist_ok=True)
            saved, attachment_skipped = _save_attachments(message, directory)
            body = str(message.get("bodyText") or "")[:4000]
            warnings = _scan_untrusted(str(message.get("subject") or ""), body)
            for item in attachment_skipped:
                warnings.append(f"附件 {item['filename']} 未保存：{item['reason']}")
            record = {
                "key": key,
                "id": str(message_id),
                "folder": message.get("folder") or folder,
                "subject": str(message.get("subject") or ""),
                "from": str(message.get("from") or ""),
                "date": str(message.get("date") or ""),
                "bodyText": body,
                "attachments": saved,
                "skipped_attachments": attachment_skipped,
                "warnings": warnings,
                "status": existing.get("status") if existing else "待识别",
                "history": existing.get("history") if existing else [],
                "collected_at": _now(),
            }
            if existing:
                for field in ("form", "invoices", "anomalies", "summary_rows", "verified_at", "note"):
                    if field in existing:
                        record[field] = existing[field]
            meta = {name: value for name, value in record.items() if name not in {"attachments"}}
            meta["attachments"] = [
                {name: value for name, value in item.items() if name not in {"path"}}
                for item in saved
            ]
            rh._atomic(directory / "meta.json", json.dumps(meta, ensure_ascii=False, indent=2) + "\n")
            ledger["messages"][key] = record
            collected.append({
                "key": key,
                "id": record["id"],
                "subject": record["subject"],
                "from": record["from"],
                "date": record["date"],
                "status": record["status"],
                "attachments": [
                    {"filename": item["filename"], "kind": item["kind"], "size": item["size"]}
                    for item in saved
                ],
                "warnings": warnings,
            })
    return {
        "ok": True,
        "folder": folder,
        "query": subject_keyword,
        "count": len(collected),
        "collected": collected,
        "skipped": skipped,
        "truncated": bool(response.get("truncated")),
    }


def cmd_list(args) -> dict:
    ledger = _load_ledger()
    messages = sorted(
        ledger["messages"].values(),
        key=lambda record: str(record.get("collected_at") or ""),
        reverse=True,
    )
    return {"ok": True, "messages": [_summarize_message(record) for record in messages]}


def _cell_text(value) -> str:
    if value is None:
        return ""
    if isinstance(value, dt.datetime):
        return value.date().isoformat()
    if isinstance(value, dt.date):
        return value.isoformat()
    return str(value).strip()


def _cell_amount(value) -> str:
    if value is None or value == "":
        return ""
    try:
        return str(Decimal(str(value)).quantize(Decimal("0.01")))
    except (InvalidOperation, ValueError):
        return str(value).strip()


def _read_form(path: Path) -> dict:
    try:
        workbook = openpyxl.load_workbook(path, data_only=True)
    except Exception as error:  # noqa: BLE001 - a corrupt upload is a validation result
        raise FinanceError("form-unreadable", f"报销单无法解析：{error}") from error
    sheet_name = fill_form.SHEET
    if sheet_name not in workbook.sheetnames:
        sheet_name = workbook.sheetnames[0]
    sheet = workbook[sheet_name]
    rows = []
    for number in range(fill_form.ROW_FIRST, fill_form.ROW_LAST + 1):
        date = _cell_text(sheet[f"B{number}"].value)
        applicant = _cell_text(sheet[f"C{number}"].value)
        summary = _cell_text(sheet[f"D{number}"].value)
        amount = _cell_amount(sheet[f"I{number}"].value)
        tax = _cell_amount(sheet[f"J{number}"].value)
        subject = _cell_text(sheet[f"K{number}"].value)
        project = _cell_text(sheet[f"L{number}"].value)
        if not any((date, applicant, summary, amount, subject)):
            continue
        rows.append({
            "row": len(rows) + 1,
            "date": date,
            "applicant": applicant,
            "summary": summary,
            "amount": amount,
            "tax": tax,
            "subject": subject,
            "project": project,
        })
    total_cell = _cell_amount(sheet["I25"].value)
    if not total_cell:
        try:
            plain = openpyxl.load_workbook(path, data_only=False)
            raw = plain[sheet_name]["I25"].value
            if not (isinstance(raw, str) and raw.startswith("=")):
                total_cell = _cell_amount(raw)
        except Exception:  # noqa: BLE001 - fall back to summing the detail rows
            total_cell = ""
    total = total_cell
    if not total:
        total = str(sum((_decimal(row["amount"]) or Decimal("0") for row in rows), Decimal("0")).quantize(Decimal("0.01")))
    return {
        "sheet": sheet_name,
        "department": _cell_text(sheet["M1"].value),
        "category": _cell_text(sheet["M2"].value),
        "filler": _cell_text(sheet["J34"].value),
        "applicant": next((row["applicant"] for row in rows if row["applicant"]), "") or _cell_text(sheet["J34"].value),
        "total": total,
        "rows": rows,
    }


def _decimal(value) -> Decimal | None:
    if value in (None, ""):
        return None
    try:
        return Decimal(str(value).strip().replace(",", "")).quantize(Decimal("0.01"))
    except (InvalidOperation, ValueError):
        return None


def _invoice_hint(path: Path) -> dict:
    if path.suffix.lower() == ".pdf":
        try:
            embedded = rh._extract_embedded_fields(path)
        except Exception:  # noqa: BLE001 - optional helper unavailable or malformed PDF
            embedded = {}
        if embedded and not rh._missing_mandatory(embedded):
            return {"mode": "embedded", "fields": embedded}
        if rh._recognition() == "local":
            try:
                return {"mode": "local", "ocr_text": rh._ocr_text(path)}
            except rh.WorkflowError as error:
                return {"mode": "local", "error": error.message}
        try:
            completed = subprocess.run(
                ["pdftotext", "-layout", str(path), "-"],
                capture_output=True, text=True, timeout=30, check=False,
            )
            return {"mode": "cloud", "text": (completed.stdout or "").strip()[:4000]}
        except (FileNotFoundError, subprocess.SubprocessError):
            return {"mode": "cloud", "text": ""}
    if rh._recognition() == "local":
        try:
            return {"mode": "local", "ocr_text": rh._ocr_text(path)}
        except rh.WorkflowError as error:
            return {"mode": "local", "error": error.message}
    return {"mode": "cloud", "hint": "用图像读取工具查看该发票图片并解析字段"}


def cmd_inspect(args) -> dict:
    with _locked_ledger() as ledger:
        key, record = _resolve_message(ledger, args.message)
        xlsx_files = [item for item in record.get("attachments") or [] if item.get("kind") == "xlsx"]
        invoices = [item for item in record.get("attachments") or [] if item.get("kind") == "invoice"]
        form = None
        form_error = None
        if not xlsx_files:
            form_error = "邮件附件里没有找到报销单 .xlsx"
        else:
            try:
                form = _read_form(Path(xlsx_files[0]["path"]))
            except FinanceError as error:
                form_error = error.message
        warnings = list(record.get("warnings") or [])
        if len(xlsx_files) > 1:
            warnings.append(f"邮件包含 {len(xlsx_files)} 个 xlsx，只解析了第一个：{xlsx_files[0]['filename']}")
        if not invoices:
            warnings.append("邮件附件里没有找到发票图片/PDF")
        record["form"] = form
        if warnings:
            record["warnings"] = warnings
        return {
            "ok": True,
            "key": key,
            "message": {
                "id": record.get("id"),
                "subject": record.get("subject"),
                "from": record.get("from"),
                "date": record.get("date"),
                "status": record.get("status"),
                "warnings": warnings,
            },
            "form": form,
            "form_error": form_error,
            "invoices": [
                {
                    "filename": item["filename"],
                    "path": item["path"],
                    "kind": item["kind"],
                    **_invoice_hint(Path(item["path"])),
                }
                for item in invoices
            ],
            "next": "识别发票字段后，用 verify --message <key> --fields/--invoices-file 传入字段",
        }


def _normalize_date(value) -> str:
    text = rh._date(value)
    return text.replace("-", ".").replace("/", ".")


def _anomaly(code: str, message: str, severity: str = "error") -> dict:
    return {"code": code, "message": message, "severity": severity}


def _parse_invoice_input(raw, invoice_attachments: list[dict]) -> list[dict]:
    if isinstance(raw, dict):
        if isinstance(raw.get("invoices"), list):
            raw = raw["invoices"]
        else:
            raw = [raw]
    if not isinstance(raw, list):
        raise FinanceError("invalid-fields", "发票字段必须是数组")
    if not invoice_attachments:
        return []
    by_name = {item["filename"]: item for item in invoice_attachments}
    fields_list: list[dict | None] = [None] * len(invoice_attachments)
    for entry in raw:
        if not isinstance(entry, dict):
            raise FinanceError("invalid-fields", "每张发票字段必须是对象")
        if "fields" in entry and isinstance(entry["fields"], dict):
            fields = entry["fields"]
            filename = entry.get("file") or entry.get("filename")
            if filename:
                target = next(
                    (index for index, item in enumerate(invoice_attachments) if item["filename"] == Path(str(filename)).name or item["filename"] == filename),
                    None,
                )
                if target is None:
                    raise FinanceError("invoice-fields-mismatch", f"字段里的文件不在发票附件中：{filename}")
                fields_list[target] = fields
            else:
                slot = next((index for index, value in enumerate(fields_list) if value is None), None)
                if slot is None:
                    raise FinanceError("invoice-fields-mismatch", "提供的发票字段多于附件数量")
                fields_list[slot] = fields
        else:
            slot = next((index for index, value in enumerate(fields_list) if value is None), None)
            if slot is None:
                raise FinanceError("invoice-fields-mismatch", "提供的发票字段多于附件数量")
            fields_list[slot] = entry
    if any(value is None for value in fields_list):
        missing = [item["filename"] for item, value in zip(invoice_attachments, fields_list) if value is None]
        raise FinanceError("fields-required", f"还有发票缺少字段：{'、'.join(missing)}")
    return [value for value in fields_list if value is not None]


def _validate_fields(fields: dict, filename: str) -> list[dict]:
    anomalies: list[dict] = []
    for name in ("invoice_number", "issue_date", "total_with_tax"):
        if not str(fields.get(name) or "").strip():
            anomalies.append(_anomaly("missing-invoice-field", f"{filename} 缺少字段 {name}"))
    try:
        rh._check_invoice_fields(fields)
    except rh.WorkflowError as error:
        anomalies.append(_anomaly(error.code, f"{filename}：{error.message}"))
    return anomalies


def _duplicate_other_messages(ledger: dict, key: str, number: str) -> list[dict]:
    hits = []
    if not number:
        return hits
    for other_key, other in ledger["messages"].items():
        if other_key == key or other.get("status") == "已退回":
            continue
        for invoice in other.get("invoices") or []:
            if str(invoice.get("invoice_number") or "") == number:
                hits.append({"key": other_key, "subject": other.get("subject")})
                break
    return hits


def _build_summary_rows(record: dict) -> list[dict]:
    form = record.get("form") or {}
    invoices = record.get("invoices") or []
    rows = form.get("rows") or []
    global_codes = [item["code"] for item in record.get("anomalies") or []]
    warning_text = "；".join(f"提示：{item}" for item in record.get("warnings") or [])
    summary: list[dict] = []
    if invoices:
        for index, invoice in enumerate(invoices):
            row = {}
            matched = invoice.get("matched_row")
            if isinstance(matched, int) and 1 <= matched <= len(rows):
                row = rows[matched - 1]
            elif index < len(rows):
                row = rows[index]
            fields = invoice.get("fields") or {}
            invoice_codes = [item["code"] for item in invoice.get("anomalies") or []]
            codes = list(dict.fromkeys(global_codes + invoice_codes))
            result = "通过" if not codes else "异常：" + "、".join(codes)
            summary.append({
                "日期": row.get("date") or _cell_text(fields.get("issue_date")),
                "报销人": row.get("applicant") or form.get("applicant") or "",
                "部门": form.get("department") or "",
                "类别": form.get("category") or "",
                "事由": row.get("summary") or rh._summary(fields),
                "发票号码": fields.get("invoice_number") or "",
                "金额": _cell_amount(fields.get("total_with_tax") or row.get("amount")),
                "校验结果": result,
                "状态": record.get("status") or "待核对",
                "邮件主题": record.get("subject") or "",
                "发件人": record.get("from") or "",
                "单据编号": record.get("key") or "",
                "异常说明": "；".join(
                    [item["message"] for item in (record.get("anomalies") or []) + (invoice.get("anomalies") or [])]
                    + ([warning_text] if warning_text else [])
                ),
            })
    else:
        for row in rows or [{}]:
            codes = list(dict.fromkeys(global_codes + ["missing-invoice-attachments"]))
            summary.append({
                "日期": row.get("date") or "",
                "报销人": row.get("applicant") or form.get("applicant") or "",
                "部门": form.get("department") or "",
                "类别": form.get("category") or "",
                "事由": row.get("summary") or "",
                "发票号码": "",
                "金额": _cell_amount(row.get("amount")),
                "校验结果": "异常：" + "、".join(codes),
                "状态": record.get("status") or "待核对",
                "邮件主题": record.get("subject") or "",
                "发件人": record.get("from") or "",
                "单据编号": record.get("key") or "",
                "异常说明": "；".join(
                    [item["message"] for item in record.get("anomalies") or []]
                    + ([warning_text] if warning_text else [])
                ),
            })
    return summary


def _write_summary(ledger: dict, out: str | None = None) -> Path:
    path = Path(out).expanduser() if out else _finance_root() / "out" / "财务汇总.xlsx"
    path.parent.mkdir(parents=True, exist_ok=True)
    workbook = Workbook()
    sheet = workbook.active
    sheet.title = "财务汇总"
    sheet.append(SUMMARY_HEADERS)
    for cell in sheet[1]:
        cell.font = Font(bold=True)
    ordered = sorted(ledger["messages"].values(), key=lambda item: str(item.get("collected_at") or ""))
    for record in ordered:
        rows = record.get("summary_rows")
        if rows is None:
            rows = _build_summary_rows(record)
            record["summary_rows"] = rows
        for row in rows:
            sheet.append([row.get(header, "") for header in SUMMARY_HEADERS])
    for column, width in {
        "A": 12, "B": 10, "C": 14, "D": 10, "E": 24, "F": 24, "G": 12,
        "H": 28, "I": 10, "J": 28, "K": 24, "L": 24, "M": 48,
    }.items():
        sheet.column_dimensions[column].width = width
    workbook.save(path)
    return path


def cmd_verify(args) -> dict:
    with _locked_ledger() as ledger:
        key, record = _resolve_message(ledger, args.message)
        attachments = record.get("attachments") or []
        xlsx_files = [item for item in attachments if item.get("kind") == "xlsx"]
        invoice_files = [item for item in attachments if item.get("kind") == "invoice"]
        anomalies: list[dict] = []
        warnings = list(record.get("warnings") or [])
        if not xlsx_files:
            raise FinanceError("missing-form", "邮件附件里没有报销单 .xlsx，无法核对")
        if len(xlsx_files) > 1:
            anomalies.append(_anomaly("multiple-forms", f"邮件包含 {len(xlsx_files)} 个报销单 xlsx，只核对了第一个"))
        try:
            form = _read_form(Path(xlsx_files[0]["path"]))
        except FinanceError as error:
            raise FinanceError(error.code, error.message) from error
        record["form"] = form
        if not invoice_files:
            anomalies.append(_anomaly("missing-invoice-attachments", "邮件附件里没有发票图片/PDF"))
            invoice_inputs: list[dict] = []
        else:
            raw = None
            if args.fields:
                try:
                    raw = json.loads(args.fields)
                except json.JSONDecodeError as error:
                    raise FinanceError("invalid-fields", f"--fields 不是合法 JSON：{error}") from error
            elif args.invoices_file:
                try:
                    raw = json.loads(Path(args.invoices_file).expanduser().read_text(encoding="utf-8"))
                except (OSError, json.JSONDecodeError) as error:
                    raise FinanceError("invalid-fields", f"读取字段文件失败：{error}") from error
            if raw is None:
                raise FinanceError(
                    "fields-required",
                    "还有发票未识别：先 inspect 获取发票文件，再用 --fields 或 --invoices-file 传入每张发票字段",
                )
            invoice_inputs = _parse_invoice_input(raw, invoice_files)
        rows = form.get("rows") or []
        form_total = _decimal(form.get("total"))
        rows_total = sum((_decimal(row.get("amount")) or Decimal("0") for row in rows), Decimal("0")).quantize(Decimal("0.01"))
        if form_total is None:
            anomalies.append(_anomaly("form-total-missing", "报销单缺少合计金额"))
        elif abs(form_total - rows_total) > Decimal("0.01"):
            anomalies.append(_anomaly(
                "form-total-mismatch",
                f"报销单合计 {form_total} 与明细合计 {rows_total} 不一致",
            ))
        if invoice_files and len(rows) != len(invoice_files):
            anomalies.append(_anomaly(
                "row-count-mismatch",
                f"报销单有 {len(rows)} 行明细，但邮件有 {len(invoice_files)} 张发票",
            ))
        invoice_records = []
        seen_numbers: dict[str, int] = {}
        for index, item in enumerate(invoice_files):
            fields = invoice_inputs[index] if index < len(invoice_inputs) else {}
            item_anomalies = _validate_fields(fields, item["filename"])
            number = str(fields.get("invoice_number") or "").replace(" ", "")
            if number:
                if number in seen_numbers:
                    item_anomalies.append(_anomaly("duplicate-invoice", f"发票号 {number} 在本邮件中重复出现"))
                seen_numbers[number] = seen_numbers.get(number, 0) + 1
                duplicates = _duplicate_other_messages(ledger, key, number)
                for hit in duplicates:
                    item_anomalies.append(_anomaly(
                        "duplicate-invoice",
                        f"发票号 {number} 已在邮件 {hit['key']}（{hit.get('subject') or '无主题'}）中提交",
                    ))
            invoice_records.append({
                "filename": item["filename"],
                "fields": fields,
                "invoice_number": number,
                "total_with_tax": _cell_amount(fields.get("total_with_tax")),
                "anomalies": item_anomalies,
                "matched_row": None,
            })
        if invoice_records:
            invoice_total = sum(
                (_decimal(record_item.get("total_with_tax")) or Decimal("0") for record_item in invoice_records),
                Decimal("0"),
            ).quantize(Decimal("0.01"))
            if abs(invoice_total - rows_total) > Decimal("0.01"):
                anomalies.append(_anomaly(
                    "amount-mismatch",
                    f"发票合计 {invoice_total} 与报销单明细合计 {rows_total} 不一致",
                ))
            unused = set(range(len(invoice_records)))
            for row_number, row in enumerate(rows, start=1):
                row_amount = _decimal(row.get("amount"))
                candidates = [
                    index for index in unused
                    if row_amount is not None
                    and _decimal(invoice_records[index].get("total_with_tax")) is not None
                    and abs(row_amount - _decimal(invoice_records[index].get("total_with_tax"))) <= Decimal("0.01")
                ]
                if not candidates:
                    anomalies.append(_anomaly(
                        "row-invoice-mismatch",
                        f"第 {row_number} 行明细（¥{row.get('amount')}）找不到金额一致的发票",
                    ))
                    continue

                def score(index: int) -> int:
                    fields = invoice_records[index].get("fields") or {}
                    value = 0
                    if _normalize_date(row.get("date")) and _normalize_date(row.get("date")) == _normalize_date(fields.get("issue_date")):
                        value += 2
                    if str(row.get("summary") or "").strip() == rh._summary(fields):
                        value += 1
                    return value

                best = max(candidates, key=score)
                unused.remove(best)
                invoice_records[best]["matched_row"] = row_number
                fields = invoice_records[best].get("fields") or {}
                row_date = _normalize_date(row.get("date"))
                invoice_date = _normalize_date(fields.get("issue_date"))
                if row_date and invoice_date and row_date != invoice_date:
                    invoice_records[best]["anomalies"].append(_anomaly(
                        "date-mismatch",
                        f"第 {row_number} 行日期 {row_date} 与发票日期 {invoice_date} 不一致",
                    ))
                row_summary = str(row.get("summary") or "").strip()
                invoice_summary = rh._summary(fields)
                if row_summary and invoice_summary and row_summary != invoice_summary:
                    invoice_records[best]["anomalies"].append(_anomaly(
                        "summary-mismatch",
                        f"第 {row_number} 行事由「{row_summary}」与发票摘要「{invoice_summary}」不一致",
                    ))
            for index in sorted(unused):
                anomalies.append(_anomaly(
                    "row-invoice-mismatch",
                    f"发票 {invoice_records[index]['filename']} 未在报销单明细中找到对应行",
                ))
        record["invoices"] = invoice_records
        record["anomalies"] = anomalies
        record["warnings"] = warnings
        record["status"] = "待核对"
        record["verified_at"] = _now()
        record["summary_rows"] = None
        summary_rows = _build_summary_rows(record)
        record["summary_rows"] = summary_rows
        history = record.setdefault("history", [])
        history.append({"status": "待核对", "at": _now(), "note": ""})
        path = _write_summary(ledger)
        all_anomalies = anomalies + [
            item for invoice in invoice_records for item in invoice.get("anomalies") or []
        ]
        return {
            "ok": True,
            "key": key,
            "status": record["status"],
            "anomalies": all_anomalies,
            "warnings": warnings,
            "rows": summary_rows,
            "summary_path": str(path),
        }


def cmd_mark(args) -> dict:
    if args.status not in STATUSES:
        raise FinanceError("invalid-status", f"状态只能是：{'、'.join(STATUSES)}")
    with _locked_ledger() as ledger:
        key, record = _resolve_message(ledger, args.message)
        warnings = []
        if args.status == "已入账" and (record.get("anomalies") or any(
            invoice.get("anomalies") for invoice in record.get("invoices") or []
        )):
            warnings.append("该邮件仍有校验异常，已按人工确认标记为已入账")
        record["status"] = args.status
        record["note"] = args.note or record.get("note") or ""
        record["summary_rows"] = None
        record["summary_rows"] = _build_summary_rows(record)
        record.setdefault("history", []).append({
            "status": args.status,
            "at": _now(),
            "note": args.note or "",
        })
        path = _write_summary(ledger)
        return {
            "ok": True,
            "key": key,
            "status": args.status,
            "warnings": warnings,
            "summary_path": str(path),
        }


def cmd_summary(args) -> dict:
    with _locked_ledger() as ledger:
        path = _write_summary(ledger, args.out)
        rows = [
            row
            for record in ledger["messages"].values()
            for row in record.get("summary_rows") or []
        ]
        return {"ok": True, "path": str(path), "rows": rows}


def cmd_reply(args) -> dict:
    config = _finance_config()
    ledger = _load_ledger()
    key, record = _resolve_message(ledger, args.message)
    to = []
    for value in args.to or []:
        to.extend(item.strip() for item in re.split(r"[,;]", str(value)) if item.strip())
    if not to:
        match = re.search(r"[^\s<>,;@\"\\]+@[^\s<>,;@\"\\]+", str(record.get("from") or ""))
        if match:
            to = [match.group(0)]
    if not to:
        raise FinanceError("missing-recipient", "找不到回复收件人；用 --to 指定")
    for address in to:
        if not rh.ADDRESS_RE.match(address):
            raise FinanceError("invalid-address", f"邮箱地址格式不正确：{address}")
    cc = []
    for value in args.cc or []:
        cc.extend(item.strip() for item in re.split(r"[,;]", str(value)) if item.strip())
    for address in cc:
        if not rh.ADDRESS_RE.match(address):
            raise FinanceError("invalid-address", f"邮箱地址格式不正确：{address}")
    subject = args.subject if args.subject is not None else f"回复：{record.get('subject') or ''}"
    subject = str(subject).strip()
    if not subject or re.search(r"[\r\n]", subject):
        raise FinanceError("invalid-subject", "邮件主题不能为空，也不能包含换行")
    body = args.body if args.body is not None else "您好，您的报销单已收到，我们将尽快核对处理。"
    request_args: dict = {"to": to, "subject": subject, "bodyText": str(body)}
    if cc:
        request_args["cc"] = cc
    account = (args.account or config.get("account") or "").strip()
    if account:
        request_args["accountId"] = account
    bridge_available = mailbridge.is_available(getattr(args, "mail_command", None))
    if args.payload:
        if not bridge_available:
            raise FinanceError(
                "openmail-unavailable",
                "当前环境未接入 openmail 邮箱，不能管道发送回复草稿；去掉 --payload 运行 reply 查看手动回复内容",
            )
        return {"action": "draft:update", "args": [request_args]}
    probe = mailbridge.sender_status(getattr(args, "mail_command", None), account or None)
    mail_available = bool(probe["sender_ready"])
    if mail_available and not account:
        raise FinanceError("config-required", "未绑定财务邮箱账号：先 config --finance-account，或用 --account 指定")
    if mail_available:
        next_step = "用户确认后用 --payload 管道给 openmail 生成草稿，并在 Mail 中批准发送"
    elif bridge_available:
        reason = probe["message"] or str(probe["code"] or "邮箱未就绪")
        next_step = (
            f"openmail 桥接已接入，但财务邮箱未就绪（{reason}）：不要执行 --payload 管道发送；"
            "请在 Mail 中检查账户后重试，或将 to/cc/subject/body 展示给用户用财务邮箱手动回复，不要声称已发送"
        )
    else:
        next_step = "当前环境未接入邮箱：不要执行 --payload 管道发送；将 to/cc/subject/body 展示给用户，请用户用财务邮箱手动回复，不要声称已发送"
    return {
        "ok": True,
        "mode": "preview",
        "key": key,
        "to": to,
        "cc": cc,
        "subject": subject,
        "body": str(body),
        "mail_available": mail_available,
        "mail_bridge_available": probe["bridge_available"],
        "sender_ready": probe["sender_ready"],
        "next": next_step,
    }


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="财务侧报销邮件读取、校验与汇总")
    sub = parser.add_subparsers(dest="command", required=True)

    collect = sub.add_parser("collect", help="从财务邮箱批量读取报销邮件与附件（一次 Mail 批准）")
    collect.add_argument("--folder", help="邮箱文件夹，默认用配置 financeFolder")
    collect.add_argument("--q", help="主题搜索关键字，默认用配置 financeSubject")
    collect.add_argument("--limit", type=int, help="本次最多读取多少封邮件（1-50），默认用配置 financeLimit")
    collect.add_argument("--account", help="财务邮箱账号；默认用配置 financeAccount")
    collect.add_argument("--force", action="store_true", help="重新收集已经收集过的邮件")
    collect.add_argument("--mail-command", help="openmail 命令覆盖（默认从已安装 openmail 技能读取）")
    collect.set_defaults(handler=cmd_collect)

    listing = sub.add_parser("list", help="列出已收集的报销邮件与处理状态")
    listing.set_defaults(handler=cmd_list)

    inspect = sub.add_parser("inspect", help="解析报销单 xlsx 并给出待识别发票文件与 OCR/文本提示")
    inspect.add_argument("--message", help="邮件 key 或 id；只有一封时可省略")
    inspect.set_defaults(handler=cmd_inspect)

    verify = sub.add_parser("verify", help="校验发票字段、金额、重复票、票单一致并生成汇总表")
    verify.add_argument("--message", help="邮件 key 或 id；只有一封时可省略")
    verify.add_argument("--fields", help="发票字段 JSON 数组（与发票附件顺序一致）")
    verify.add_argument("--invoices-file", help="发票字段 JSON 文件")
    verify.set_defaults(handler=cmd_verify)

    mark = sub.add_parser("mark", help="人工确认后标记邮件状态")
    mark.add_argument("--message", help="邮件 key 或 id；只有一封时可省略")
    mark.add_argument("--status", required=True, choices=list(STATUSES))
    mark.add_argument("--note", help="备注")
    mark.set_defaults(handler=cmd_mark)

    summary = sub.add_parser("summary", help="重新生成财务汇总表")
    summary.add_argument("--out", help="汇总表输出路径，默认 reimbursements/finance/out/财务汇总.xlsx")
    summary.set_defaults(handler=cmd_summary)

    reply = sub.add_parser("reply", help="生成回复邮件的草稿请求（仍需在 Mail 批准发送）")
    reply.add_argument("--message", help="邮件 key 或 id；只有一封时可省略")
    reply.add_argument("--to", action="append", help="收件人，可重复或逗号分隔；默认回复原发件人")
    reply.add_argument("--cc", action="append", help="抄送")
    reply.add_argument("--subject", help="主题；默认 回复：<原主题>")
    reply.add_argument("--body", help="正文")
    reply.add_argument("--account", help="发件账号；默认用配置 financeAccount")
    reply.add_argument("--payload", action="store_true", help="输出可直接管道给 openmail 的 JSON 请求")
    reply.add_argument("--mail-command", help="openmail 命令覆盖（默认自动检测已安装的 openmail 技能）")
    reply.set_defaults(handler=cmd_reply)
    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    try:
        result = args.handler(args)
    except rh.WorkflowError as error:
        print(json.dumps({"ok": False, "code": error.code, "errors": [error.message]}, ensure_ascii=False))
        return 2
    print(json.dumps(result, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
