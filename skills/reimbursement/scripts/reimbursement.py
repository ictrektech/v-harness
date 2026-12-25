#!/usr/bin/env python3
"""Reimbursement workflow: materials, recognised fields, form rows, one xlsx.

Recognition choice belongs to the user's setting, not to this script: ``local``
asks V-Lens for the OCR text and expects the Session model to supply the
fields, ``cloud`` expects the Session model to read the image and supply the
fields. Failures are reported back to the caller; this script never escalates
or falls back on its own.
"""

from __future__ import annotations

import argparse
import base64
import datetime as dt
import hashlib
import io
import json
import os
import re
import shutil
import socket
import subprocess
import sys
import tempfile
import urllib.parse
import zipfile
from decimal import Decimal, InvalidOperation
from pathlib import Path

try:
    import fcntl
except ImportError:  # pragma: no cover
    fcntl = None

SKILL_ROOT = Path(__file__).resolve().parent.parent
ROOT = Path.cwd() / "reimbursements"
TEMPLATE = SKILL_ROOT / "assets" / "费用报销单模板一.xlsx"
SOCKET_PATH = Path(os.environ.get("VH_VLENS_SOCK") or (Path.home() / ".dsh" / "v-lens.sock"))
DOCUMENT_ENDPOINT = "/api/documents/extract"
CONFIG_PATH = Path(os.environ.get("DSH_HOME") or (Path.home() / ".dsh")) / "reimbursement.json"
ADDRESS_RE = re.compile(r"^[^\s<>,;@\"\\]+@[^\s<>,;@\"\\]+$")
MAIL_ZIP_LIMIT = 16 * 1024 * 1024
ZIP_UNCOMPRESSED_LIMIT = 40 * 1024 * 1024
ZIP_ENTRY_LIMIT = 256

sys.path.insert(0, str(Path(__file__).resolve().parent))
import fill_form  # noqa: E402
import mailbridge  # noqa: E402


class WorkflowError(Exception):
    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


def _now() -> str:
    return dt.datetime.now().astimezone().isoformat(timespec="seconds")


def _slug(value: str) -> str:
    cleaned = re.sub(r"[^\w\u4e00-\u9fff-]+", "-", value.strip()).strip("-")
    return cleaned[:24] or "user"


def _sanitize(name: str) -> str:
    cleaned = re.sub(r"[\x00-\x1f/\\]", "_", Path(name).name)
    return cleaned[:160] or "file"


def _atomic(path: Path, text: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    handle, temp = tempfile.mkstemp(dir=str(path.parent), prefix=f".{path.name}.", suffix=".tmp")
    try:
        with os.fdopen(handle, "w", encoding="utf-8") as stream:
            stream.write(text)
            stream.flush()
            os.fsync(stream.fileno())
        os.replace(temp, path)
    finally:
        if os.path.exists(temp):
            os.unlink(temp)


def _config() -> dict:
    try:
        value = json.loads(CONFIG_PATH.read_text(encoding="utf-8"))
        return value if isinstance(value, dict) else {}
    except (FileNotFoundError, json.JSONDecodeError):
        return {}


def _mail_settings() -> dict:
    config = _config()
    nested = config.get("finance") if isinstance(config.get("finance"), dict) else {}
    raw_limit = config.get("financeLimit", nested.get("limit"))
    try:
        limit = int(raw_limit) if raw_limit not in (None, "") else None
    except (TypeError, ValueError):
        limit = None
    if limit is not None:
        limit = max(1, min(50, limit))
    return {
        "mail_to": config.get("mailTo"),
        "mail_cc": config.get("mailCc") or [],
        "mail_account": config.get("mailAccount"),
        "mail_subject_template": config.get("mailSubjectTemplate"),
        "mail_body_template": config.get("mailBodyTemplate"),
        "finance_account": config.get("financeAccount") or nested.get("account"),
        "finance_folder": config.get("financeFolder") or nested.get("folder"),
        "finance_subject": config.get("financeSubject") or nested.get("subject"),
        "finance_limit": limit,
    }


def _local_compute() -> bool:
    config = _config()
    if isinstance(config.get("localCompute"), bool):
        return config["localCompute"]
    return str(config.get("recognition") or "cloud").strip().lower() == "local"


def _invoice_ocr() -> bool:
    config = _config()
    if isinstance(config.get("invoiceOcr"), bool):
        return _local_compute() and config["invoiceOcr"]
    return _local_compute()


def _recognition() -> str:
    return "local" if _invoice_ocr() else "cloud"


def _model() -> str:
    value = str(_config().get("model") or "auto").strip()
    return value or "auto"


class _Lock:
    def __init__(self, app_dir: Path) -> None:
        self.path = app_dir / ".lock"
        self.handle = None

    def __enter__(self):
        if fcntl is not None:
            self.handle = open(self.path, "a+", encoding="utf-8")  # noqa: SIM115
            fcntl.flock(self.handle.fileno(), fcntl.LOCK_EX)
        return self

    def __exit__(self, *_: object) -> None:
        if self.handle is not None:
            fcntl.flock(self.handle.fileno(), fcntl.LOCK_UN)
            self.handle.close()


def _apps() -> list[Path]:
    if not ROOT.exists():
        return []
    return sorted(
        (path for path in ROOT.iterdir() if path.is_dir() and (path / "manifest.json").exists()),
        key=lambda path: path.stat().st_mtime,
        reverse=True,
    )


def _resolve_app(explicit: str | None) -> Path:
    if not explicit:
        raise WorkflowError(
            "app-required",
            "要指定 --app <单据编号>（init 输出的 app）；不会自动挑旧单",
        )
    app_dir = ROOT / explicit
    if not (app_dir / "manifest.json").exists():
        raise WorkflowError(
            "app-not-found",
            f"找不到报销申请：{explicit}（当前目录是 {Path.cwd()}，换目录执行会看不到已有的申请）",
        )
    return app_dir


def _load(app_dir: Path) -> dict:
    return json.loads((app_dir / "manifest.json").read_text(encoding="utf-8"))


def _lifecycle(manifest: dict) -> str:
    value = str(manifest.get("lifecycle") or "").strip()
    if value in {"draft", "completed", "canceled", "superseded"}:
        return value
    return "completed" if manifest.get("status") == "filled" else "draft"


def _save(app_dir: Path, manifest: dict) -> None:
    manifest["updated_at"] = _now()
    _atomic(app_dir / "manifest.json", json.dumps(manifest, ensure_ascii=False, indent=2) + "\n")


def _sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def _normalize_exports(manifest: dict) -> list[dict]:
    exports = manifest.setdefault("exports", [])
    for index, item in enumerate(exports, start=1):
        item.setdefault("version", index)
        item.setdefault("superseded", False)
    return exports


def _deliveries(manifest: dict) -> list[dict]:
    return manifest.setdefault("deliveries", [])


def _split_addresses(values: list[str] | None, fallback=None) -> list[str]:
    raw: list[str] = []
    for value in values or []:
        raw.extend(re.split(r"[,;]", str(value)))
    if not raw and fallback:
        if isinstance(fallback, (list, tuple)):
            for value in fallback:
                raw.extend(re.split(r"[,;]", str(value)))
        else:
            raw.extend(re.split(r"[,;]", str(fallback)))
    result: list[str] = []
    for item in raw:
        address = item.strip()
        if not address:
            continue
        if not ADDRESS_RE.match(address):
            raise WorkflowError("invalid-address", f"邮箱地址格式不正确：{address}")
        result.append(address)
    return result


def _zip_name(name: str) -> str:
    cleaned = re.sub(r'[\x00-\x1f\\/:\u202a-\u202e\u2066-\u2069]', "_", Path(name).name).strip()
    return cleaned[:160] or "file"


def _money(value) -> str:
    try:
        return str(Decimal(str(value or "0").replace(",", "")).quantize(Decimal("0.01")))
    except (InvalidOperation, ValueError) as exc:
        raise WorkflowError("invalid-amount", f"金额无效：{value!r}") from exc


def _date(value) -> str:
    text = str(value or "").strip()
    for pattern in ("%Y-%m-%d", "%Y.%m.%d", "%Y/%m/%d", "%Y年%m月%d日"):
        try:
            date = dt.datetime.strptime(text, pattern).date()
            return f"{date.year}.{date.month}.{date.day}"
        except ValueError:
            continue
    return text


def _summary(fields: dict) -> str:
    item = re.sub(r"\*[^*\n]+\*", "", str(fields.get("item_name") or "")).strip()
    return re.sub(r"\s+", " ", item)[:80]


def _check_invoice_fields(fields: dict) -> None:
    """Reject self-inconsistent reads before they become a plausible-looking row.

    A wrong invoice number or an amount that does not sum up would silently
    produce a wrong document; failing here points the reader at the ticket
    instead of at a filled form.
    """
    if not str(fields.get("item_name") or "").strip():
        raise WorkflowError(
            "missing-item-name",
            "缺少商品名（item_name），无法生成摘要；补上 item_name 再 add",
        )
    number = str(fields.get("invoice_number") or "").replace(" ", "")
    if number and not (number.isdigit() and len(number) in {8, 20}):
        raise WorkflowError(
            "invoice-number-invalid",
            f"发票号码位数不对：{number}（应为 8 位纸质票号或 20 位数电票号），请核对票面或重拍",
        )
    total = fields.get("total_with_tax")
    net = fields.get("amount")
    tax = fields.get("tax_amount")
    if total and net and tax:
        try:
            if abs(Decimal(str(net)) + Decimal(str(tax)) - Decimal(str(total))) > Decimal("0.02"):
                raise WorkflowError(
                    "amount-mismatch",
                    f"金额不自洽：不含税 {net} + 税额 {tax} ≠ 价税合计 {total}，请核对票面",
                )
        except InvalidOperation as error:
            raise WorkflowError("amount-mismatch", f"金额不是数字：{error}") from error


def _row(fields: dict, applicant: str) -> dict:
    _check_invoice_fields(fields)
    special = str(fields.get("invoice_type") or "").strip() in {"专用发票", "增值税专用发票"}
    amount = _money(fields.get("total_with_tax") or fields.get("amount"))
    return {
        "date": _date(fields.get("issue_date")) or dt.date.today().strftime("%Y.%m.%d"),
        "applicant": applicant,
        "summary": _summary(fields),
        "amount": amount,
        "tax": _money(fields.get("tax_amount")) if special else "0.00",
        "subject": "",
        "project": "",
        "special_invoice": special,
        "is_red": bool(fields.get("is_red")) or amount.startswith("-"),
    }


def _validate_user_template(path: Path) -> None:
    source = path.expanduser()
    if not source.is_file():
        raise WorkflowError("template-not-found", f"找不到报销模板：{source}")
    if source.suffix.lower() != ".xlsx":
        raise WorkflowError("template-invalid", "报销模板必须是 .xlsx 文件")
    try:
        fill_form.validate_template(source)
    except fill_form.FormError as error:
        raise WorkflowError(error.code, error.message) from error


def attach_template(app_dir: Path, manifest: dict, source_path: Path, original_name: str | None = None) -> dict:
    """Copy and validate a conversation-uploaded template into the application."""
    source = source_path.expanduser()
    _validate_user_template(source)
    name = original_name or source.name
    stored_name = f"template_{_sanitize(name)}"
    if not stored_name.lower().endswith(".xlsx"):
        stored_name += ".xlsx"
    target = app_dir / stored_name
    if source.resolve() != target.resolve():
        shutil.copyfile(source, target)
    record = {"source": "user", "file": stored_name, "name": name}
    manifest["template"] = record
    return record


def store_user_template(app_id: str, source_path: Path, original_name: str | None = None) -> dict:
    """Attach a user-uploaded template to an existing application."""
    app_dir = _resolve_app(app_id)
    with _Lock(app_dir):
        manifest = _load(app_dir)
        record = attach_template(app_dir, manifest, source_path, original_name)
        _save(app_dir, manifest)
    return record


def _template_record(manifest: dict) -> dict:
    record = manifest.get("template")
    if isinstance(record, dict) and record.get("source") == "user":
        return {"source": "user", "name": record.get("name"), "file": record.get("file")}
    return {"source": "bundled", "name": TEMPLATE.name}


def _template_path(app_dir: Path, manifest: dict) -> Path:
    record = manifest.get("template")
    if isinstance(record, dict) and record.get("source") == "user" and record.get("file"):
        path = app_dir / str(record["file"])
        if path.is_file():
            return path
    return TEMPLATE


def _v_lens_post(path: Path, fields: list[tuple[str, str]]) -> dict:
    """POST one multipart request to V-Lens over the tenant socket."""
    if not SOCKET_PATH.exists():
        raise WorkflowError("v-lens-unavailable", "本地识别端点不可用，请检查 V-Lens 或改用云端识别")
    suffix = path.suffix.lower()
    media = {
        ".pdf": "application/pdf",
        ".png": "image/png",
        ".jpg": "image/jpeg",
        ".jpeg": "image/jpeg",
        ".webp": "image/webp",
        ".bmp": "image/bmp",
    }.get(suffix, "application/octet-stream")
    boundary = "----vh" + hashlib.sha256(os.urandom(16)).hexdigest()[:16]
    parts = [
        f"--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"{urllib.parse.quote(path.name)}\"\r\n"
        f"Content-Type: {media}\r\n\r\n".encode(),
        path.read_bytes(),
        b"\r\n",
    ]
    for name, value in fields:
        parts.append(
            f'--{boundary}\r\nContent-Disposition: form-data; name="{name}"\r\n\r\n{value}\r\n'.encode()
        )
    parts.append(f"--{boundary}--\r\n".encode())
    body = b"".join(parts)
    request = (
        f"POST {DOCUMENT_ENDPOINT} HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n"
        f"Content-Type: multipart/form-data; boundary={boundary}\r\n"
        f"Content-Length: {len(body)}\r\n\r\n"
    ).encode() + body
    with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as client:
        client.settimeout(180)
        client.connect(str(SOCKET_PATH))
        client.sendall(request)
        chunks = []
        while True:
            chunk = client.recv(65536)
            if not chunk:
                break
            chunks.append(chunk)
    head, _, payload = b"".join(chunks).partition(b"\r\n\r\n")
    status = int(head.split(b" ")[1]) if b" " in head else 0
    try:
        data = json.loads(payload.decode("utf-8"))
    except json.JSONDecodeError as exc:
        raise WorkflowError("v-lens-invalid", f"V-Lens 返回了非 JSON 响应（HTTP {status}）") from exc
    if status != 200:
        detail = data.get("detail") if isinstance(data, dict) else data
        raise WorkflowError("v-lens-failed", str(detail or f"V-Lens HTTP {status}"))
    if not isinstance(data, dict):
        raise WorkflowError("v-lens-invalid", "V-Lens 返回了无法解析的 JSON")
    return data


def _ocr_text(path: Path) -> str:
    """Return the complete OCR text from V-Lens' generic document endpoint."""
    if not _local_compute():
        raise WorkflowError(
            "local-compute-disabled",
            "本地算力（V-Lens）未开启，请先在 设置 → 模型 → 本地 OCR 中打开",
        )
    data = _v_lens_post(path, [("outputs", "text"), ("model", _model())])
    text = data.get("text")
    if not isinstance(text, str) or not text.strip():
        raise WorkflowError(
            "v-lens-empty-text",
            f"{path.name}：本地 OCR 没有返回文字，请确认文件清晰或改用云端识别",
        )
    return text.strip()


MANDATORY_FIELDS: tuple[str, ...] = ("invoice_number", "issue_date", "total_with_tax")


def _missing_mandatory(fields: dict) -> list[str]:
    """Required fields this read did not produce."""
    return [name for name in MANDATORY_FIELDS if not str(fields.get(name) or "").strip()]


def _pages(path: Path) -> int:
    if path.suffix.lower() == ".pdf":
        try:
            result = subprocess.run(["pdfinfo", str(path)], capture_output=True, text=True, timeout=10, check=False)
            match = re.search(r"^Pages:\s+(\d+)$", result.stdout, re.MULTILINE)
            if match:
                return max(1, int(match.group(1)))
        except (FileNotFoundError, subprocess.SubprocessError):
            pass
    return 1


def cmd_init(args) -> dict:
    applicant = (args.applicant or "").strip()
    if not applicant:
        raise WorkflowError("missing-applicant", "缺少报销人")
    config = _config()
    department = (args.department or "").strip() or str(config.get("department") or "").strip()
    category = (args.category or "").strip() or str(config.get("category") or "").strip()
    template_arg = getattr(args, "template", None)
    if template_arg:
        _validate_user_template(Path(template_arg))
    pending = [key for key, value in (("department", department), ("category", category)) if not value]
    app_id = f"{dt.date.today():%Y%m%d}-{_slug(applicant)}-{hashlib.sha256(os.urandom(8)).hexdigest()[:6]}"
    app_dir = ROOT / app_id
    if app_dir.exists():
        raise WorkflowError("app-exists", f"报销申请已存在：{app_id}")
    (app_dir / "materials").mkdir(parents=True)
    (app_dir / "out").mkdir(parents=True)
    manifest = {
        "id": app_id,
        "created_at": _now(),
        "updated_at": _now(),
        "status": "collecting",
        "lifecycle": "draft",
        "applicant": applicant,
        "department": (args.department or "").strip(),
        "category": (args.category or "").strip(),
        "materials": [],
        "form": {
            "department": department or None,
            "category": category or None,
            "pending": pending,
            "applicant": applicant,
            "filler": (args.filler or applicant).strip(),
            "fill_date": dt.date.today().isoformat(),
            "pages": None,
            "loan": "0.00",
            "rows": [],
        },
        "exports": [],
        "deliveries": [],
    }
    if template_arg:
        attach_template(app_dir, manifest, Path(template_arg))
    _save(app_dir, manifest)
    return {
        "ok": True,
        "app": app_id,
        "recognition": _recognition(),
        "department": department or None,
        "category": category or None,
        "pending": pending,
        "template": _template_record(manifest),
    }


def _extract_embedded_fields(path: Path) -> dict:
    """Fields from an official XBRL attachment (rai_issuer_*.xml).

    Railway e-tickets embed this XML and usually render without a usable text
    layer; one pdfdetach pass yields exact fields — no OCR, no rendering.
    Returns {} when the PDF carries no such attachment or pdfdetach is unavailable.
    """
    tmp = Path(tempfile.mkdtemp(prefix="vh-rai-"))
    try:
        try:
            subprocess.run(
                ["pdfdetach", "-saveall", "-o", str(tmp), str(path)],
                capture_output=True, text=True, timeout=30, check=False,
            )
        except (FileNotFoundError, subprocess.TimeoutExpired):
            return {}
        xmls = sorted(tmp.glob("rai_issuer_*.xml"))
        if not xmls:
            return {}
        xml = xmls[0].read_text(encoding="utf-8")

        def rai(name: str) -> str:
            m = re.search(rf"<rai:{name}[^>]*>([^<]*)</rai:{name}>", xml)
            return m.group(1).strip() if m else ""

        number = rai("ElectronicInvoiceRailwayETicketNumber")
        if not number:
            return {}
        fare = rai("Fare") or rai("TotalAmount")
        departure, destination = rai("DepartureStation"), rai("DestinationStation")
        item = "、".join(part for part in (
            rai("TypeOfVoucher"),
            f"{departure}—{destination}" if departure and destination else "",
            f"{rai('TrainNumber')}次" if rai("TrainNumber") else "",
        ) if part)
        return {
            "invoice_number": number,
            "invoice_type": "普通发票",
            "issue_date": rai("DateOfIssue").replace("-", "."),
            "seller_name": "中国国家铁路集团有限公司",
            "item_name": item or rai("TypeOfVoucher"),
            "total_with_tax": fare,
            "amount": fare,
            "tax_amount": "0.00",
        }
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


def cmd_text(args) -> dict:
    """One-call PDF text-layer probe: agents parse clean text directly when it
    carries the invoice fields, instead of rendering and reading an image."""
    source = Path(args.file).expanduser()
    if not source.is_file():
        raise WorkflowError("file-not-found", f"找不到文件：{source}")
    if source.suffix.lower() != ".pdf":
        raise WorkflowError("not-pdf", "text 只用于 PDF；图片票直接 read_image")
    try:
        result = subprocess.run(["pdftotext", "-layout", str(source), "-"], capture_output=True, text=True, timeout=30, check=False)
    except FileNotFoundError as error:
        raise WorkflowError("pdftotext-missing", "容器里没有 pdftotext；按 SKILL.md 走内嵌 XML 或 office_render") from error
    text = (result.stdout or "").strip()
    return {"ok": True, "file": source.name, "chars": len(text), "text": text[:4000]}


def cmd_ocr(args) -> dict:
    """Return the full local OCR text; the Session model extracts the fields."""
    source = Path(args.file).expanduser()
    if not source.is_file():
        raise WorkflowError("file-not-found", f"找不到文件：{source}")
    text = _ocr_text(source)
    return {"ok": True, "file": source.name, "chars": len(text), "text": text}


def cmd_add(args) -> dict:
    source = Path(args.file).expanduser()
    if not source.is_file():
        raise WorkflowError("file-not-found", f"找不到文件：{source}")
    app_dir = _resolve_app(args.app)
    sha = _sha256(source)
    _check_duplicate_other_apps(app_dir, sha)
    with _Lock(app_dir):
        manifest = _load(app_dir)
        for material in manifest["materials"]:
            if material["sha256"] == sha or (args.message_id and material.get("message_id") == args.message_id):
                return {"ok": True, "app": manifest["id"], "material": material["id"], "duplicate": True}
        # Attachments are stored as-is: no recognition, no field requirements.
        # 行程单、准驾证这类非发票走 --kind attachment，就不该被 OCR 拦下。
        if args.kind == "attachment":
            fields = {}
        elif args.fields_file:
            fields = json.loads(Path(args.fields_file).read_text(encoding="utf-8"))
        elif args.fields:
            fields = json.loads(args.fields)
        elif _recognition() == "local":
            # Railway e-tickets carry their own XBRL: exact fields in one
            # pdfdetach pass, before spending an OCR call on the PDF.
            embedded = _extract_embedded_fields(source)
            if embedded and not _missing_mandatory(embedded):
                fields = embedded
            else:
                raise WorkflowError(
                    "local-fields-required",
                    "当前是本地识别：先执行 ocr <文件> 获取全文，再由你解析字段并用 --fields '<json>' 或 --fields-file <文件> 传入",
                )
        else:
            raise WorkflowError("cloud-fields-required", "当前是云端识别：先读图/取字段，把字段 JSON 用 --fields '<json>' 或 --fields-file <文件> 传入")
        material_id = f"m{len(manifest['materials']) + 1}"
        stored = app_dir / "materials" / f"{sha[:16]}_{_sanitize(source.name)}"
        shutil.copyfile(source, stored)
        material = {
            "id": material_id,
            "file": str(stored.relative_to(app_dir)),
            "sha256": sha,
            "message_id": args.message_id,
            "kind": args.kind,
            "fields": fields,
        }
        manifest["materials"].append(material)
        if args.kind == "invoice":
            manifest["form"]["rows"].append(_row(fields, manifest["form"]["applicant"]))
        manifest["status"] = "needs_review"
        _save(app_dir, manifest)
        return {"ok": True, "app": manifest["id"], "material": material_id, "rows": len(manifest["form"]["rows"])}


def _invoice_materials(manifest: dict) -> list[dict]:
    return [material for material in manifest.get("materials") or [] if material.get("kind") == "invoice"]


def _mark_edited(manifest: dict) -> None:
    """Return an edited application to draft state so it can be completed again."""
    if _lifecycle(manifest) == "completed":
        manifest["lifecycle"] = "draft"
    manifest["status"] = "needs_review" if manifest["form"]["rows"] else "collecting"


def _check_duplicate_other_apps(app_dir: Path, sha: str) -> None:
    # 同一份票可能已收进另一笔进行中的申请；跨单拦截，避免重复报销。
    # 已完成、已取消或作废的申请保留原处供查看，但不再拦截新单。
    for other in sorted(ROOT.glob("*/manifest.json")):
        if other.parent == app_dir or other.parent.name.startswith("."):
            continue
        try:
            other_manifest = json.loads(other.read_text(encoding="utf-8"))
        except (json.JSONDecodeError, OSError):
            continue
        if _lifecycle(other_manifest) != "draft":
            continue
        for material in other_manifest.get("materials") or []:
            if material.get("sha256") == sha:
                raise WorkflowError(
                    "duplicate-in-other-app",
                    f"该文件已收进另一笔进行中的申请 {other.parent.name}（材料 {material.get('id')}）；先完成或取消那一笔，确需两笔都收再核对面额",
                )


def _parse_fields_payload(args) -> dict:
    fields_file = getattr(args, "fields_file", None)
    if fields_file:
        fields = json.loads(Path(fields_file).read_text(encoding="utf-8"))
    elif getattr(args, "fields", None):
        fields = json.loads(args.fields)
    else:
        raise WorkflowError("fields-required", "需要 --fields '<json>' 或 --fields-file <文件> 传入发票字段")
    if not isinstance(fields, dict):
        raise WorkflowError("fields-invalid", "字段 JSON 必须是对象")
    return fields


def _row_number(raw: int, manifest: dict) -> int:
    total = len(manifest["form"]["rows"])
    if raw < 1 or raw > total:
        raise WorkflowError("row-out-of-range", f"没有第 {raw} 张")
    return raw


def _remove_rows_locked(app_dir: Path, manifest: dict, rows: list[int]) -> list[dict]:
    """Delete invoice rows together with their materials and stored files."""
    form = manifest["form"]
    invoice_materials = _invoice_materials(manifest)
    unique = sorted({_row_number(raw, manifest) for raw in rows}, reverse=True)
    removed: list[dict] = []
    for raw in unique:
        index = raw - 1
        row = form["rows"].pop(index)
        material = None
        if index < len(invoice_materials):
            material = invoice_materials.pop(index)
        removed.append({"row": raw, "row_data": row, "material": material})
    for item in removed:
        material = item["material"]
        if material is not None:
            for position, candidate in enumerate(manifest["materials"]):
                if candidate is material:
                    del manifest["materials"][position]
                    break
    removed.reverse()
    for item in removed:
        material = item["material"]
        if material is None or not material.get("file"):
            continue
        stored = app_dir / str(material["file"])
        try:
            stored.unlink(missing_ok=True)
        except OSError:
            pass
    return removed


def cmd_remove(args) -> dict:
    app_dir = _resolve_app(args.app)
    with _Lock(app_dir):
        manifest = _load(app_dir)
        rows = args.row or []
        if not rows:
            raise WorkflowError("row-required", "remove 需要至少一个 --row")
        removed = _remove_rows_locked(app_dir, manifest, rows)
        _mark_edited(manifest)
        _save(app_dir, manifest)
        return {"ok": True, "app": manifest["id"], "removed": [item["row"] for item in removed], "form": manifest["form"]}


def cmd_replace(args) -> dict:
    source = Path(args.file).expanduser()
    if not source.is_file():
        raise WorkflowError("file-not-found", f"找不到文件：{source}")
    fields = _parse_fields_payload(args)
    _check_invoice_fields(fields)
    app_dir = _resolve_app(args.app)
    sha = _sha256(source)
    with _Lock(app_dir):
        manifest = _load(app_dir)
        row_number = _row_number(args.row, manifest)
        index = row_number - 1
        invoice_materials = _invoice_materials(manifest)
        if index >= len(invoice_materials):
            raise WorkflowError("material-missing", f"第 {row_number} 张没有对应的票据材料")
        for position, other_material in enumerate(invoice_materials):
            if other_material.get("sha256") != sha:
                continue
            if position == index:
                raise WorkflowError("duplicate-invoice", f"这张就是当前第 {row_number} 张；要重新识别请用重新识别")
            raise WorkflowError("duplicate-invoice", f"这张票已在本单第 {position + 1} 张，不重复入账")
        _check_duplicate_other_apps(app_dir, sha)
        material = invoice_materials[index]
        stored = app_dir / "materials" / f"{sha[:16]}_{_sanitize(source.name)}"
        shutil.copyfile(source, stored)
        old_file = app_dir / str(material["file"]) if material.get("file") else None
        old_fields = material.get("fields") or {}
        old_row = manifest["form"]["rows"][index]
        material.update({
            "file": str(stored.relative_to(app_dir)),
            "sha256": sha,
            "message_id": getattr(args, "message_id", None),
            "kind": "invoice",
            "fields": fields,
        })
        applicant = manifest["form"].get("applicant") or manifest.get("applicant") or ""
        new_row = _row(fields, applicant)
        new_row["project"] = old_row.get("project") or ""
        manifest["form"]["rows"][index] = new_row
        _mark_edited(manifest)
        _save(app_dir, manifest)
        if old_file is not None and old_file.resolve() != stored.resolve():
            try:
                old_file.unlink(missing_ok=True)
            except OSError:
                pass
        return {
            "ok": True,
            "app": manifest["id"],
            "row": row_number,
            "material": material["id"],
            "rows": len(manifest["form"]["rows"]),
            "old_fields": old_fields,
            "form": manifest["form"],
        }


def cmd_reocr(args) -> dict:
    fields = _parse_fields_payload(args)
    _check_invoice_fields(fields)
    app_dir = _resolve_app(args.app)
    with _Lock(app_dir):
        manifest = _load(app_dir)
        row_number = _row_number(args.row, manifest)
        index = row_number - 1
        invoice_materials = _invoice_materials(manifest)
        if index >= len(invoice_materials):
            raise WorkflowError("material-missing", f"第 {row_number} 张没有对应的票据材料")
        material = invoice_materials[index]
        old_fields = material.get("fields") or {}
        old_row = manifest["form"]["rows"][index]
        allowed = fill_form.subjects(_template_path(app_dir, manifest))
        subject = str(old_row.get("subject") or "")
        if subject not in allowed:
            subject = ""
        applicant = manifest["form"].get("applicant") or manifest.get("applicant") or ""
        new_row = _row(fields, applicant)
        new_row["subject"] = subject
        new_row["project"] = old_row.get("project") or ""
        material["fields"] = fields
        manifest["form"]["rows"][index] = new_row
        _mark_edited(manifest)
        _save(app_dir, manifest)
        return {
            "ok": True,
            "app": manifest["id"],
            "row": row_number,
            "material": material["id"],
            "rows": len(manifest["form"]["rows"]),
            "old_fields": old_fields,
            "subject": subject,
            "form": manifest["form"],
        }


def cmd_reopen(args) -> dict:
    app_dir = _resolve_app(args.app)
    with _Lock(app_dir):
        manifest = _load(app_dir)
        lifecycle = _lifecycle(manifest)
        if lifecycle == "completed":
            manifest["lifecycle"] = "draft"
            manifest["status"] = "needs_review"
            _save(app_dir, manifest)
            lifecycle = "draft"
        return {"ok": True, "app": manifest["id"], "lifecycle": lifecycle, "rows": len(manifest["form"]["rows"])}


def cmd_update(args) -> dict:
    app_dir = _resolve_app(args.app)
    with _Lock(app_dir):
        manifest = _load(app_dir)
        form = manifest["form"]
        for item in args.header or []:
            key, _, value = item.partition("=")
            if key not in {"department", "category", "applicant", "filler", "fill_date", "pages", "loan", "project"}:
                raise WorkflowError("unknown-field", f"不支持的表头字段：{key}")
            form[key] = value or None
            if key in {"department", "category"} and value.strip():
                form["pending"] = [item for item in form.get("pending", []) if item != key]
        rows_arg = args.row or []
        if args.field and not rows_arg:
            raise WorkflowError("row-required", "--field 要配合 --row 使用，一次只改一行")
        if len(rows_arg) > 1:
            raise WorkflowError("multiple-rows", "一次只能改一行：--row 只接受一个值，多行请分多次 update")
        if rows_arg:
            row_number = rows_arg[0]
            index = row_number - 1
            if index < 0 or index >= len(form["rows"]):
                raise WorkflowError("row-out-of-range", f"没有第 {row_number} 行")
            for item in args.field or []:
                key, _, value = item.partition("=")
                if key not in form["rows"][index]:
                    raise WorkflowError("unknown-field", f"不支持的明细字段：{key}")
                form["rows"][index][key] = value
        if args.remove_row:
            _remove_rows_locked(app_dir, manifest, args.remove_row)
            _mark_edited(manifest)
        _save(app_dir, manifest)
        return {"ok": True, "app": manifest["id"], "form": form}


def cmd_list(args) -> dict:
    items = []
    for app_dir in _apps():
        manifest = _load(app_dir)
        items.append(
            {
                "id": manifest["id"],
                "status": manifest.get("status"),
                "lifecycle": _lifecycle(manifest),
                "applicant": manifest.get("applicant"),
                "category": manifest.get("category"),
                "rows": len(manifest["form"]["rows"]),
                "updated_at": manifest.get("updated_at"),
            }
        )
    return {"ok": True, "items": items}


def cmd_show(args) -> dict:
    return {"ok": True, "manifest": _load(_resolve_app(args.app))}


def cmd_fill(args) -> dict:
    app_dir = _resolve_app(args.app)
    with _Lock(app_dir):
        manifest = _load(app_dir)
        template_arg = getattr(args, "template", None)
        if template_arg:
            attach_template(app_dir, manifest, Path(template_arg))
        form = manifest["form"]
        if not form["rows"]:
            raise WorkflowError("no-rows", "还没有明细行")
        if not form.get("category"):
            raise WorkflowError("missing-category", "还没有确认类别（init 时记在 pending 里，先向用户合并确认）")
        if not (form.get("department") or manifest.get("department")):
            raise WorkflowError("missing-department", "还没有报销部门，先向用户确认")
        pages = form.get("pages") or sum(_pages(app_dir / material["file"]) for material in manifest["materials"])
        project = str(form.get("project") or "").strip()
        rows = [
            {**row, "project": row.get("project") or project}
            for row in form["rows"]
        ]
        payload = {
            "department": form.get("department") or manifest.get("department") or "",
            "category": form.get("category") or "",
            "applicant": form.get("applicant") or manifest.get("applicant") or "",
            "filler": form.get("filler") or form.get("applicant") or "",
            "fill_date": form.get("fill_date") or dt.date.today().isoformat(),
            "pages": pages,
            "loan": form.get("loan") or "0.00",
            "project": project,
            "rows": rows,
        }
        input_path = app_dir / "input.json"
        _atomic(input_path, json.dumps(payload, ensure_ascii=False, indent=2) + "\n")
        output = app_dir / "out" / f"{_sanitize(payload['applicant'])}_{_sanitize(payload['category'])}_{dt.date.today():%Y%m%d}_费用报销单.xlsx"
        if output.exists():
            stem, suffix = output.stem, output.suffix
            version = 2
            while output.exists():
                output = app_dir / "out" / f"{stem}_v{version}{suffix}"
                version += 1
        template_path = _template_path(app_dir, manifest)
        template_record = _template_record(manifest)
        try:
            receipt = fill_form.fill(input_path, output, template_path)
        except fill_form.FormError as error:
            raise WorkflowError(error.code, error.message) from error
        manifest["status"] = "filled"
        manifest["lifecycle"] = "completed"
        manifest["template"] = template_record
        manifest["form"]["pages"] = pages
        exports = _normalize_exports(manifest)
        previous_version = int(exports[-1].get("version") or 0) if exports else 0
        version = previous_version + 1
        for item in exports:
            if int(item.get("version") or 0) < version and not item.get("superseded"):
                item["superseded"] = True
                item["superseded_by"] = version
                item["superseded_at"] = _now()
        deliveries = _deliveries(manifest)
        sent_before = False
        for delivery in deliveries:
            if int(delivery.get("version") or 0) < version:
                if delivery.get("method") == "email" and delivery.get("status") == "sent":
                    sent_before = True
                delivery["superseded"] = True
                delivery.setdefault("superseded_by", version)
        exports.append({
            "path": str(output.relative_to(app_dir)),
            "created_at": _now(),
            "sha256": _sha256(output),
            "version": version,
            "superseded": False,
        })
        _save(app_dir, manifest)
        return {
            "ok": True,
            "app": manifest["id"],
            "path": str(output),
            "version": version,
            "previous_version": previous_version or None,
            "sent_before": sent_before,
            "resend_required": sent_before,
            "receipt": receipt,
            "template": template_record,
        }


def _unique_zip_name(name: str, used: set[str]) -> str:
    candidate = _zip_name(name)
    if candidate not in used:
        used.add(candidate)
        return candidate
    stem, suffix = os.path.splitext(candidate)
    number = 2
    while f"{stem}-{number}{suffix}" in used:
        number += 1
    result = f"{stem}-{number}{suffix}"
    used.add(result)
    return result


def _mail_total(manifest: dict) -> str:
    total = Decimal("0")
    for row in (manifest.get("form") or {}).get("rows") or []:
        try:
            total += Decimal(str(row.get("amount") or "0").replace(",", ""))
        except (InvalidOperation, ValueError):
            continue
    return str(total.quantize(Decimal("0.01")))


def _mail_archive(app_dir: Path, manifest: dict, export_path: Path) -> tuple[bytes, list[dict]]:
    """Build the one approved ZIP: the filled xlsx first, then every source file.

    The openmail archive gate rejects nested paths, so every entry is flat and
    uniquely named; the xlsx stays first so Mail can preview the form table.
    """
    used: set[str] = set()
    entries: list[tuple[str, bytes]] = []
    xlsx_name = _unique_zip_name(export_path.name, used)
    entries.append((xlsx_name, export_path.read_bytes()))
    files_meta = [{"name": xlsx_name, "size": len(entries[0][1])}]
    for material in manifest.get("materials") or []:
        relative = material.get("file")
        if not relative:
            continue
        source = (app_dir / str(relative)).resolve()
        if app_dir.resolve() not in source.parents or not source.is_file():
            continue
        name = _unique_zip_name(source.name, used)
        data = source.read_bytes()
        entries.append((name, data))
        files_meta.append({"name": name, "size": len(data)})
    if len(entries) > ZIP_ENTRY_LIMIT:
        raise WorkflowError("archive-too-large", f"附件超过 {ZIP_ENTRY_LIMIT} 个文件，请精简后重试")
    if sum(len(data) for _, data in entries) > ZIP_UNCOMPRESSED_LIMIT:
        raise WorkflowError("archive-too-large", "附件解压后总大小超过 40 MB，无法通过邮件发送")
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as target:
        for name, data in entries:
            target.writestr(name, data)
    payload = buffer.getvalue()
    if len(payload) > MAIL_ZIP_LIMIT:
        raise WorkflowError(
            "archive-too-large",
            f"邮件附件 ZIP 为 {len(payload) / 1048576:.1f} MB，超过 16 MB 上限；可先用 V-Office 交付或减少发票",
        )
    return payload, files_meta


def _mail_payload(app_dir: Path, args) -> dict:
    manifest = _load(app_dir)
    exports = _normalize_exports(manifest)
    if _lifecycle(manifest) != "completed" or not exports:
        raise WorkflowError("not-filled", "还没有生成报销单 xlsx；先 fill 再发邮件")
    export = exports[-1]
    version = int(export.get("version") or 0)
    expected_version = getattr(args, "expected_version", None)
    if expected_version is not None and int(expected_version) != version:
        raise WorkflowError(
            "version-changed",
            f"报销单已更新为 v{version}，与确认的 v{expected_version} 不一致，未发送；请重新确认最新版本",
        )
    export_path = (app_dir / str(export.get("path") or "")).resolve()
    if app_dir.resolve() not in export_path.parents or not export_path.is_file():
        raise WorkflowError("export-missing", "找不到最新版本的报销单文件，请重新 fill")
    zip_bytes, files_meta = _mail_archive(app_dir, manifest, export_path)
    form = manifest.get("form") or {}
    applicant = str(form.get("applicant") or manifest.get("applicant") or "").strip()
    department = str(form.get("department") or manifest.get("department") or "").strip()
    category = str(form.get("category") or manifest.get("category") or "").strip()
    total = _mail_total(manifest)
    rows = len(form.get("rows") or [])
    settings = _mail_settings()
    sent_versions = {
        int(item.get("version") or 0)
        for item in _deliveries(manifest)
        if item.get("method") == "email" and item.get("status") == "sent"
    }
    resend = any(version_number < version for version_number in sent_versions)
    if resend and not args.to:
        raise WorkflowError(
            "recipient-required",
            "该单的旧版本已经发送过邮件；新版必须明确用 --to 指定收件人，不能沿用默认收件人或自动重发",
        )
    to = _split_addresses(args.to, settings.get("mail_to"))
    if not to:
        raise WorkflowError("missing-recipient", "缺少收件人：用 --to 指定，或先 config --mail-to 绑定默认财务邮箱")
    cc = _split_addresses(args.cc, settings.get("mail_cc"))
    bcc = _split_addresses(args.bcc, None)
    account = (args.account or str(settings.get("mail_account") or "")).strip() or None
    values = {
        "applicant": applicant,
        "department": department,
        "category": category,
        "total": total,
        "rows": rows,
        "app": manifest["id"],
        "version": version,
        "materials": len(files_meta) - 1,
        "date": dt.date.today().isoformat(),
        "date_compact": dt.date.today().strftime("%Y%m%d"),
    }
    if args.subject is None and not settings.get("mail_subject_template"):
        raise WorkflowError(
            "config-required",
            "未配置邮件主题模板：先 config --mail-subject-template，或用 --subject 指定主题",
        )
    if args.body is None and not settings.get("mail_body_template"):
        raise WorkflowError(
            "config-required",
            "未配置邮件正文模板：先 config --mail-body-template，或用 --body 指定正文",
        )
    try:
        subject = args.subject if args.subject is not None else str(settings["mail_subject_template"]).format(**values)
        body = args.body if args.body is not None else str(settings["mail_body_template"]).format(**values)
    except (KeyError, ValueError, IndexError) as error:
        raise WorkflowError("invalid-mail-template", f"邮件主题/正文模板占位符无效：{error}") from error
    subject = str(subject).strip()
    if not subject or re.search(r"[\r\n]", subject):
        raise WorkflowError("invalid-subject", "邮件主题不能为空，也不能包含换行")
    archive_name = _zip_name(subject + ".zip")
    if not archive_name.lower().endswith(".zip"):
        archive_name += ".zip"
    if len(archive_name) > 220:
        archive_name = archive_name[:216] + ".zip"
    request_args: dict = {
        "to": to,
        "subject": subject,
        "bodyText": body,
        "archive": {
            "name": archive_name,
            "base64": base64.b64encode(zip_bytes).decode("ascii"),
        },
    }
    if cc:
        request_args["cc"] = cc
    if bcc:
        request_args["bcc"] = bcc
    if account:
        request_args["accountId"] = account
    draft_id = getattr(args, "draft_id", None)
    if draft_id:
        request_args["draftId"] = draft_id
    return {
        "manifest": manifest,
        "version": version,
        "export_path": export_path,
        "to": to,
        "cc": cc,
        "bcc": bcc,
        "account": account,
        "subject": subject,
        "body": body,
        "total": total,
        "rows": rows,
        "resend": resend,
        "sent_versions": sorted(sent_versions),
        "archive_name": archive_name,
        "zip_bytes": zip_bytes,
        "files_meta": files_meta,
        "request_args": request_args,
    }


def cmd_mail(args) -> dict:
    """Prepare a reviewed reimbursement email for the openmail draft gate.

    Without ``--payload`` this returns a compact confirmation summary for the
    conversation. With ``--payload`` it emits the exact JSON request to pipe to
    the openmail command, so attachment bytes never enter the model context.
    """
    app_dir = _resolve_app(args.app)
    with _Lock(app_dir):
        info = _mail_payload(app_dir, args)
    bridge_available = mailbridge.is_available(getattr(args, "mail_command", None))
    if args.payload:
        if not bridge_available:
            raise WorkflowError(
                "openmail-unavailable",
                "当前环境未接入 openmail 邮箱，不能管道发送；去掉 --payload 运行 mail 获取 manual_package 并改走手动交付",
            )
        return {"action": "draft:update", "args": [info["request_args"]]}
    account = info["account"]
    probe = mailbridge.sender_status(getattr(args, "mail_command", None), account)
    mail_available = bool(probe["sender_ready"])
    result = {
        "ok": True,
        "mode": "preview",
        "app": info["manifest"]["id"],
        "version": info["version"],
        "export": str(info["export_path"]),
        "to": info["to"],
        "cc": info["cc"],
        "bcc": info["bcc"],
        "account": account,
        "subject": info["subject"],
        "body": info["body"],
        "total": info["total"],
        "rows": info["rows"],
        "resend": info["resend"],
        "sent_versions": info["sent_versions"],
        "mail_available": mail_available,
        "mail_bridge_available": probe["bridge_available"],
        "sender_ready": probe["sender_ready"],
        "archive": {
            "name": info["archive_name"],
            "size": len(info["zip_bytes"]),
            "files": info["files_meta"],
        },
        "next": "用户确认后，用 --payload 管道给 openmail 命令生成草稿，并在 Mail 中批准发送",
    }
    if not mail_available:
        manual_zip = info["export_path"].parent / info["archive_name"]
        manual_zip.write_bytes(info["zip_bytes"])
        result["manual_package"] = {
            "zip_path": str(manual_zip),
            "xlsx_path": str(info["export_path"]),
            "size": len(info["zip_bytes"]),
        }
        if bridge_available:
            reason = probe["message"] or str(probe["code"] or "发件邮箱未就绪")
            result["next"] = (
                f"openmail 桥接已接入，但发件邮箱未就绪（{reason}）：不要执行 --payload 管道发送。"
                "提示用户在 Mail 中添加或检查邮箱账户、核对发件账号后可重新运行 mail 预览；"
                "若用户选择手动发送，把 manual_package.zip_path 的 ZIP 文件交付给用户下载，并在对话里列出收件人、抄送、主题、正文请用户自行发邮件；"
                "手动交付用 delivery --method local --target <zip_path> 记录文件交付，不要记 method=email sent"
            )
        else:
            result["next"] = (
                "当前环境未接入邮箱：不要执行 --payload 管道发送或绕过 Mail 发 SMTP。"
                "把 manual_package.zip_path 的 ZIP 文件交付给用户下载，并在对话里列出收件人、抄送、主题、正文请用户自行发邮件；"
                "用 delivery --method local --target <zip_path> 记录文件交付，不要记 method=email sent"
            )
    return result


def _record_email_delivery(app_dir: Path, version: int, to: list[str], status: str, note: str = "") -> None:
    manifest = _load(app_dir)
    deliveries = _deliveries(manifest)
    record = {
        "id": f"d{len(deliveries) + 1}",
        "at": _now(),
        "method": "email",
        "target": ", ".join(to),
        "status": status,
        "version": version,
    }
    if note:
        record["note"] = note
    deliveries.append(record)
    _save(app_dir, manifest)


def cmd_send_mail(args) -> dict:
    """Send an IM-confirmed reimbursement email via the logged-in openmail account.

    Used only after the user explicitly confirms in chat; openmail sends directly
    without opening a desktop review window. Records delivery atomically here.
    """
    if not mailbridge.is_available(getattr(args, "mail_command", None)):
        raise WorkflowError(
            "openmail-unavailable",
            "当前环境没有可用的 Mail 邮箱服务（桌面 App 需在运行且已在 Mail 中登录邮箱），邮件未发送",
        )
    app_dir = _resolve_app(args.app)
    with _Lock(app_dir):
        info = _mail_payload(app_dir, args)
        if info["version"] in info["sent_versions"]:
            raise WorkflowError("already-sent", f"该报销单 v{info['version']} 已经通过邮件发送过，不会重复发送")
    request_args = dict(info["request_args"])
    request_args.pop("draftId", None)
    try:
        response = mailbridge.call(
            {"action": "reimbursement:send", "args": [request_args]},
            command=getattr(args, "mail_command", None),
            timeout=120,
        )
    except mailbridge.MailError as error:
        with _Lock(app_dir):
            _record_email_delivery(app_dir, info["version"], info["to"], "failed", str(error))
        code = error.code or "mail-failed"
        if code == "unsupported":
            raise WorkflowError("openmail-unsupported", "当前桌面 Mail 服务版本过旧不支持免弹窗直发，请更新并重启桌面 App 后再试") from error
        raise WorkflowError(code, str(error)) from error
    if response.get("status") == "cancelled":
        with _Lock(app_dir):
            _record_email_delivery(app_dir, info["version"], info["to"], "cancelled", "已取消")
        return {"ok": True, "status": "cancelled", "app": info["manifest"]["id"], "version": info["version"]}
    if response.get("status") != "sent":
        with _Lock(app_dir):
            _record_email_delivery(app_dir, info["version"], info["to"], "failed", "发送结果未确认")
        raise WorkflowError("send-unconfirmed", "Mail 服务未返回已发送状态，请到邮箱已发送核实，不要自动重发")
    note = f"from={response.get('from') or ''} messageId={response.get('messageId') or ''}".strip()
    with _Lock(app_dir):
        _record_email_delivery(app_dir, info["version"], info["to"], "sent", note)
    return {
        "ok": True,
        "status": "sent",
        "app": info["manifest"]["id"],
        "version": info["version"],
        "from": response.get("from") or info["account"],
        "to": info["to"],
        "message_id": response.get("messageId"),
    }


def cmd_delivery(args) -> dict:
    app_dir = _resolve_app(args.app)
    with _Lock(app_dir):
        manifest = _load(app_dir)
        exports = _normalize_exports(manifest)
        version = args.version
        if version is None:
            if not exports:
                raise WorkflowError("not-filled", "还没有生成报销单版本，无法记录交付")
            version = int(exports[-1].get("version") or 0)
        deliveries = _deliveries(manifest)
        record = {
            "id": f"d{len(deliveries) + 1}",
            "at": _now(),
            "method": args.method,
            "target": args.target or "",
            "status": args.status,
            "version": version,
        }
        if args.note:
            record["note"] = args.note
        deliveries.append(record)
        _save(app_dir, manifest)
        return {"ok": True, "app": manifest["id"], "delivery": record, "deliveries": len(deliveries)}


def cmd_config(args) -> dict:
    current = _config()
    changed = False
    if args.recognition:
        value = args.recognition.lower()
        if value not in {"local", "cloud"}:
            raise WorkflowError("invalid-recognition", "recognition 只能是 local 或 cloud")
        current["recognition"] = value
        current["localCompute"] = value == "local"
        current["invoiceOcr"] = value == "local"
        changed = True
    if args.model:
        current["model"] = args.model.strip() or "auto"
        changed = True
    for key in ("department", "category"):
        value = getattr(args, key)
        if value is not None:
            current[key] = value.strip() or None
            changed = True
    for arg_name, key in (
        ("mail_to", "mailTo"),
        ("mail_account", "mailAccount"),
        ("mail_subject_template", "mailSubjectTemplate"),
        ("mail_body_template", "mailBodyTemplate"),
        ("finance_account", "financeAccount"),
        ("finance_folder", "financeFolder"),
        ("finance_subject", "financeSubject"),
    ):
        value = getattr(args, arg_name, None)
        if value is not None:
            current[key] = value.strip() or None
            changed = True
    mail_cc = getattr(args, "mail_cc", None)
    if mail_cc is not None:
        addresses = [item.strip() for item in re.split(r"[,;]", mail_cc) if item.strip()]
        current["mailCc"] = addresses or None
        changed = True
    finance_limit = getattr(args, "finance_limit", None)
    if finance_limit is not None:
        try:
            parsed_limit = int(finance_limit)
        except ValueError as error:
            raise WorkflowError("invalid-finance-limit", "financeLimit 必须是 1-50 的整数") from error
        if parsed_limit < 1 or parsed_limit > 50:
            raise WorkflowError("invalid-finance-limit", "financeLimit 必须是 1-50 的整数")
        current["financeLimit"] = parsed_limit
        changed = True
    if changed:
        try:
            _atomic(CONFIG_PATH, json.dumps(current, ensure_ascii=False) + "\n")
        except OSError as error:
            raise WorkflowError(
                "config-read-only",
                f"配置目录不可写：{CONFIG_PATH}；用 init --department/--category 直接传值",
            ) from error
    settings = _mail_settings()
    return {
        "ok": True,
        "recognition": _recognition(),
        "localCompute": _local_compute(),
        "invoiceOcr": _invoice_ocr(),
        "model": _model(),
        "department": current.get("department"),
        "category": current.get("category"),
        "mailTo": settings["mail_to"],
        "mailCc": settings["mail_cc"],
        "mailAccount": settings["mail_account"],
        "mailSubjectTemplate": settings["mail_subject_template"],
        "mailBodyTemplate": settings["mail_body_template"],
        "financeAccount": settings["finance_account"],
        "financeFolder": settings["finance_folder"],
        "financeSubject": settings["finance_subject"],
        "financeLimit": settings["finance_limit"],
        "path": str(CONFIG_PATH),
    }


def cmd_extract(args) -> dict:
    """One-call field extraction from an embedded official ticket XML."""
    fields = _extract_embedded_fields(Path(args.file).expanduser())
    if not fields:
        raise WorkflowError("no-embedded-xml", "PDF 没有内嵌 rai_issuer XML；按 SKILL.md 走 office_render")
    return {"ok": True, "fields": fields}


def cmd_discard(args) -> dict:
    """Void one application in place: mark it canceled so its tickets no
    longer block a draft, keeping every file under its original directory."""
    app_dir = _resolve_app(args.app)
    with _Lock(app_dir):
        manifest = _load(app_dir)
        manifest["lifecycle"] = "canceled"
        manifest["canceled_at"] = _now()
        _save(app_dir, manifest)
    return {"ok": True, "discarded": app_dir.name, "path": str(app_dir), "lifecycle": "canceled"}


def _missing(form: dict) -> list[str]:
    """Fields ``fill`` would refuse, so one ``status`` call lists every question."""
    missing = []
    if not form.get("department"):
        missing.append("department")
    if not form.get("category"):
        missing.append("category")
    for number, row in enumerate(form.get("rows") or [], start=1):
        if not str(row.get("subject") or "").strip():
            missing.append(f"row-{number}-subject")
    return missing


def cmd_status(args) -> dict:
    """Everything an agent needs before touching invoices: config, apps, and
    the latest application's form — one call instead of three probes."""
    config = _config()
    apps = []
    for app_dir in _apps():
        try:
            manifest = _load(app_dir)
        except (json.JSONDecodeError, OSError) as error:
            apps.append({"id": app_dir.name, "error": str(error)})
            continue
        form = manifest.get("form") or {}
        exports = _normalize_exports(manifest)
        deliveries = manifest.get("deliveries") or []
        lifecycle = _lifecycle(manifest)
        if lifecycle == "canceled":
            state = "已取消"
        elif any(item.get("status") == "sent" for item in deliveries):
            state = "已交付"
        elif manifest.get("status") == "filled" or lifecycle == "completed":
            state = "已生成"
        elif _missing(form):
            state = "待补资料"
        else:
            state = "草稿"
        apps.append({
            "id": manifest["id"],
            "status": manifest.get("status"),
            "lifecycle": lifecycle,
            "state": state,
            "applicant": manifest.get("applicant"),
            "department": form.get("department") or manifest.get("department"),
            "category": form.get("category") or manifest.get("category"),
            "materials": len(manifest.get("materials") or []),
            "rows": len(form.get("rows") or []),
            "pending": form.get("pending") or [],
            "missing": _missing(form),
            "template": _template_record(manifest),
            "version": int(exports[-1].get("version") or 0) if exports else None,
            "exports": len(exports),
            "deliveries": deliveries,
            "sent_email_versions": sorted({
                int(item.get("version") or 0)
                for item in deliveries
                if item.get("method") == "email" and item.get("status") == "sent"
            }),
            "updated_at": manifest.get("updated_at"),
        })
    return {
        "ok": True,
        "config": config,
        "config_path": str(CONFIG_PATH),
        "recognition": _recognition(),
        "localCompute": _local_compute(),
        "invoiceOcr": _invoice_ocr(),
        "writable": {
            "root": os.access(ROOT if ROOT.exists() else ROOT.parent, os.W_OK),
            "config": os.access(CONFIG_PATH.parent, os.W_OK),
        },
        "apps": apps,
    }


def cmd_subjects(args) -> dict:
    """The subject list the chosen template validates against."""
    app_id = getattr(args, "app", None)
    if app_id:
        app_dir = _resolve_app(app_id)
        manifest = _load(app_dir)
        return {"ok": True, "subjects": fill_form.subjects(_template_path(app_dir, manifest))}
    return {"ok": True, "subjects": fill_form.subjects(TEMPLATE)}


def cmd_flow(args) -> dict:
    """Slot-based IM conversation turn driven by model-extracted intents."""
    import flow  # noqa: PLC0415 - flow imports this module's helpers

    return flow.handle(
        chat=args.chat or "",
        entry=bool(args.entry),
        cancel=bool(args.cancel),
        done=bool(args.done),
        template=args.template,
        headers=args.header or [],
        files=args.file or [],
        fields=args.fields or [],
        subjects=args.subject or [],
        choices=args.choice or [],
        removes=args.remove or [],
        replaces=args.replace or [],
        reocrs=args.reocr or [],
        reopen=bool(args.reopen),
        message_id=args.message_id,
    )


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser()
    sub = parser.add_subparsers(dest="command", required=True)

    config = sub.add_parser("config")
    config.add_argument("--recognition", choices=["local", "cloud"])
    config.add_argument("--model")
    config.add_argument("--department", help="默认报销部门；空字符串清除")
    config.add_argument("--category", help="默认类别；空字符串清除")
    config.add_argument("--mail-to", help="默认财务收件人；空字符串清除")
    config.add_argument("--mail-cc", help="默认抄送，逗号分隔；空字符串清除")
    config.add_argument("--mail-account", help="默认发件邮箱账号；空字符串清除")
    config.add_argument("--mail-subject-template", help="邮件主题模板，占位符 {applicant} {date} {category} {department} {total} {rows} {app} {version}")
    config.add_argument("--mail-body-template", help="邮件正文模板，支持同样的占位符；空字符串清除")
    config.add_argument("--finance-account", help="财务读取邮箱账号；空字符串清除")
    config.add_argument("--finance-folder", help="财务扫描文件夹；空字符串清除")
    config.add_argument("--finance-subject", help="财务报销邮件主题关键字；空字符串清除")
    config.add_argument("--finance-limit", help="财务单次最多读取邮件数（1-50）")
    config.set_defaults(handler=cmd_config)

    init = sub.add_parser("init")
    init.add_argument("--applicant", required=True)
    init.add_argument("--department")
    init.add_argument("--category")
    init.add_argument("--filler")
    init.add_argument("--template", help="用户在对话里上传的报销单模板 .xlsx 路径")
    init.set_defaults(handler=cmd_init)

    add = sub.add_parser("add")
    add.add_argument("file")
    add.add_argument("--app")
    add.add_argument("--fields-file")
    add.add_argument("--fields", help="字段 JSON 内联，免落盘")
    add.add_argument("--kind", default="invoice", choices=["invoice", "attachment"])
    add.add_argument("--message-id")
    add.set_defaults(handler=cmd_add)

    update = sub.add_parser("update")
    update.add_argument("--app")
    update.add_argument("--header", action="append")
    update.add_argument("--row", type=int, action="append")
    update.add_argument("--field", action="append")
    update.add_argument("--remove-row", type=int, action="append")
    update.set_defaults(handler=cmd_update)

    listing = sub.add_parser("list")
    listing.set_defaults(handler=cmd_list)

    subjects = sub.add_parser("subjects", help="打印模板允许的报销科目清单")
    subjects.add_argument("--app", help="指定申请，按其使用/上传的模板返回科目；省略用内置模板")
    subjects.set_defaults(handler=cmd_subjects)

    text = sub.add_parser("text", help="只探测 PDF 文本层；读不到时由调用方按 SKILL.md 走内嵌 XML 或渲染")
    text.add_argument("file")
    text.set_defaults(handler=cmd_text)

    ocr = sub.add_parser("ocr", help="本地 OCR：经 V-Lens 通用接口返回全文，由模型解析字段")
    ocr.add_argument("file")
    ocr.set_defaults(handler=cmd_ocr)

    extract = sub.add_parser("extract", help="解包内嵌官方 XML（铁路电子客票）直接出字段")
    extract.add_argument("file")
    extract.set_defaults(handler=cmd_extract)

    status = sub.add_parser("status", help="一条看全：识别配置 + 全部申请 + 待定项")
    status.add_argument("--app")
    status.set_defaults(handler=cmd_status)

    discard = sub.add_parser("discard", help="作废一笔申请：原位标记为 canceled，文件保留，不再拦截新单")
    discard.add_argument("--app")
    discard.set_defaults(handler=cmd_discard)

    show = sub.add_parser("show")
    show.add_argument("--app")
    show.set_defaults(handler=cmd_show)

    fill = sub.add_parser("fill")
    fill.add_argument("--app")
    fill.add_argument("--template", help="用户在对话里上传的报销单模板 .xlsx 路径")
    fill.set_defaults(handler=cmd_fill)

    remove = sub.add_parser("remove", help="撤回单张发票：同时删除明细行、材料和已存文件")
    remove.add_argument("--app")
    remove.add_argument("--row", type=int, action="append", required=True)
    remove.set_defaults(handler=cmd_remove)

    replace = sub.add_parser("replace", help="用新发票替换指定明细行，清空该行科目")
    replace.add_argument("file")
    replace.add_argument("--app")
    replace.add_argument("--row", type=int, required=True)
    replace.add_argument("--fields-file")
    replace.add_argument("--fields", help="字段 JSON 内联")
    replace.add_argument("--message-id")
    replace.set_defaults(handler=cmd_replace)

    reocr = sub.add_parser("reocr", help="用重新识别的字段更新指定明细行，保留合法科目")
    reocr.add_argument("--app")
    reocr.add_argument("--row", type=int, required=True)
    reocr.add_argument("--fields-file")
    reocr.add_argument("--fields", help="字段 JSON 内联")
    reocr.set_defaults(handler=cmd_reocr)

    reopen = sub.add_parser("reopen", help="重新打开已完成的申请，回到草稿状态以便修改")
    reopen.add_argument("--app")
    reopen.set_defaults(handler=cmd_reopen)

    flow = sub.add_parser("flow", help="IM /报销 槽位状态机：agent 传入结构化意图，返回固定回复")
    flow.add_argument("--chat", help="聊天标识；同一聊天只维护当前一笔报销流程")
    flow.add_argument("--template", help="用户在对话里上传的报销单模板 .xlsx 路径；未上传则用内置模板")
    flow.add_argument("--entry", action="store_true", help="用户发送 /报销：开始或重开当前报销流程")
    flow.add_argument("--cancel", action="store_true", help="用户取消本轮报销")
    flow.add_argument("--done", action="store_true", help="用户表示发票已发完")
    flow.add_argument("--reopen", action="store_true", help="用户要修改已出单的上一笔报销单")
    flow.add_argument("--header", action="append", default=[], help="表头槽位 key=value，可重复")
    flow.add_argument("--file", action="append", default=[], help="入站文件本地路径，可重复")
    flow.add_argument("--fields", action="append", default=[], help="与 --file/--reocr 对齐的字段 JSON，可重复")
    flow.add_argument("--subject", action="append", default=[], help="科目槽位 行号=科目，可重复")
    flow.add_argument("--choice", action="append", default=[], help="科目候选 行号=标签:科目1|科目2，可重复")
    flow.add_argument("--remove", action="append", default=[], help="要撤回的行号，可重复")
    flow.add_argument("--replace", action="append", default=[], help="与 --file 对齐：替换的行号，空串表示新增")
    flow.add_argument("--reocr", action="append", default=[], help="要重新识别的行号，可重复")
    flow.add_argument("--message-id", help="入站消息 id，用于重投幂等")
    flow.set_defaults(handler=cmd_flow)

    mail = sub.add_parser("mail", help="生成报销邮件草稿请求（管道给 openmail），用户需在 Mail 批准")
    mail.add_argument("--app")
    mail.add_argument("--to", action="append", help="收件人，可重复或逗号分隔；缺省用配置 mailTo")
    mail.add_argument("--cc", action="append", help="抄送，可重复或逗号分隔；缺省用配置 mailCc")
    mail.add_argument("--bcc", action="append", help="密送，可重复或逗号分隔")
    mail.add_argument("--subject", help="邮件主题；缺省按配置 mailSubjectTemplate 生成")
    mail.add_argument("--body", help="邮件正文；缺省按配置 mailBodyTemplate 生成")
    mail.add_argument("--account", help="默认发件账号邮箱；缺省用配置 mailAccount")
    mail.add_argument("--draft-id", help="修订已有草稿时传入上一版 draftId")
    mail.add_argument("--payload", action="store_true", help="输出可直接管道给 openmail 命令的 JSON 请求")
    mail.add_argument("--mail-command", help="openmail 命令覆盖（默认自动检测已安装的 openmail 技能）")
    mail.set_defaults(handler=cmd_mail)

    send_mail = sub.add_parser("send-mail", help="IM 文字确认后通过已登录 Mail 邮箱直接发送（不弹桌面窗口），自动记录邮件交付")
    send_mail.add_argument("--app")
    send_mail.add_argument("--version", dest="expected_version", type=int, required=True, help="preview 确认的版本号，不一致则拒绝发送")
    send_mail.add_argument("--to", action="append", help="收件人，可重复或逗号分隔，与 mail 参数一致")
    send_mail.add_argument("--cc", action="append", help="抄送，可重复或逗号分隔")
    send_mail.add_argument("--bcc", action="append", help="密送，可重复或逗号分隔")
    send_mail.add_argument("--account", help="发件邮箱账号，须为 Mail 已登录账户")
    send_mail.add_argument("--subject", help="邮件主题，与 preview 一致")
    send_mail.add_argument("--body", help="邮件正文，与 preview 一致")
    send_mail.add_argument("--mail-command", help="openmail 命令覆盖")
    send_mail.set_defaults(handler=cmd_send_mail)

    delivery = sub.add_parser("delivery", help="记录一次交付（本地 / V-Office / 邮件）与版本")
    delivery.add_argument("--app")
    delivery.add_argument("--method", choices=["local", "voffice", "email"], required=True)
    delivery.add_argument("--target", help="交付对象：路径、云端文件名或收件人邮箱")
    delivery.add_argument("--status", choices=["pending", "sent", "failed", "cancelled"], default="sent")
    delivery.add_argument("--version", type=int, help="对应导出版本号；缺省为最新版本")
    delivery.add_argument("--note")
    delivery.set_defaults(handler=cmd_delivery)

    args = parser.parse_args(argv)
    try:
        result = args.handler(args)
    except WorkflowError as error:
        print(json.dumps({"ok": False, "code": error.code, "errors": [error.message]}, ensure_ascii=False))
        return 2
    print(json.dumps(result, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
