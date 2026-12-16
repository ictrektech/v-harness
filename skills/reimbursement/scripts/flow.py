#!/usr/bin/env python3
"""Slot-based IM conversation engine for the `/报销` entry.

The engine owns persisted slots, validation, prompt rendering and export. The
model owns language understanding: it translates the user's message into
structured slot updates (header fields, invoice files/fields, subject answers,
completion/cancel intents) and chooses subject candidates from the policy.
Off-script messages simply leave the slots untouched and re-render the current
prompt, so the conversation always comes back to where it was.
"""

from __future__ import annotations

import hashlib
import json
import shutil
from contextlib import contextmanager
from pathlib import Path
from types import SimpleNamespace

import fill_form
import reimbursement as rh

try:
    import fcntl
except ImportError:  # pragma: no cover
    fcntl = None

INVOICE_SUFFIXES = {".pdf", ".jpg", ".jpeg", ".png", ".webp", ".bmp", ".heic", ".tif", ".tiff"}
HEADER_KEYS = {"applicant", "department", "project", "category"}
CN_NUM = {1: "一", 2: "二", 3: "三", 4: "四", 5: "五", 6: "六", 7: "七", 8: "八", 9: "九", 10: "十"}


def _state_dir() -> Path:
    return rh.ROOT / ".flow"


def _state_path(chat: str) -> Path:
    key = (chat or "").strip()
    slug = "default" if not key or key == "default" else hashlib.sha256(key.encode("utf-8")).hexdigest()[:16]
    return _state_dir() / f"{slug}.json"


def _fresh_state(chat: str, seen: dict | None = None, template: dict | None = None) -> dict:
    return {
        "chat": chat or "default",
        "active": True,
        "app": None,
        "template": dict(template) if isinstance(template, dict) else None,
        "header": {"applicant": "", "department": "", "project": "", "category": None},
        "set": [],
        "opening_sent": False,
        "pending_lines": [],
        "local_ocr": {},
        "collect_done": False,
        "choices": {},
        "queued": [],
        "seen": seen or {},
    }


def _load_state(chat: str) -> dict | None:
    try:
        return json.loads(_state_path(chat).read_text(encoding="utf-8"))
    except (FileNotFoundError, json.JSONDecodeError, OSError):
        return None


@contextmanager
def _locked(chat: str):
    directory = _state_dir()
    directory.mkdir(parents=True, exist_ok=True)
    handle = open(directory / f"{_state_path(chat).stem}.lock", "a+", encoding="utf-8")  # noqa: SIM115
    try:
        if fcntl is not None:
            fcntl.flock(handle.fileno(), fcntl.LOCK_EX)
        yield
    finally:
        if fcntl is not None:
            fcntl.flock(handle.fileno(), fcntl.LOCK_UN)
        handle.close()


def _save(state: dict, result: dict, message_id: str | None, cache: bool) -> dict:
    if cache and message_id:
        seen = state.setdefault("seen", {})
        seen[message_id] = result
        while len(seen) > 50:
            seen.pop(next(iter(seen)))
    result.setdefault("app", state.get("app"))
    rh._atomic(_state_path(state["chat"]), json.dumps(state, ensure_ascii=False, indent=2) + "\n")
    return result


def _state_template_path(state: dict | None) -> Path | None:
    if not isinstance(state, dict):
        return None
    record = state.get("template")
    if not isinstance(record, dict):
        return None
    path = record.get("path")
    if not path:
        return None
    candidate = Path(str(path))
    return candidate if candidate.is_file() else None


def _allowed_subjects(state: dict | None = None) -> list[str]:
    template = _state_template_path(state)
    return fill_form.subjects(template or rh.TEMPLATE)


def _allowed_categories(state: dict | None = None) -> list[str]:
    template = _state_template_path(state)
    return fill_form.categories(template or rh.TEMPLATE)


def _validate_template_source(path: Path) -> None:
    source = path.expanduser()
    if not source.is_file():
        raise rh.WorkflowError("template-not-found", f"找不到报销模板：{source}")
    if source.suffix.lower() != ".xlsx":
        raise rh.WorkflowError("template-invalid", "报销模板必须是 .xlsx 文件")
    try:
        fill_form.validate_template(source)
    except fill_form.FormError as error:
        raise rh.WorkflowError(error.code, error.message) from error


def _apply_template_upload(state: dict, template_path: str | None) -> None:
    if not template_path:
        return
    source = Path(template_path).expanduser()
    _validate_template_source(source)
    directory = _state_dir()
    directory.mkdir(parents=True, exist_ok=True)
    target = directory / f"{_state_path(state['chat']).stem}-template.xlsx"
    if source.resolve() != target.resolve():
        shutil.copyfile(source, target)
    record = {"path": str(target), "name": source.name}
    state["template"] = record
    if state.get("app"):
        rh.store_user_template(state["app"], target, record["name"])


def _header_complete(state: dict) -> bool:
    header = state["header"]
    return bool(header.get("applicant") and header.get("department") and "project" in state.get("set", []))


OPENING_PROMPT = (
    "开始报销，共 4 步：基本信息 → 发票 → 科目 → 生成报销单。\n"
    "顺序不限，想到什么先发什么。\n\n"
    "先发发票图片/PDF，或告诉我报销人和部门（有项目一起说，没有项目回「无」）。\n"
    "有特殊要求（如项目归属、某张票的科目）也可以一起说。"
)

HEADER_LABELS = {"applicant": "报销人", "department": "部门", "project": "项目"}


def _header_values(state: dict, keys: list[str]) -> list[str]:
    parts = []
    for key in keys:
        value = state["header"].get(key) or ""
        if key == "project" and not value:
            value = "无"
        parts.append(f"{HEADER_LABELS[key]} {value}")
    return parts


def _header_prompt(state: dict) -> tuple[str, bool]:
    """Return the missing-header prompt and whether it is project-only."""
    header = state["header"]
    missing: list[str] = []
    if not header.get("applicant"):
        missing.append("报销人")
    if not header.get("department"):
        missing.append("部门")
    if "project" not in state.get("set", []):
        missing.append("项目")
    if not missing:
        return "", False
    if missing == ["项目"]:
        return "项目填什么？没有就回「无」；有特殊要求一起说。", True
    if "报销人" in missing and "部门" in missing:
        return "还差基本信息：报销人、部门（项目没有回「无」）。", False
    return f"还差：{'、'.join(missing)}（项目没有回「无」）。", False


def _update_app_header(state: dict, key: str, value: str) -> None:
    app = state.get("app")
    if not app:
        return
    rh.cmd_update(SimpleNamespace(app=app, header=[f"{key}={value}"], row=None, field=None, remove_row=None))


def _resolve_category(state: dict) -> str | None:
    header = state["header"]
    allowed = _allowed_categories(state)
    if header.get("category") in allowed:
        return header["category"]
    configured = rh._config().get("category")
    if configured in allowed:
        return configured
    return None


def _parse_header_args(items: list[str], state: dict | None = None) -> dict[str, str]:
    updates: dict[str, str] = {}
    for item in items:
        key, sep, value = item.partition("=")
        key = key.strip()
        if not sep or key not in HEADER_KEYS:
            raise rh.WorkflowError("invalid-header", f"表头参数应为 applicant=张三 这类形式，收到：{item!r}")
        updates[key] = value.strip()
    if "category" in updates and updates["category"] not in _allowed_categories(state):
        raise rh.WorkflowError(
            "invalid-category",
            f"类别只能是：{'、'.join(_allowed_categories(state))}。请从中选一个，或说取消。",
        )
    return updates


def _apply_header(state: dict, updates: dict[str, str]) -> bool:
    changed = False
    allowed = _allowed_categories(state)
    for key, value in updates.items():
        if key in {"applicant", "department"} and not value:
            raise rh.WorkflowError("invalid-header", f"{key} 不能为空")
        if key == "category" and value not in allowed:
            raise rh.WorkflowError(
                "invalid-category",
                f"类别只能是：{'、'.join(allowed)}。请从中选一个，或说取消。",
            )
    for key, value in updates.items():
        state["set"] = sorted(set(state["set"]) | {key})
        if state["header"].get(key) != value:
            state["header"][key] = value
            changed = True
            if state.get("app"):
                _update_app_header(state, key, value)
    return changed


def _inbox_dir(state: dict) -> Path:
    return _state_dir() / f"{_state_path(state['chat']).stem}-inbox"


def _inbox_path(state: dict, path: Path) -> Path:
    directory = _inbox_dir(state)
    directory.mkdir(parents=True, exist_ok=True)
    digest = rh._sha256(path)[:16]
    safe = "".join("_" if char in "\x00/\\" else char for char in path.name)[:120] or "file"
    target = directory / f"{digest}_{safe}"
    shutil.copyfile(path, target)
    return target


def _cleanup_inbox(state: dict) -> None:
    shutil.rmtree(_inbox_dir(state), ignore_errors=True)


def _display_invoice(fields: dict) -> str:
    seller = str(fields.get("seller_name") or "").strip() or rh._summary(fields) or "未知商家"
    amount = fields.get("total_with_tax") or fields.get("amount")
    return f"{seller} ¥{rh._money(amount)}"


def _add_prepared(state: dict, entry: dict) -> str:
    kind = entry["kind"]
    name = entry["name"]
    app = state["app"]
    if not app:
        queued = state.setdefault("queued", [])
        sha = entry["sha256"]
        if any(item.get("sha256") == sha for item in queued):
            return "这张已经收过了（重复票），不重复入账。"
        stored = _inbox_path(state, Path(entry["path"]))
        queued.append({**entry, "inbox": str(stored)})
        if kind == "attachment":
            return f"已收材料：{name}。"
        count = sum(1 for item in queued if item["kind"] == "invoice")
        return f"已收第 {count} 张：{_display_invoice(entry['fields'])}。"
    args = SimpleNamespace(
        file=str(entry["path"]),
        app=app,
        fields=json.dumps(entry["fields"], ensure_ascii=False) if kind == "invoice" else None,
        fields_file=None,
        kind=kind,
        message_id=entry["message_id"],
    )
    try:
        result = rh.cmd_add(args)
    except rh.WorkflowError as error:
        if error.code == "duplicate-in-other-app":
            return "这张票据已收进另一笔报销单，未重复入账。"
        return f"这张没加进去：{error.message}"
    if result.get("duplicate"):
        return "这张已经收过了（重复票），不重复入账。"
    if kind == "attachment":
        return f"已收材料：{name}。"
    return f"已收第 {result['rows']} 张：{_display_invoice(entry['fields'])}。"


def _flush_queued(state: dict) -> list[str]:
    notes: list[str] = []
    for entry in state.get("queued") or []:
        inbox = entry.get("inbox")
        item = {**entry, "path": str(inbox) if inbox else entry["path"]}
        note = _add_prepared(state, item)
        if "没加进去" in note or "未重复入账" in note or "重复票" in note:
            notes.append(note)
        if inbox:
            Path(inbox).unlink(missing_ok=True)
    state["queued"] = []
    return notes


def _ensure_app(state: dict) -> tuple[list[str], bool]:
    """Create the application once header and category are known."""
    if state.get("app") or not _header_complete(state):
        return [], True
    category = _resolve_category(state)
    if not category:
        return [], False
    header = state["header"]
    state["header"]["category"] = category
    result = rh.cmd_init(SimpleNamespace(
        applicant=header["applicant"],
        department=header["department"],
        category=category,
        filler=None,
    ))
    state["app"] = result["app"]
    if header.get("project"):
        _update_app_header(state, "project", header["project"])
    template_path = _state_template_path(state)
    if isinstance(state.get("template"), dict) and template_path is not None:
        rh.store_user_template(state["app"], template_path, state["template"].get("name"))
    return _flush_queued(state), True


def _row_views(manifest: dict) -> list[dict]:
    invoice_fields = [
        material.get("fields") or {}
        for material in manifest.get("materials") or []
        if material.get("kind") == "invoice"
    ]
    views = []
    for index, row in enumerate(manifest["form"]["rows"], start=1):
        fields = invoice_fields[index - 1] if index - 1 < len(invoice_fields) else {}
        views.append({"index": index, "row": row, "fields": fields})
    return views


def _pending_subject_rows(manifest: dict) -> list[dict]:
    return [
        view for view in _row_views(manifest)
        if not str(view["row"].get("subject") or "").strip()
    ]


def _row_info(view: dict) -> dict:
    fields = view["fields"]
    row = view["row"]
    return {
        "row": view["index"],
        "summary": str(row.get("summary") or ""),
        "seller_name": str(fields.get("seller_name") or ""),
        "item_name": str(fields.get("item_name") or ""),
        "amount": str(row.get("amount") or ""),
    }


def _choice_rows(state: dict, pending: list[dict], allowed: list[str]) -> tuple[list[str], list[dict]]:
    """Return rendered lines for stored choices and rows still needing choices."""
    lines: list[str] = []
    missing: list[dict] = []
    for view in pending:
        stored = (state.get("choices") or {}).get(str(view["index"]))
        subjects = [subject for subject in (stored or {}).get("subjects", []) if subject in allowed]
        if not stored or not subjects:
            missing.append(_row_info(view))
            continue
        label = str(stored.get("label") or "费用")
        info = _row_info(view)
        title = info["seller_name"] or info["summary"] or "发票"
        amount = f" ¥{info['amount']}" if info.get("amount") else ""
        options = " / ".join(f"{index} {subject}" for index, subject in enumerate(subjects, start=1))
        lines.append(f"{view['index']}）{title}{amount}｜{label}：{options}")
    return lines, missing


def _rows_total(rows: list[dict]) -> str:
    from decimal import Decimal, InvalidOperation

    total = Decimal("0")
    for row in rows:
        try:
            total += Decimal(str(row.get("amount") or "0").replace(",", ""))
        except (InvalidOperation, ValueError):
            continue
    return rh._money(total)


def _apply_subjects(state: dict, manifest: dict, items: list[str]) -> None:
    allowed = _allowed_subjects(state)
    views = {view["index"]: view for view in _row_views(manifest)}
    validated: list[tuple[int, str]] = []
    for item in items:
        row_raw, sep, subject = item.partition("=")
        if not sep:
            raise rh.WorkflowError("invalid-subject", f"科目参数应为 行号=科目，收到：{item!r}")
        try:
            row_index = int(row_raw.strip())
        except ValueError as error:
            raise rh.WorkflowError("invalid-subject", f"行号无效：{row_raw!r}") from error
        if row_index not in views:
            raise rh.WorkflowError("row-out-of-range", f"没有第 {row_index} 张")
        subject = subject.strip()
        if subject not in allowed:
            raise rh.WorkflowError(
                "invalid-subject",
                f"第 {row_index} 张没有「{subject}」这个科目；可选：{'、'.join(allowed)}。请从中选一个，或说取消。",
            )
        validated.append((row_index, subject))
    for row_index, subject in validated:
        rh.cmd_update(SimpleNamespace(
            app=state["app"],
            header=None,
            row=[row_index],
            field=[f"subject={subject}"],
            remove_row=None,
        ))


def _apply_choices(state: dict, items: list[str]) -> None:
    allowed = _allowed_subjects(state)
    choices = state.setdefault("choices", {})
    validated: list[tuple[str, dict]] = []
    for item in items:
        row_raw, sep, body = item.partition("=")
        if not sep:
            raise rh.WorkflowError("invalid-choice", f"候选参数应为 行号=标签:科目1|科目2，收到：{item!r}")
        try:
            row_index = int(row_raw.strip())
        except ValueError as error:
            raise rh.WorkflowError("invalid-choice", f"行号无效：{row_raw!r}") from error
        label, colon, subjects_part = body.partition(":")
        if not colon:
            label, subjects_part = "费用", body
        subjects = [part.strip() for part in subjects_part.split("|") if part.strip()]
        if not subjects:
            raise rh.WorkflowError("invalid-choice", f"第 {row_index} 张没有给出候选科目")
        for subject in subjects:
            if subject not in allowed:
                raise rh.WorkflowError(
                    "invalid-choice",
                    f"第 {row_index} 张候选科目不在模板里：{subject}；可选：{'、'.join(allowed)}",
                )
        validated.append((str(row_index), {"label": label.strip() or "费用", "subjects": subjects}))
    for row_index, choice in validated:
        choices[row_index] = choice


def _parse_fields_arg(raw: str | None) -> dict | None:
    if raw is None:
        return None
    text = raw.strip()
    if not text or text == "{}":
        return None
    if text.startswith("@"):
        text = Path(text[1:]).expanduser().read_text(encoding="utf-8")
    value = json.loads(text)
    if not isinstance(value, dict):
        raise ValueError("字段 JSON 必须是对象")
    return value


def _prepare_files(
    files: list[str],
    fields_args: list[str],
    message_id: str | None,
    state: dict,
) -> tuple[list[dict], list[dict]]:
    prepared: list[dict] = []
    needs: list[dict] = []
    local_ocr: dict = state.setdefault("local_ocr", {})
    for index, raw_path in enumerate(files):
        path = Path(raw_path).expanduser()
        name = path.name or f"file-{index + 1}"
        if not path.is_file():
            prepared.append({"error": f"找不到文件：{name}", "name": name})
            continue
        kind = "invoice" if path.suffix.lower() in INVOICE_SUFFIXES else "attachment"
        file_message_id = f"{message_id}:{index}" if message_id and len(files) > 1 else message_id
        entry = {
            "path": str(path),
            "name": name,
            "kind": kind,
            "sha256": rh._sha256(path),
            "message_id": file_message_id,
            "fields": {},
        }
        if kind == "invoice":
            raw_fields = fields_args[index] if index < len(fields_args) else None
            if rh._recognition() == "local":
                sha = entry["sha256"]
                if sha in local_ocr:
                    try:
                        supplied = _parse_fields_arg(raw_fields)
                    except (ValueError, json.JSONDecodeError, OSError) as error:
                        prepared.append({"error": f"字段 JSON 无效：{error}", "name": name})
                        continue
                    if supplied is None:
                        needs.append({"file": str(path), "name": name, "ocr_text": local_ocr[sha]})
                        continue
                    try:
                        rh._check_invoice_fields(supplied)
                    except rh.WorkflowError as error:
                        prepared.append({"error": f"这张没识别出来：{error.message}", "name": name})
                        continue
                    entry["fields"] = supplied
                    local_ocr.pop(sha, None)
                    prepared.append(entry)
                    continue
                # Local mode owns recognition: fields offered before local OCR
                # are ignored unparsed so the invoice still goes through V-Lens.
                try:
                    embedded = rh._extract_embedded_fields(path)
                    if embedded and not rh._missing_mandatory(embedded):
                        fields = embedded
                    else:
                        text = rh._ocr_text(path)
                        local_ocr[sha] = text
                        needs.append({"file": str(path), "name": name, "ocr_text": text})
                        continue
                    rh._check_invoice_fields(fields)
                except rh.WorkflowError as error:
                    prepared.append({"error": f"这张没认出来：{error.message}", "name": name})
                    continue
                entry["fields"] = fields
                local_ocr.pop(sha, None)
            else:
                try:
                    supplied = _parse_fields_arg(raw_fields)
                except (ValueError, json.JSONDecodeError, OSError) as error:
                    prepared.append({"error": f"字段 JSON 无效：{error}", "name": name})
                    continue
                if supplied is not None:
                    try:
                        rh._check_invoice_fields(supplied)
                    except rh.WorkflowError as error:
                        prepared.append({"error": f"这张没识别出来：{error.message}", "name": name})
                        continue
                    entry["fields"] = supplied
                else:
                    needs.append({"file": str(path), "name": name})
                    continue
        prepared.append(entry)
    return prepared, needs

def _cacheable(result: dict) -> bool:
    return not (result.get("needs_fields") or result.get("needs_category") or result.get("needs_choices"))


def _join_lines(lines: list[str]) -> str:
    return "\n".join(line for line in lines if line)


INVALID_INPUT_CODES = frozenset({
    "invalid-header",
    "invalid-category",
    "invalid-choice",
    "invalid-subject",
    "row-out-of-range",
})


def _invalid_input_result(
    state: dict,
    error: rh.WorkflowError,
    message_id: str | None,
    pending_lines: list[str],
) -> dict:
    """Return the validation failure as a user-facing reply instead of a retry loop."""
    phase = "header" if not _header_complete(state) else ("collect" if not state.get("collect_done") else "subject")
    result = {
        "ok": True,
        "active": True,
        "phase": phase,
        "app": state.get("app"),
        "reply": _join_lines([*pending_lines, error.message]),
        "done": False,
        "needs_user": True,
        "allowed_subjects": _allowed_subjects(state),
        "allowed_categories": _allowed_categories(state),
    }
    return _save(state, result, message_id, cache=True)


def _remember_pending(state: dict, lines: list[str]) -> None:
    kept = [line for line in lines if line]
    if kept:
        state.setdefault("pending_lines", []).extend(kept)


def _handle_step(
    state: dict,
    *,
    message_id: str | None,
    header_items: list[str],
    files: list[str],
    fields_args: list[str],
    subject_items: list[str],
    choice_items: list[str],
    done: bool,
) -> dict:
    acks: list[str] = []
    notes: list[str] = []
    header_lines: list[str] = []
    pending_lines = list(state.pop("pending_lines", []) or [])

    header_before = _header_complete(state)
    before_header = dict(state["header"])
    before_set = set(state.get("set", []))
    try:
        updates = _parse_header_args(header_items, state)
        header_changed = _apply_header(state, updates) if updates else False
    except rh.WorkflowError as error:
        if error.code not in INVALID_INPUT_CODES:
            raise
        return _invalid_input_result(state, error, message_id, pending_lines)
    changed_keys = [
        key for key in updates
        if key in HEADER_LABELS
        and (key not in before_set or before_header.get(key) != state["header"].get(key))
    ]
    new_keys = [key for key in changed_keys if key not in before_set]
    updated_keys = [key for key in changed_keys if key in before_set]
    if new_keys:
        header_lines.append("已记下：" + "｜".join(_header_values(state, new_keys)))
    if updated_keys:
        header_lines.append("已更新：" + "｜".join(_header_values(state, updated_keys)))

    if _header_complete(state) and not state.get("app"):
        flush_notes, ready = _ensure_app(state)
        notes.extend(flush_notes)
        if not ready:
            _remember_pending(state, [*pending_lines, *header_lines, *notes])
            return _save(state, {
                "ok": True,
                "active": True,
                "phase": "header",
                "app": None,
                "reply": "",
                "needs_category": True,
                "allowed_categories": _allowed_categories(state),
                "header": dict(state["header"]),
            }, message_id, cache=False)

    prepared, needs = _prepare_files(files, fields_args, message_id, state)
    if needs:
        _remember_pending(state, [*pending_lines, *header_lines, *acks, *notes])
        phase = "header" if not _header_complete(state) else ("collect" if not state.get("collect_done") else "subject")
        return _save(state, {
            "ok": True,
            "active": True,
            "phase": phase,
            "app": state.get("app"),
            "reply": "",
            "needs_fields": needs,
        }, message_id, cache=False)

    for entry in prepared:
        if entry.get("error"):
            acks.append(entry["error"])
            continue
        if _header_complete(state) and not state.get("app"):
            flush_notes, _ready = _ensure_app(state)
            notes.extend(flush_notes)
        acks.append(_add_prepared(state, entry))

    if _header_complete(state) and not state.get("app"):
        flush_notes, ready = _ensure_app(state)
        notes.extend(flush_notes)
        if not ready:
            _remember_pending(state, [*pending_lines, *header_lines, *acks, *notes])
            return _save(state, {
                "ok": True,
                "active": True,
                "phase": "header",
                "app": None,
                "reply": "",
                "needs_category": True,
                "allowed_categories": _allowed_categories(state),
                "header": dict(state["header"]),
            }, message_id, cache=False)

    manifest = rh._load(rh._resolve_app(state["app"])) if state.get("app") else None
    subject_acks: list[str] = []
    try:
        if choice_items:
            _apply_choices(state, choice_items)
        if subject_items:
            if manifest is None:
                raise rh.WorkflowError("no-app", "还没有报销单，不能填科目")
            before_subjects = {
                view["index"]: str(view["row"].get("subject") or "")
                for view in _row_views(manifest)
            }
            _apply_subjects(state, manifest, subject_items)
            manifest = rh._load(rh._resolve_app(state["app"]))
            after_views = {view["index"]: view for view in _row_views(manifest)}
            for row_index in sorted(before_subjects):
                value = str((after_views.get(row_index) or {}).get("row", {}).get("subject") or "")
                if value and value != before_subjects[row_index]:
                    subject_acks.append(f"已记下第 {row_index} 张：{value}。")
    except rh.WorkflowError as error:
        if error.code not in INVALID_INPUT_CODES:
            raise
        return _invalid_input_result(state, error, message_id, pending_lines)

    invoice_count = 0
    if manifest is not None:
        invoice_count = len(manifest["form"]["rows"])
    elif state.get("queued"):
        invoice_count = sum(1 for item in state["queued"] if item["kind"] == "invoice")

    done_ignored = False
    if done:
        if invoice_count == 0:
            done_ignored = True
        else:
            state["collect_done"] = True

    header_complete = _header_complete(state)
    phase = "header" if not header_complete else ("collect" if not state.get("collect_done") else "subject")
    result: dict = {
        "ok": True,
        "active": True,
        "phase": phase,
        "app": state.get("app"),
        "reply": "",
        "done": False,
    }

    if manifest is not None and header_complete and state.get("collect_done"):
        rows = manifest["form"]["rows"]
        pending_rows = _pending_subject_rows(manifest)
        if rows and not pending_rows:
            try:
                filled = rh.cmd_fill(SimpleNamespace(app=state["app"]))
            except rh.WorkflowError as error:
                result["reply"] = _join_lines([
                    *pending_lines, *header_lines, *acks, *subject_acks, *notes,
                    f"生成失败：{error.message}",
                ])
                return _save(state, result, message_id, cache=True)
            result.update({"active": False, "phase": "done", "reply": "", "xlsx": filled["path"], "done": True})
            _cleanup_inbox(state)
            state.update({"active": False, "collect_done": False, "choices": {}, "queued": [], "local_ocr": {}})
            return _save(state, result, message_id, cache=True)

    if done and done_ignored:
        result["reply"] = _join_lines([
            *pending_lines, *header_lines, *acks, *notes,
            "还没收到发票，先发发票图片/PDF，发完再回「好了」；有特殊要求一起说。",
        ])
        return _save(state, result, message_id, cache=True)

    if not header_complete:
        header_empty = (
            not header_changed
            and not header_lines
            and not any(state["header"].get(key) for key in HEADER_LABELS)
            and "project" not in before_set
            and invoice_count == 0
            and not acks
            and not notes
            and not pending_lines
        )
        if not state.get("opening_sent") and header_empty:
            state["opening_sent"] = True
            result["reply"] = OPENING_PROMPT
            return _save(state, result, message_id, cache=True)
        base_prompt, project_only = _header_prompt(state)
        if done and invoice_count > 0 and not done_ignored:
            prompt_line = "发票先收着，" + base_prompt
        elif project_only:
            prompt_line = base_prompt
        else:
            continuation = (
                "也可以继续发发票，有特殊要求一起说。"
                if invoice_count > 0 or acks
                else "也可以先发发票，有特殊要求一起说。"
            )
            prompt_line = (
                base_prompt[:-1] + "；" + continuation
                if base_prompt.endswith("。")
                else base_prompt + continuation
            )
        lines = [*pending_lines, *header_lines, *acks, *notes, prompt_line]
        result["reply"] = _join_lines(lines)
        return _save(state, result, message_id, cache=True)

    if not state.get("collect_done"):
        next_hint = "继续发，发完回复「好了」；有特殊要求（项目、某张票的科目等）一起说。"
        if acks:
            lines = [*pending_lines, *header_lines, *acks, *notes, next_hint]
        elif invoice_count == 0 and (header_changed or not header_before):
            lines = [
                *pending_lines, *header_lines, *notes,
                "发发票吧，图片/PDF 都行，发完回复「好了」；有特殊要求一起说。",
            ]
        elif invoice_count > 0 and (header_changed or not header_before):
            lines = [
                *pending_lines, *header_lines, *notes,
                f"发票已收 {invoice_count} 张，继续发或回复「好了」；有特殊要求一起说。",
            ]
        elif header_changed:
            lines = [*pending_lines, *header_lines, *notes, next_hint]
        elif notes:
            lines = [*pending_lines, *header_lines, *notes, next_hint]
        else:
            lines = [*pending_lines, *header_lines, next_hint]
        result["reply"] = _join_lines(lines)
        return _save(state, result, message_id, cache=True)

    if invoice_count == 0:
        result["reply"] = _join_lines([
            *pending_lines, *header_lines, *acks, *notes,
            "还没收到发票，先发发票图片/PDF，发完再回「好了」；有特殊要求一起说。",
        ])
        return _save(state, result, message_id, cache=True)

    if manifest is None:
        result["reply"] = _join_lines([*pending_lines, *header_lines, *acks, *notes, "正在整理材料，请稍候。"])
        return _save(state, result, message_id, cache=True)

    allowed = _allowed_subjects(state)
    rows = manifest["form"]["rows"]
    pending_rows = _pending_subject_rows(manifest)
    rendered, missing = _choice_rows(state, pending_rows, allowed)
    if missing:
        _remember_pending(state, [
            *pending_lines, *header_lines, *acks, *subject_acks, *notes,
        ])
        result["reply"] = ""
        result["needs_choices"] = missing
        result["allowed_subjects"] = allowed
        result["phase"] = "subject"
        return _save(state, result, message_id, cache=False)

    prompt_lines: list[str] = []
    first_round = len(pending_rows) == len(rows)
    if first_round:
        prompt_lines.append(f"{len(rows)} 张发票已收齐，合计 ¥{_rows_total(rows)}。")
        prompt_lines.append(f"最后一步：给 {len(pending_rows)} 张票选科目")
    else:
        prompt_lines.append(f"还差 {len(pending_rows)} 张：")
    prompt_lines.extend(rendered)
    prompt_lines.append(
        "回编号即可，如「1 1」；都一样就直接回「都是差旅费」。"
        if first_round
        else "回编号或科目名都行。"
    )
    lines = [
        *pending_lines, *header_lines, *acks, *subject_acks, *notes, *prompt_lines,
    ]
    result["reply"] = _join_lines(lines)
    return _save(state, result, message_id, cache=True)

def handle(
    chat: str = "",
    entry: bool = False,
    cancel: bool = False,
    done: bool = False,
    template: str | None = None,
    headers: list[str] | None = None,
    files: list[str] | None = None,
    fields: list[str] | None = None,
    subjects: list[str] | None = None,
    choices: list[str] | None = None,
    message_id: str | None = None,
) -> dict:
    """Advance the current reimbursement flow for an IM conversation."""
    chat_key = chat or "default"
    with _locked(chat_key):
        existing = _load_state(chat_key)
        if message_id and existing and message_id in (existing.get("seen") or {}):
            return existing["seen"][message_id]

        if cancel:
            if existing is None or not existing.get("active"):
                return {"ok": True, "active": False, "phase": "idle", "app": None, "reply": "", "done": False}
            state = existing
            if state.get("app") and (rh.ROOT / state["app"] / "manifest.json").exists():
                rh.cmd_discard(SimpleNamespace(app=state["app"]))
            _cleanup_inbox(state)
            state.update({"active": False, "collect_done": False, "choices": {}, "queued": [], "local_ocr": {}})
            return _save(state, {
                "ok": True,
                "active": False,
                "phase": "cancelled",
                "app": None,
                "reply": "已取消本次报销，未生成报销单。",
                "done": False,
            }, message_id, cache=True)

        if entry:
            seen = (existing or {}).get("seen") or {}
            previous = (existing or {}).get("template") if _state_template_path(existing) else None
            if existing and existing.get("active"):
                old_app = existing.get("app")
                if old_app and (rh.ROOT / old_app / "manifest.json").exists():
                    rh.cmd_discard(SimpleNamespace(app=old_app))
                _cleanup_inbox(existing)
            state = _fresh_state(chat_key, seen, template=previous)
        elif existing is None or not existing.get("active"):
            if template:
                state = existing or _fresh_state(chat_key)
                state["active"] = False
                state["chat"] = chat_key
                _apply_template_upload(state, template)
                rh._atomic(_state_path(chat_key), json.dumps(state, ensure_ascii=False, indent=2) + "\n")
                return {
                    "ok": True,
                    "active": False,
                    "phase": "idle",
                    "app": None,
                    "reply": f"已收到报销模板「{Path(template).name}」，之后的报销单会按它生成。",
                    "done": False,
                    "template_saved": True,
                }
            return {"ok": True, "active": False, "phase": "idle", "app": None, "reply": "", "done": False}
        else:
            state = existing

        if template:
            _apply_template_upload(state, template)

        return _handle_step(
            state,
            message_id=message_id,
            header_items=headers or [],
            files=files or [],
            fields_args=fields or [],
            subject_items=subjects or [],
            choice_items=choices or [],
            done=done,
        )
