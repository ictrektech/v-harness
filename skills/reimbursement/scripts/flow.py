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
import os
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


def _fresh_state(chat: str, seen: dict | None = None, draft: str | None = None) -> dict:
    return {
        "draft": draft or f"draft-{os.urandom(4).hex()}",
        "chat": chat or "default",
        "active": True,
        "app": None,
        "template": None,
        "header": {"applicant": "", "department": "", "project": "", "category": None},
        "set": [],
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


def _load_container(chat: str) -> dict:
    chat_key = chat or "default"
    raw = _load_state(chat_key)
    if raw is None:
        return {"chat": chat_key, "drafts": {}, "seen_entry": {}, "template": None}
    if isinstance(raw.get("drafts"), dict):
        container = {
            "chat": raw.get("chat", chat_key),
            "drafts": raw["drafts"],
            "seen_entry": raw.get("seen_entry") or {},
            "template": raw.get("template"),
        }
        return container
    drafts: dict[str, dict] = {}
    if raw.get("active"):
        draft_id = str(raw.get("draft") or raw.get("app") or "draft-legacy")
        state = {key: value for key, value in raw.items() if key != "seen"}
        state["draft"] = draft_id
        state["chat"] = chat_key
        state["seen"] = raw.get("seen") or {}
        drafts[draft_id] = state
    return {"chat": chat_key, "drafts": drafts, "seen_entry": {}, "template": None}


def _write_container(container: dict) -> None:
    rh._atomic(
        _state_path(container["chat"]),
        json.dumps(container, ensure_ascii=False, indent=2) + "\n",
    )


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


def _save(container: dict, state: dict, result: dict, message_id: str | None, cache: bool) -> dict:
    if cache and message_id:
        seen = state.setdefault("seen", {})
        seen[message_id] = result
        while len(seen) > 50:
            seen.pop(next(iter(seen)))
    result.setdefault("draft", state.get("draft"))
    result.setdefault("app", state.get("app"))
    container.setdefault("drafts", {})[state["draft"]] = state
    inactive = [key for key, value in container["drafts"].items() if not value.get("active")]
    if len(inactive) > 50:
        for key in inactive[:-50]:
            container["drafts"].pop(key, None)
    _write_container(container)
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


def _store_chat_template(container: dict, source_path: Path) -> dict:
    source = source_path.expanduser()
    _validate_template_source(source)
    directory = _state_dir()
    directory.mkdir(parents=True, exist_ok=True)
    target = directory / f"{_state_path(container['chat']).stem}-template.xlsx"
    if source.resolve() != target.resolve():
        shutil.copyfile(source, target)
    record = {"path": str(target), "name": source.name}
    container["template"] = record
    return record


def _apply_template_upload(container: dict, state: dict | None, template_path: str | None) -> None:
    if not template_path:
        return
    record = _store_chat_template(container, Path(template_path))
    if state is None:
        return
    state["template"] = dict(record)
    if state.get("app"):
        app_record = rh.store_user_template(state["app"], Path(record["path"]), record["name"])
        state["template"] = {
            "path": str(rh.ROOT / state["app"] / app_record["file"]),
            "name": app_record["name"],
        }


def _header_complete(state: dict) -> bool:
    header = state["header"]
    return bool(header.get("applicant") and header.get("department") and "project" in state.get("set", []))


def _header_prompt(state: dict) -> str:
    header = state["header"]
    missing: list[str] = []
    if not header.get("applicant"):
        missing.append("报销人")
    if not header.get("department"):
        missing.append("部门")
    if "project" not in state.get("set", []):
        missing.append("项目")
    if not missing:
        return ""
    if len(missing) == 3 and not header.get("applicant") and not header.get("department"):
        return "请回复报销人、部门、项目，例如：张三 研发部 项目A"
    suffix = "（没有可回复「无」）" if missing == ["项目"] else ""
    return f"还差：{'、'.join(missing)}{suffix}，例如：张三 研发部 项目A"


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
        raise rh.WorkflowError("invalid-category", f"类别只能是：{' / '.join(_allowed_categories(state))}")
    return updates


def _apply_header(state: dict, updates: dict[str, str]) -> bool:
    changed = False
    allowed = _allowed_categories(state)
    for key, value in updates.items():
        if key in {"applicant", "department"} and not value:
            raise rh.WorkflowError("invalid-header", f"{key} 不能为空")
        if key == "category" and value not in allowed:
            raise rh.WorkflowError("invalid-category", f"类别只能是：{' / '.join(allowed)}")
        state["set"] = sorted(set(state["set"]) | {key})
        if state["header"].get(key) != value:
            state["header"][key] = value
            changed = True
            if state.get("app"):
                _update_app_header(state, key, value)
    return changed


def _inbox_dir(state: dict) -> Path:
    return _state_dir() / f"{_state_path(state['chat']).stem}-{state['draft']}-inbox"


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
        chat=state["chat"],
        draft=state["draft"],
    ))
    state["app"] = result["app"]
    if header.get("project"):
        _update_app_header(state, "project", header["project"])
    pending_template = state.get("template")
    if isinstance(pending_template, dict) and pending_template.get("path"):
        app_record = rh.store_user_template(
            state["app"],
            Path(pending_template["path"]),
            pending_template.get("name"),
        )
        state["template"] = {
            "path": str(rh.ROOT / state["app"] / app_record["file"]),
            "name": app_record["name"],
        }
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
        options = " / ".join(f"{index} {subject}" for index, subject in enumerate(subjects, start=1))
        lines.append(f"第 {view['index']} 张{label}选科目：{options}")
    return lines, missing


def _subject_prompt(count: int, lines: list[str]) -> str:
    header = f"还差{CN_NUM.get(count, str(count))}项："
    return "\n".join([header, *lines])


def _apply_subjects(state: dict, manifest: dict, items: list[str]) -> None:
    allowed = _allowed_subjects(state)
    views = {view["index"]: view for view in _row_views(manifest)}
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
                f"第 {row_index} 张科目不在模板里：{subject!r}；可选：{'、'.join(allowed)}",
            )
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
                raise rh.WorkflowError("invalid-choice", f"第 {row_index} 张候选科目不在模板里：{subject!r}")
        choices[str(row_index)] = {"label": label.strip() or "费用", "subjects": subjects}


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


def _prepare_files(files: list[str], fields_args: list[str], message_id: str | None) -> tuple[list[dict], list[dict]]:
    prepared: list[dict] = []
    needs: list[dict] = []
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
            elif rh._recognition() == "local":
                try:
                    embedded = rh._extract_embedded_fields(path)
                    if embedded and not rh._missing_mandatory(embedded):
                        fields = embedded
                    else:
                        fields = rh._recognise_with_retry(path)
                    rh._check_invoice_fields(fields)
                except rh.WorkflowError as error:
                    prepared.append({"error": f"这张没识别出来：{error.message}", "name": name})
                    continue
                entry["fields"] = fields
            else:
                needs.append({"file": str(path), "name": name})
                continue
        prepared.append(entry)
    return prepared, needs


def _handle_step(
    container: dict,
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

    header_before = _header_complete(state)
    updates = _parse_header_args(header_items, state)
    header_changed = _apply_header(state, updates) if updates else False

    if _header_complete(state) and not state.get("app"):
        flush_notes, ready = _ensure_app(state)
        notes.extend(flush_notes)
        if not ready:
            return _save(container, state, {
                "ok": True,
                "active": True,
                "phase": "header",
                "app": None,
                "reply": "",
                "needs_category": True,
                "allowed_categories": _allowed_categories(state),
                "header": dict(state["header"]),
            }, message_id, cache=False)

    prepared, needs = _prepare_files(files, fields_args, message_id)
    if needs:
        phase = "header" if not _header_complete(state) else ("collect" if not state.get("collect_done") else "subject")
        return _save(container, state, {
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
            return _save(container, state, {
                "ok": True,
                "active": True,
                "phase": "header",
                "app": None,
                "reply": "",
                "needs_category": True,
                "allowed_categories": _allowed_categories(state),
                "header": dict(state["header"]),
            }, message_id, cache=False)

    if choice_items:
        _apply_choices(state, choice_items)

    manifest = rh._load(rh._resolve_app(state["app"])) if state.get("app") else None
    if subject_items:
        if manifest is None:
            raise rh.WorkflowError("no-app", "还没有报销单，不能填科目")
        _apply_subjects(state, manifest, subject_items)
        manifest = rh._load(rh._resolve_app(state["app"]))

    invoice_count = 0
    if manifest is not None:
        invoice_count = len(manifest["form"]["rows"])
    elif state.get("queued"):
        invoice_count = sum(1 for item in state["queued"] if item["kind"] == "invoice")

    done_ignored = False
    if done:
        if invoice_count == 0:
            notes.append("还没收到发票，请先发发票图片。")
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
        pending = _pending_subject_rows(manifest)
        if rows and not pending:
            try:
                filled = rh.cmd_fill(SimpleNamespace(app=state["app"]))
            except rh.WorkflowError as error:
                result["reply"] = "\n".join([*acks, *notes, f"生成失败：{error.message}"]).strip()
                return _save(container, state, result, message_id, cache=True)
            result.update({"active": False, "phase": "done", "reply": "", "xlsx": filled["path"], "done": True})
            _cleanup_inbox(state)
            state.update({"active": False, "collect_done": False, "choices": {}, "queued": []})
            return _save(container, state, result, message_id, cache=True)

    if not header_complete:
        prompt = _header_prompt(state)
        prefix = []
        if done and invoice_count > 0 and not done_ignored:
            prefix.append(f"好的，已收 {invoice_count} 张。")
        lines = [*acks, *notes, *prefix, prompt]
        result["reply"] = "\n".join(line for line in lines if line)
        return _save(container, state, result, message_id, cache=True)

    if not state.get("collect_done"):
        if acks:
            lines = [*acks, *notes, "继续发，发完回复「好了」。"]
        elif invoice_count == 0 and (header_changed or not header_before):
            lines = [*notes, "好的。请一张一张发发票图片，发完回复「好了」。"]
        elif invoice_count > 0 and (header_changed or not header_before):
            lines = [*notes, f"好的，已收 {invoice_count} 张。继续发，发完回复「好了」。"]
        elif header_changed:
            lines = [*notes, "已更新。继续发发票图片，发完回复「好了」。"]
        elif notes:
            lines = [*notes, "继续发发票图片，发完回复「好了」。"]
        else:
            lines = ["请继续发发票图片，发完回复「好了」。"]
        result["reply"] = "\n".join(line for line in lines if line)
        return _save(container, state, result, message_id, cache=True)

    if invoice_count == 0:
        result["reply"] = "\n".join([*acks, *notes, "还没收到发票，请先发发票图片。"]).strip()
        return _save(container, state, result, message_id, cache=True)

    if manifest is None:
        result["reply"] = "\n".join([*acks, *notes, "正在整理材料，请稍候。"]).strip()
        return _save(container, state, result, message_id, cache=True)

    allowed = _allowed_subjects(state)
    pending = _pending_subject_rows(manifest)
    rendered, missing = _choice_rows(state, pending, allowed)
    if missing:
        result["reply"] = ""
        result["needs_choices"] = missing
        result["allowed_subjects"] = allowed
        result["phase"] = "subject"
        return _save(container, state, result, message_id, cache=False)

    prompt = _subject_prompt(len(pending), rendered)
    lines = [*acks, *notes, prompt]
    result["reply"] = "\n".join(line for line in lines if line)
    return _save(container, state, result, message_id, cache=True)


def _phase(state: dict) -> str:
    if not _header_complete(state):
        return "header"
    if not state.get("collect_done"):
        return "collect"
    return "subject"


def _app_summary(state: dict) -> dict:
    header = state.get("header") or {}
    return {
        "draft": state.get("draft"),
        "app": state.get("app"),
        "applicant": header.get("applicant") or None,
        "department": header.get("department") or None,
        "project": header.get("project") or None,
        "phase": _phase(state),
    }


def _decorate(container: dict, state: dict | None, result: dict) -> dict:
    if not isinstance(result, dict):
        return result
    active = [item for item in (container.get("drafts") or {}).values() if item.get("active")]
    if len(active) > 1 or (not result.get("active") and active):
        decorated = dict(result)
        decorated["open_apps"] = [_app_summary(item) for item in active]
        return decorated
    return result


def _cacheable(result: dict) -> bool:
    return not (result.get("needs_fields") or result.get("needs_category") or result.get("needs_choices"))


def handle(
    chat: str = "",
    app: str | None = None,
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
    """Advance one reimbursement draft in an IM conversation and return the reply or next query."""
    chat_key = chat or "default"
    step_args = {
        "message_id": message_id,
        "header_items": headers or [],
        "files": files or [],
        "fields_args": fields or [],
        "subject_items": subjects or [],
        "choice_items": choices or [],
        "done": done,
    }
    with _locked(chat_key):
        container = _load_container(chat_key)
        drafts = container.setdefault("drafts", {})
        if entry:
            cached_entry = (container.get("seen_entry") or {}).get(message_id or "")
            if cached_entry is not None:
                return _decorate(container, drafts.get(cached_entry.get("draft", "")), cached_entry)
            state = _fresh_state(chat_key)
            while state["draft"] in drafts:
                state = _fresh_state(chat_key)
            if isinstance(container.get("template"), dict):
                state["template"] = dict(container["template"])
            _apply_template_upload(container, state, template)
            drafts[state["draft"]] = state
            result = _handle_step(container, state, **step_args)
            if message_id and _cacheable(result):
                container.setdefault("seen_entry", {})[message_id] = result
                _write_container(container)
            return _decorate(container, state, result)

        selector = (app or "").strip() or None
        if selector:
            state = next(
                (
                    item
                    for draft_id, item in drafts.items()
                    if draft_id == selector or item.get("app") == selector
                ),
                None,
            )
            if state is None:
                raise rh.WorkflowError(
                    "app-not-found",
                    f"找不到进行中的报销流程 {selector}；先 /报销 或查看 status",
                )
        else:
            active = [item for item in drafts.values() if item.get("active")]
            if not active:
                if template:
                    _apply_template_upload(container, None, template)
                    _write_container(container)
                    return {
                        "ok": True,
                        "active": False,
                        "phase": "idle",
                        "app": None,
                        "draft": None,
                        "reply": "已收到报销模板，下次 /报销 时会使用它。",
                        "done": False,
                        "template_saved": True,
                    }
                return {"ok": True, "active": False, "phase": "idle", "app": None, "draft": None, "reply": "", "done": False}
            if len(active) > 1:
                summaries = [_app_summary(item) for item in active]
                return {
                    "ok": True,
                    "active": True,
                    "phase": "select",
                    "app": None,
                    "draft": None,
                    "reply": "",
                    "needs_app": summaries,
                    "open_apps": summaries,
                }
            state = active[0]

        if message_id and message_id in (state.get("seen") or {}):
            return _decorate(container, state, state["seen"][message_id])

        if template:
            _apply_template_upload(container, state if state.get("active") else None, template)

        if cancel:
            if not state.get("active"):
                result = {
                    "ok": True,
                    "active": False,
                    "phase": "idle",
                    "app": state.get("app"),
                    "draft": state["draft"],
                    "reply": "",
                    "done": False,
                }
                return _decorate(container, state, result)
            if state.get("app") and (rh.ROOT / state["app"] / "manifest.json").exists():
                rh.cmd_discard(SimpleNamespace(app=state["app"]))
            _cleanup_inbox(state)
            state.update({"active": False, "collect_done": False, "choices": {}, "queued": []})
            result = {
                "ok": True,
                "active": False,
                "phase": "cancelled",
                "app": None,
                "draft": state["draft"],
                "reply": "已取消本次报销。",
                "done": False,
            }
            _save(container, state, result, message_id, cache=True)
            return _decorate(container, state, result)

        if not state.get("active"):
            if template:
                _write_container(container)
            result = {
                "ok": True,
                "active": False,
                "phase": "idle",
                "app": state.get("app"),
                "draft": state["draft"],
                "reply": "",
                "done": False,
            }
            return _decorate(container, state, result)

        result = _handle_step(container, state, **step_args)
        return _decorate(container, state, result)
