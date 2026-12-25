#!/usr/bin/env python3
"""Tests for IM text-confirmed direct sending via the logged-in openmail mailbox."""

from __future__ import annotations

import contextlib
import io
import json
import os
import shlex
import shutil
import sys
import tempfile
import unittest
from pathlib import Path

SKILL = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(SKILL / "scripts"))

import reimbursement  # noqa: E402
from test_mail_finance import FAKE_MAIL, fields  # noqa: E402


class SendMailTests(unittest.TestCase):
    def setUp(self):
        self.folder = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.folder, True)
        self._root = reimbursement.ROOT
        self._config = reimbursement.CONFIG_PATH
        reimbursement.ROOT = self.folder / "reimbursements"
        reimbursement.CONFIG_PATH = self.folder / "reimbursement.json"
        reimbursement.CONFIG_PATH.write_text(json.dumps({
            "recognition": "cloud",
            "mailTo": "finance@example.com",
            "mailAccount": "me@example.com",
            "mailSubjectTemplate": "费用报销单-{applicant}-{date}",
            "mailBodyTemplate": "{applicant} 的报销单，合计 {total} 元",
        }, ensure_ascii=False), encoding="utf-8")
        fake = self.folder / "fake_openmail.py"
        fake.write_text(FAKE_MAIL, encoding="utf-8")
        self.mail_command = f"{sys.executable} {shlex.quote(str(fake))}"
        self.mail_log = self.folder / "mail.log"
        self.mail_response = self.folder / "mail-response.json"
        self._env = {key: os.environ.get(key) for key in ("VIVI_MAIL_COMMAND", "FAKE_MAIL_LOG", "FAKE_MAIL_RESPONSE", "DSH_HOME")}
        os.environ["VIVI_MAIL_COMMAND"] = self.mail_command
        os.environ["FAKE_MAIL_LOG"] = str(self.mail_log)
        os.environ["FAKE_MAIL_RESPONSE"] = str(self.mail_response)
        self.write_mail_response({})
        self.inv1 = self.folder / "invoice1.pdf"
        self.inv1.write_bytes(b"%PDF-1.4\ninvoice-one\n")
        self.fields1 = fields("12345678", "商家甲", "*餐饮服务*餐饮费", "100.00")
        self.addCleanup(self._restore)

    def _restore(self):
        for key, value in self._env.items():
            if value is None:
                os.environ.pop(key, None)
            else:
                os.environ[key] = value
        reimbursement.ROOT = self._root
        reimbursement.CONFIG_PATH = self._config

    def write_mail_response(self, data: dict):
        merged = {
            "accounts:prepareSend": {
                "status": "choose_sender", "count": 2,
                "accounts": ["me@example.com", "finance@example.com"],
            },
        }
        merged.update(data)
        self.mail_response.write_text(json.dumps(merged, ensure_ascii=False), encoding="utf-8")

    def cli(self, handler, argv: list[str]):
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            code = handler(argv)
        text = out.getvalue().strip()
        return code, (json.loads(text.splitlines()[-1]) if text else {})

    def mail_actions(self) -> list[dict]:
        if not self.mail_log.exists():
            return []
        return [json.loads(line) for line in self.mail_log.read_text(encoding="utf-8").splitlines() if line.strip()]

    def manifest(self, app: str) -> dict:
        return json.loads((reimbursement.ROOT / app / "manifest.json").read_text(encoding="utf-8"))

    def make_app(self) -> str:
        code, data = self.cli(reimbursement.main, [
            "init", "--applicant", "张三", "--department", "研发部", "--category", "研发",
        ])
        self.assertEqual(code, 0, data)
        app = data["app"]
        code, added = self.cli(reimbursement.main, [
            "add", str(self.inv1), "--app", app, "--fields", json.dumps(self.fields1, ensure_ascii=False),
        ])
        self.assertEqual(code, 0, added)
        self.assertEqual(self.cli(reimbursement.main, [
            "update", "--app", app, "--row", "1", "--field", "subject=差旅费",
        ])[0], 0)
        code, filled = self.cli(reimbursement.main, ["fill", "--app", app])
        self.assertEqual(code, 0, filled)
        return app

    def test_send_mail_after_confirmation_sends_and_records_delivery_once(self):
        app = self.make_app()
        self.write_mail_response({
            "reimbursement:send": {"status": "sent", "from": "me@example.com", "messageId": "msg-100"},
        })
        code, preview = self.cli(reimbursement.main, ["mail", "--app", app, "--to", "finance@example.com"])
        self.assertEqual(code, 0, preview)
        self.assertTrue(preview["mail_available"])
        version = preview["version"]

        code, sent = self.cli(reimbursement.main, [
            "send-mail", "--app", app, "--version", str(version), "--to", "finance@example.com",
        ])
        self.assertEqual(code, 0, sent)
        self.assertEqual(sent["status"], "sent")
        self.assertEqual(sent["from"], "me@example.com")
        self.assertNotIn("base64", json.dumps(sent))

        actions = [item["action"] for item in self.mail_actions()]
        self.assertIn("reimbursement:send", actions)
        manifest = self.manifest(app)
        email_deliveries = [d for d in manifest["deliveries"] if d["method"] == "email"]
        self.assertEqual([(d["status"], d["version"], d["target"]) for d in email_deliveries], [("sent", 1, "finance@example.com")])

        code, duplicate = self.cli(reimbursement.main, [
            "send-mail", "--app", app, "--version", str(version), "--to", "finance@example.com",
        ])
        self.assertEqual(code, 2)
        self.assertEqual(duplicate["code"], "already-sent")
        send_calls = [a for a in self.mail_actions() if a["action"] == "reimbursement:send"]
        self.assertEqual(len(send_calls), 1)
        self.assertNotIn("base64", json.dumps(send_calls))

    def test_send_mail_rejects_stale_version_and_requires_recipient_on_resend(self):
        app = self.make_app()
        self.write_mail_response({
            "reimbursement:send": {"status": "sent", "from": "me@example.com", "messageId": "msg-1"},
        })
        code, sent = self.cli(reimbursement.main, [
            "send-mail", "--app", app, "--version", "1", "--to", "finance@example.com",
        ])
        self.assertEqual(code, 0, sent)

        self.cli(reimbursement.main, ["reopen", "--app", app])
        self.cli(reimbursement.main, ["update", "--app", app, "--row", "1", "--field", "subject=办公费"])
        self.cli(reimbursement.main, ["fill", "--app", app])
        code, stale = self.cli(reimbursement.main, [
            "send-mail", "--app", app, "--version", "1", "--to", "finance@example.com",
        ])
        self.assertEqual(code, 2)
        self.assertEqual(stale["code"], "version-changed")

        code, no_recipient = self.cli(reimbursement.main, ["send-mail", "--app", app, "--version", "2"])
        self.assertEqual(code, 2)
        self.assertEqual(no_recipient["code"], "recipient-required")
        send_calls = [a for a in self.mail_actions() if a["action"] == "reimbursement:send"]
        self.assertEqual(len(send_calls), 1)

    def test_send_mail_unconfirmed_records_failed_and_does_not_retry(self):
        app = self.make_app()
        self.write_mail_response({"reimbursement:send": {"error": "send_unconfirmed"}})
        code, failed = self.cli(reimbursement.main, [
            "send-mail", "--app", app, "--version", "1", "--to", "finance@example.com",
        ])
        self.assertEqual(code, 2)
        self.assertEqual(failed["code"], "send_unconfirmed")
        email_deliveries = [d for d in self.manifest(app)["deliveries"] if d["method"] == "email"]
        self.assertEqual([d["status"] for d in email_deliveries], ["failed"])
        send_calls = [a for a in self.mail_actions() if a["action"] == "reimbursement:send"]
        self.assertEqual(len(send_calls), 1)

    def test_send_mail_without_openmail_fails_closed_without_sending(self):
        app = self.make_app()
        os.environ.pop("VIVI_MAIL_COMMAND", None)
        os.environ["DSH_HOME"] = str(self.folder / "empty-dsh-home")
        code, failed = self.cli(reimbursement.main, [
            "send-mail", "--app", app, "--version", "1", "--to", "finance@example.com",
        ])
        self.assertEqual(code, 2)
        self.assertEqual(failed["code"], "openmail-unavailable")
        self.assertEqual([d for d in self.manifest(app)["deliveries"] if d["method"] == "email"], [])

    def test_send_mail_old_bridge_unsupported_does_not_fall_back_to_popup_draft(self):
        app = self.make_app()
        self.write_mail_response({"reimbursement:send": {"error": "unsupported"}})
        code, failed = self.cli(reimbursement.main, [
            "send-mail", "--app", app, "--version", "1", "--to", "finance@example.com",
        ])
        self.assertEqual(code, 2)
        self.assertEqual(failed["code"], "openmail-unsupported")
        actions = [a["action"] for a in self.mail_actions()]
        self.assertNotIn("draft:update", actions)
        self.assertNotIn("draft:send", actions)


if __name__ == "__main__":
    unittest.main()
