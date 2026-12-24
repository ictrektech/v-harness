#!/usr/bin/env python3
"""Thin client for the desktop openmail skill bridge.

The installed openmail skill exposes one loopback curl command with a private
credential file. This module never reads or prints that credential; it only
locates the command, pipes JSON into it and parses the JSON response.
"""

from __future__ import annotations

import json
import os
import subprocess
from pathlib import Path


class MailError(Exception):
    """openmail could not complete the request or the user cancelled it."""

    def __init__(self, message: str, code: str | None = None) -> None:
        super().__init__(message)
        self.code = code


_ERROR_HINTS = {
    "configuration_required": "邮箱还没有配置完成，请在 Mail 中添加或检查邮箱账户",
    "cancelled": "用户取消了 Mail 中的批准",
    "busy": "邮箱正在处理上一个请求，请稍后再试",
    "invalid_request": "邮件请求参数无效",
    "invalid_archive": "报销附件 ZIP 未通过校验",
    "invalid_draft": "邮件草稿无效或已过期",
    "invalid_address": "邮箱地址格式不正确",
    "unknown_account": "找不到指定的发件邮箱账号，请在 Mail 中确认账户",
    "missing_recipient": "邮件缺少收件人",
    "send_unconfirmed": "发送结果未知，请到 Mail 的已发送中确认，不要自动重试",
}


def _extract_command(text: str) -> str | None:
    for line in text.splitlines():
        candidate = line.strip()
        if "http://127.0.0.1:" in candidate and "/openmail" in candidate and "curl" in candidate:
            return candidate
    return None


def find_command(explicit: str | None = None) -> str | None:
    """Locate the openmail command without raising when this host has no mail bridge."""
    if explicit:
        return explicit
    env = os.environ.get("VIVI_MAIL_COMMAND", "").strip()
    if env and "VIVI_MAIL_COMMAND" not in env:
        return env
    skill_root = Path(__file__).resolve().parent.parent
    dsh_home = Path(os.environ.get("DSH_HOME") or (Path.home() / ".dsh"))
    candidates = [
        skill_root.parent / "openmail" / "SKILL.md",
        dsh_home / "skills" / "openmail" / "SKILL.md",
        skill_root.parents[1] / "scripts" / "openmail" / "SKILL.md",
    ]
    for path in candidates:
        try:
            text = path.read_text(encoding="utf-8")
        except OSError:
            continue
        command = _extract_command(text)
        if command:
            return command
    return None


def is_available(explicit: str | None = None) -> bool:
    """Return True when an openmail bridge command exists on this host."""
    return find_command(explicit) is not None


def sender_status(command: str | None = None, account: str | None = None, timeout: int = 30) -> dict:
    """Report bridge availability and sender-mailbox readiness separately.

    Uses ``accounts:prepareSend``, which openmail answers without a Mail approval
    prompt. ``sender_ready`` requires at least one configured mailbox and, when
    ``account`` is non-empty, that sender present in the returned account list.
    """
    account = (account or "").strip() or None
    result = {
        "bridge_available": is_available(command),
        "sender_ready": False,
        "account": account,
        "code": None,
        "message": "",
    }
    if not result["bridge_available"]:
        result["code"] = "openmail-unavailable"
        return result
    try:
        response = call({"action": "accounts:prepareSend", "args": [{}]}, command=command, timeout=timeout)
    except MailError as error:
        result["code"] = error.code or "mail-failed"
        result["message"] = str(error)
        return result
    raw_senders = response.get("accounts")
    senders = [str(item).lower() for item in raw_senders] if isinstance(raw_senders, list) else []
    count = response.get("count")
    mailbox_count = count if isinstance(count, int) and not isinstance(count, bool) else len(senders)
    if response.get("status") != "choose_sender" or mailbox_count <= 0:
        result["code"] = "configuration_required"
        result["message"] = _ERROR_HINTS["configuration_required"]
        return result
    if account and senders and account.lower() not in senders:
        result["code"] = "unknown_account"
        result["message"] = f"{_ERROR_HINTS['unknown_account']}：{account}"
        return result
    result["sender_ready"] = True
    return result


def resolve_command(explicit: str | None = None) -> str:
    command = find_command(explicit)
    if command:
        return command
    raise MailError("当前环境未接入 openmail 邮箱（Web/IM 默认无邮箱服务；请在已接入 Mail 的环境运行，或通过 --mail-command 指定）")


def call(request: dict, command: str | None = None, timeout: int = 300) -> dict:
    resolved = resolve_command(command)
    try:
        completed = subprocess.run(
            resolved,
            shell=True,
            input=json.dumps(request, ensure_ascii=False),
            capture_output=True,
            text=True,
            timeout=timeout,
            check=False,
        )
    except subprocess.TimeoutExpired as error:
        raise MailError("等待 Mail 批准或读取超时") from error
    except OSError as error:
        raise MailError("无法启动 openmail 命令") from error
    payload = (completed.stdout or "").strip()
    parsed = None
    if payload:
        try:
            parsed = json.loads(payload)
        except json.JSONDecodeError:
            parsed = None
    if isinstance(parsed, dict):
        code = parsed.get("error")
        if code:
            raise MailError(_ERROR_HINTS.get(str(code), f"邮箱操作失败：{code}"), code=str(code))
        status = parsed.get("status")
        if status in ("cancelled", "configuration_required"):
            raise MailError(_ERROR_HINTS[status], code=status)
        return parsed
    if completed.returncode != 0:
        raise MailError("openmail 命令执行失败")
    raise MailError("openmail 返回了无法解析的响应")
