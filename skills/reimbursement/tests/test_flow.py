#!/usr/bin/env python3
"""Slot-based IM flow: happy path, off-script turns and failure recovery."""

from __future__ import annotations

import io
import json
import shutil
import sys
import tempfile
import unittest
from contextlib import redirect_stdout
from pathlib import Path

import openpyxl

SKILL = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(SKILL / "scripts"))

import fill_form  # noqa: E402
import flow  # noqa: E402
import reimbursement  # noqa: E402


def invoice_fields(number: str, seller: str, item: str, amount: str) -> dict:
    return {
        "invoice_number": number,
        "invoice_type": "普通发票",
        "issue_date": "2026-12-01",
        "seller_name": seller,
        "item_name": item,
        "total_with_tax": amount,
        "tax_amount": "0.00",
        "amount": amount,
    }


class FlowTests(unittest.TestCase):
    def setUp(self):
        self.folder = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.folder, True)
        self._root = reimbursement.ROOT
        self._config = reimbursement.CONFIG_PATH
        reimbursement.ROOT = self.folder / "reimbursements"
        reimbursement.CONFIG_PATH = self.folder / "reimbursement.json"
        reimbursement.CONFIG_PATH.write_text(json.dumps({"recognition": "cloud"}), encoding="utf-8")
        self.addCleanup(setattr, reimbursement, "ROOT", self._root)
        self.addCleanup(setattr, reimbursement, "CONFIG_PATH", self._config)

    def file(self, name: str, data: bytes) -> str:
        path = self.folder / name
        path.write_bytes(data)
        return str(path)

    def step(self, **kwargs) -> dict:
        return flow.handle(chat="chat-1", **kwargs)

    def add_header(self):
        return self.step(headers=[
            "applicant=张三",
            "department=研发部",
            "project=项目A",
            "category=研发",
        ])

    def app_manifest(self) -> dict:
        manifests = list((reimbursement.ROOT).glob("*/manifest.json"))
        self.assertEqual(len(manifests), 1)
        return json.loads(manifests[0].read_text(encoding="utf-8"))

    def test_entry_prompts_header_then_collect(self):
        started = self.step(entry=True)
        self.assertEqual(started["phase"], "header")
        self.assertEqual(started["reply"], flow.OPENING_PROMPT)
        reply = self.add_header()
        self.assertEqual(reply["phase"], "collect")
        self.assertEqual(
            reply["reply"],
            "已记下：报销人 张三｜部门 研发部｜项目 项目A\n"
            "发发票吧，图片/PDF 都行，发完回复「好了」；有特殊要求一起说。",
        )
        self.assertEqual(reply["app"], self.app_manifest()["id"])

    def test_full_conversation_generates_only_xlsx(self):
        self.step(entry=True)
        self.add_header()
        first = self.file("first.jpg", b"first")
        second = self.file("second.jpg", b"second")
        ack1 = self.step(
            files=[first],
            fields=[json.dumps(invoice_fields("26442000000123456789", "萨莉亚", "*餐饮服务*餐饮费", "80.00"), ensure_ascii=False)],
        )
        self.assertEqual(
            ack1["reply"],
            "已收第 1 张：萨莉亚 ¥80.00。\n"
            "继续发，发完回复「好了」；有特殊要求（项目、某张票的科目等）一起说。",
        )
        ack2 = self.step(
            files=[second],
            fields=[json.dumps(invoice_fields("26442000000123456780", "滴滴出行", "*运输服务*客运服务费", "35.00"), ensure_ascii=False)],
        )
        self.assertEqual(
            ack2["reply"],
            "已收第 2 张：滴滴出行 ¥35.00。\n"
            "继续发，发完回复「好了」；有特殊要求（项目、某张票的科目等）一起说。",
        )

        asked = self.step(done=True)
        self.assertEqual(asked["reply"], "")
        self.assertEqual([row["row"] for row in asked["needs_choices"]], [1, 2])
        self.assertEqual(asked["needs_choices"][0]["seller_name"], "萨莉亚")
        self.assertEqual(asked["allowed_subjects"], fill_form.subjects(reimbursement.TEMPLATE))

        prompt = self.step(choices=["1=餐饮费:业务招待费|员工福利费", "2=交通费:交通费|差旅费"])
        self.assertEqual(
            prompt["reply"],
            "2 张发票已收齐，合计 ¥115.00。\n"
            "最后一步：给 2 张票选科目\n"
            "1）萨莉亚 ¥80.00｜餐饮费：1 业务招待费 / 2 员工福利费\n"
            "2）滴滴出行 ¥35.00｜交通费：1 交通费 / 2 差旅费\n"
            "回编号即可，如「1 1」；都一样就直接回「都是差旅费」。",
        )

        done = self.step(subjects=["1=员工福利费", "2=交通费"])
        self.assertTrue(done["done"])
        self.assertEqual(done["reply"], "")
        self.assertFalse(done["active"])
        output = Path(done["xlsx"])
        self.assertTrue(output.is_file())
        sheet = openpyxl.load_workbook(output)["报销单模板一 (3)"]
        self.assertEqual(sheet["K5"].value, "员工福利费")
        self.assertEqual(sheet["K6"].value, "交通费")
        self.assertEqual(sheet["L5"].value, "项目A")
        self.assertEqual(sheet["M2"].value, "研发")

    def test_images_before_header_still_acknowledge_and_recover(self):
        first = self.file("early.jpg", b"early")
        fields = json.dumps(invoice_fields("26442000000123456789", "萨莉亚", "*餐饮服务*餐饮费", "80.00"), ensure_ascii=False)
        self.step(entry=True)
        early = self.step(files=[first], fields=[fields])
        self.assertEqual(early["phase"], "header")
        self.assertEqual(
            early["reply"],
            "已收第 1 张：萨莉亚 ¥80.00。\n"
            "还差基本信息：报销人、部门（项目没有回「无」）；也可以继续发发票，有特殊要求一起说。",
        )
        done = self.step(done=True)
        self.assertEqual(done["phase"], "header")
        self.assertIn("发票先收着，还差基本信息", done["reply"])

        partial = self.step(headers=["applicant=张三", "department=研发部"])
        self.assertEqual(partial["phase"], "header")
        self.assertIn("已记下：报销人 张三｜部门 研发部", partial["reply"])
        self.assertIn("项目填什么？没有就回「无」", partial["reply"])

        empty_project = self.step(headers=["project=", "category=研发"])
        self.assertEqual(empty_project["phase"], "subject")
        self.assertEqual(empty_project["reply"], "")
        self.assertEqual([row["row"] for row in empty_project["needs_choices"]], [1])
        self.assertIsNotNone(empty_project["app"])

    def test_out_of_order_header_after_images_continues_collecting(self):
        first = self.file("early2.jpg", b"early2")
        fields = json.dumps(invoice_fields("26442000000123456789", "萨莉亚", "*餐饮服务*餐饮费", "80.00"), ensure_ascii=False)
        self.step(entry=True)
        self.step(files=[first], fields=[fields])
        header = self.add_header()
        self.assertEqual(header["phase"], "collect")
        self.assertEqual(
            header["reply"],
            "已记下：报销人 张三｜部门 研发部｜项目 项目A\n"
            "发票已收 1 张，继续发或回复「好了」；有特殊要求一起说。",
        )

    def test_missing_category_returns_needs_category_and_recovers(self):
        self.step(entry=True)
        result = self.step(headers=["applicant=张三", "department=研发部", "project=项目A"])
        self.assertTrue(result.get("needs_category"))
        self.assertEqual(result["allowed_categories"], fill_form.categories(reimbursement.TEMPLATE))
        self.assertEqual(result["reply"], "")
        created = self.step(headers=["category=研发"])
        self.assertEqual(created["phase"], "collect")
        self.assertEqual(
            created["reply"],
            "已记下：报销人 张三｜部门 研发部｜项目 项目A\n"
            "发发票吧，图片/PDF 都行，发完回复「好了」；有特殊要求一起说。",
        )

    def test_cloud_fields_request_does_not_mutate_or_cache(self):
        self.step(entry=True)
        self.add_header()
        image = self.file("invoice.jpg", b"image-bytes")
        asked = self.step(files=[image], message_id="m-1")
        self.assertEqual(asked["needs_fields"], [{"file": image, "name": "invoice.jpg"}])
        self.assertEqual(asked["reply"], "")
        self.assertEqual(self.step().get("active"), True)

        fields = json.dumps(invoice_fields("26442000000123456789", "萨莉亚", "*餐饮服务*餐饮费", "80.00"), ensure_ascii=False)
        added = self.step(files=[image], fields=[fields], message_id="m-1")
        self.assertEqual(
            added["reply"],
            "已收第 1 张：萨莉亚 ¥80.00。\n"
            "继续发，发完回复「好了」；有特殊要求（项目、某张票的科目等）一起说。",
        )
        replay = self.step(files=[image], fields=[fields], message_id="m-1")
        self.assertEqual(replay, added)

    def test_local_recognition_returns_ocr_text_then_adds_with_fields(self):
        reimbursement.CONFIG_PATH.write_text(json.dumps({"recognition": "local"}), encoding="utf-8")
        self.step(entry=True)
        self.add_header()
        image = self.file("local.jpg", b"local-bytes")
        original_extract = reimbursement._extract_embedded_fields
        original_ocr = reimbursement._ocr_text
        self.addCleanup(setattr, reimbursement, "_extract_embedded_fields", original_extract)
        self.addCleanup(setattr, reimbursement, "_ocr_text", original_ocr)
        reimbursement._extract_embedded_fields = lambda _path: {}
        reimbursement._ocr_text = lambda _path: "发票号码：26442000000123456789\n价税合计 ¥80.00"
        asked = self.step(files=[image])
        self.assertEqual(asked["reply"], "")
        self.assertEqual(asked["needs_fields"], [{
            "file": image,
            "name": "local.jpg",
            "ocr_text": "发票号码：26442000000123456789\n价税合计 ¥80.00",
        }])
        fields = json.dumps(invoice_fields("26442000000123456789", "萨莉亚", "*餐饮服务*餐饮费", "80.00"), ensure_ascii=False)
        result = self.step(files=[image], fields=[fields])
        self.assertEqual(
            result["reply"],
            "已收第 1 张：萨莉亚 ¥80.00。\n"
            "继续发，发完回复「好了」；有特殊要求（项目、某张票的科目等）一起说。",
        )

    def test_local_mode_ignores_fields_before_local_ocr_runs(self):
        reimbursement.CONFIG_PATH.write_text(json.dumps({"recognition": "local"}), encoding="utf-8")
        self.step(entry=True)
        self.add_header()
        image = self.file("forced-local.jpg", b"local-image-bytes")
        fields = json.dumps(
            invoice_fields("26442000000123456789", "萨莉亚", "*餐饮服务*餐饮费", "80.00"),
            ensure_ascii=False,
        )
        original_extract = reimbursement._extract_embedded_fields
        original_ocr = reimbursement._ocr_text
        self.addCleanup(setattr, reimbursement, "_extract_embedded_fields", original_extract)
        self.addCleanup(setattr, reimbursement, "_ocr_text", original_ocr)
        reimbursement._extract_embedded_fields = lambda _path: {}
        calls: list[str] = []

        def fake_ocr(path: Path) -> str:
            calls.append(str(path))
            return "发票号码：26442000000123456789\n价税合计 ¥80.00"

        reimbursement._ocr_text = fake_ocr
        asked = self.step(files=[image], fields=[fields])
        self.assertEqual(asked["reply"], "")
        self.assertEqual(calls, [image])
        self.assertEqual(asked["needs_fields"], [{
            "file": image,
            "name": "forced-local.jpg",
            "ocr_text": "发票号码：26442000000123456789\n价税合计 ¥80.00",
        }])
        # A retry without fields reuses the stored OCR text without a second call.
        replay = self.step(files=[image])
        self.assertEqual(replay["needs_fields"][0]["ocr_text"], "发票号码：26442000000123456789\n价税合计 ¥80.00")
        self.assertEqual(calls, [image])
        added = self.step(files=[image], fields=[fields])
        self.assertIn("已收第 1 张：萨莉亚 ¥80.00。", added["reply"])
        # A new /报销 restarts the flow and discards cached OCR text.
        self.step(entry=True)
        self.add_header()
        restarted = self.step(files=[image], fields=[fields])
        self.assertEqual(calls, [image, image])
        self.assertEqual(restarted["needs_fields"][0]["file"], image)

    def test_local_mode_ignores_multiple_and_at_file_fields_before_ocr(self):
        reimbursement.CONFIG_PATH.write_text(json.dumps({"recognition": "local"}), encoding="utf-8")
        self.step(entry=True)
        self.add_header()
        first = self.file("multi-1.jpg", b"multi-1")
        second = self.file("multi-2.png", b"multi-2")
        fields_a = invoice_fields("26442000000123456789", "萨莉亚", "*餐饮服务*餐饮费", "80.00")
        fields_b = invoice_fields("26442000000123456780", "滴滴出行", "*运输服务*客运服务费", "35.00")
        at_file = self.folder / "fields.json"
        at_file.write_text(json.dumps(fields_a, ensure_ascii=False), encoding="utf-8")
        original_extract = reimbursement._extract_embedded_fields
        original_ocr = reimbursement._ocr_text
        self.addCleanup(setattr, reimbursement, "_extract_embedded_fields", original_extract)
        self.addCleanup(setattr, reimbursement, "_ocr_text", original_ocr)
        reimbursement._extract_embedded_fields = lambda _path: {}
        calls: list[str] = []

        def fake_ocr(path: Path) -> str:
            calls.append(str(path))
            return f"OCR {path.name}"

        reimbursement._ocr_text = fake_ocr
        asked = self.step(
            files=[first, second],
            fields=[f"@{at_file}", json.dumps(fields_b, ensure_ascii=False)],
        )
        self.assertEqual(calls, [first, second])
        self.assertEqual(
            [item["ocr_text"] for item in asked["needs_fields"]],
            ["OCR multi-1.jpg", "OCR multi-2.png"],
        )
        result = self.step(
            files=[first, second],
            fields=[json.dumps(fields_a, ensure_ascii=False), json.dumps(fields_b, ensure_ascii=False)],
        )
        self.assertEqual(calls, [first, second])
        self.assertIn("已收第 2 张：滴滴出行 ¥35.00。", result["reply"])

    def test_local_ocr_failure_is_reported_without_adding_row(self):
        reimbursement.CONFIG_PATH.write_text(json.dumps({"recognition": "local"}), encoding="utf-8")
        self.step(entry=True)
        self.add_header()
        image = self.file("broken.jpg", b"broken-bytes")
        fields = json.dumps(
            invoice_fields("26442000000123456789", "萨莉亚", "*餐饮服务*餐饮费", "80.00"),
            ensure_ascii=False,
        )
        original_extract = reimbursement._extract_embedded_fields
        original_ocr = reimbursement._ocr_text
        self.addCleanup(setattr, reimbursement, "_extract_embedded_fields", original_extract)
        self.addCleanup(setattr, reimbursement, "_ocr_text", original_ocr)
        reimbursement._extract_embedded_fields = lambda _path: {}

        def fail_ocr(path: Path) -> str:
            raise reimbursement.WorkflowError("v-lens-empty-text", f"{path.name}：本地 OCR 没有返回文字")

        reimbursement._ocr_text = fail_ocr
        result = self.step(files=[image], fields=[fields])
        self.assertIn("本地 OCR 没有返回文字", result["reply"])
        manifests = list(reimbursement.ROOT.glob("*/manifest.json"))
        self.assertEqual(len(manifests), 1)
        manifest = json.loads(manifests[0].read_text(encoding="utf-8"))
        self.assertEqual(manifest["materials"], [])
        self.assertEqual(manifest["form"]["rows"], [])

    def test_local_mode_ignores_malformed_fields_before_ocr(self):
        reimbursement.CONFIG_PATH.write_text(json.dumps({"recognition": "local"}), encoding="utf-8")
        self.step(entry=True)
        self.add_header()
        image = self.file("malformed-fields.jpg", b"malformed-fields")
        original_extract = reimbursement._extract_embedded_fields
        original_ocr = reimbursement._ocr_text
        self.addCleanup(setattr, reimbursement, "_extract_embedded_fields", original_extract)
        self.addCleanup(setattr, reimbursement, "_ocr_text", original_ocr)
        reimbursement._extract_embedded_fields = lambda _path: {}
        calls: list[str] = []

        def fake_ocr(path: Path) -> str:
            calls.append(str(path))
            return "OCR text"

        reimbursement._ocr_text = fake_ocr
        asked = self.step(files=[image], fields=["not-json"])
        self.assertEqual(calls, [image])
        self.assertEqual(asked["needs_fields"][0]["ocr_text"], "OCR text")
        self.assertEqual(asked["reply"], "")

    def test_mixed_turn_carries_acks_into_subject_prompt(self):
        self.step(entry=True)
        image = self.file("mixed.jpg", b"mixed-bytes")
        fields = json.dumps(
            invoice_fields("26442000000123456789", "萨莉亚", "*餐饮服务*餐饮费", "80.00"),
            ensure_ascii=False,
        )
        asked = self.step(
            headers=["applicant=张三", "department=研发部", "project=项目A", "category=研发"],
            files=[image],
            fields=[fields],
            done=True,
        )
        self.assertEqual(asked["reply"], "")
        self.assertEqual([row["row"] for row in asked["needs_choices"]], [1])
        prompt = self.step(choices=["1=餐饮费:业务招待费|员工福利费"])
        self.assertIn("已记下：报销人 张三｜部门 研发部｜项目 项目A", prompt["reply"])
        self.assertIn("已收第 1 张：萨莉亚 ¥80.00。", prompt["reply"])
        self.assertIn("最后一步：给 1 张票选科目", prompt["reply"])
        self.assertIn("1）萨莉亚 ¥80.00｜餐饮费：1 业务招待费 / 2 员工福利费", prompt["reply"])

    def test_partial_subjects_new_invoice_and_rerender_recover(self):
        self.step(entry=True)
        self.add_header()
        files = [self.file(f"f{index}.jpg", bytes([index])) for index in range(3)]
        numbers = ["26442000000123456789", "26442000000123456780", "26442000000123456781"]
        sellers = ["萨莉亚", "滴滴出行", "麦当劳"]
        items = ["*餐饮服务*餐饮费", "*运输服务*客运服务费", "*餐饮服务*餐饮费"]
        amounts = ["80.00", "35.00", "20.00"]
        for index, path in enumerate(files[:2]):
            fields = json.dumps(
                invoice_fields(numbers[index], sellers[index], items[index], amounts[index]), ensure_ascii=False
            )
            self.step(files=[path], fields=[fields])
        self.step(done=True)
        self.step(choices=["1=餐饮费:业务招待费|员工福利费", "2=交通费:交通费|差旅费"])
        partial = self.step(subjects=["1=员工福利费"])
        self.assertIn("已记下第 1 张：员工福利费。", partial["reply"])
        self.assertIn("还差 1 张：", partial["reply"])
        self.assertIn("2）滴滴出行 ¥35.00｜交通费：1 交通费 / 2 差旅费", partial["reply"])

        fields = json.dumps(invoice_fields(numbers[2], sellers[2], items[2], amounts[2]), ensure_ascii=False)
        late = self.step(files=[files[2]], fields=[fields])
        self.assertEqual(late["phase"], "subject")
        self.assertEqual(late["reply"], "")
        self.assertEqual([row["row"] for row in late["needs_choices"]], [3])

        off_script = self.step()
        self.assertTrue(off_script.get("needs_choices"))

        resumed = self.step(choices=["3=餐饮费:业务招待费|员工福利费"])
        self.assertIn("还差 2 张：", resumed["reply"])
        self.assertIn("2）滴滴出行 ¥35.00｜交通费：1 交通费 / 2 差旅费", resumed["reply"])
        self.assertIn("3）麦当劳 ¥20.00｜餐饮费：1 业务招待费 / 2 员工福利费", resumed["reply"])

        done = self.step(subjects=["2=交通费", "3=员工福利费"])
        self.assertTrue(done["done"])
        sheet = openpyxl.load_workbook(Path(done["xlsx"]))["报销单模板一 (3)"]
        self.assertEqual(sheet["K5"].value, "员工福利费")
        self.assertEqual(sheet["K6"].value, "交通费")
        self.assertEqual(sheet["K7"].value, "员工福利费")

    def test_invalid_inputs_rejected_and_cancel_works(self):
        self.step(entry=True)
        with self.assertRaises(reimbursement.WorkflowError) as caught:
            self.step(subjects=["1=餐费"])
        self.assertEqual(caught.exception.code, "no-app")
        invalid_category = self.step(headers=["category=不存在"])
        self.assertTrue(invalid_category["needs_user"])
        self.assertIn("类别只能是", invalid_category["reply"])
        self.add_header()
        image = self.file("third.jpg", b"third-bytes")
        fields = json.dumps(invoice_fields("26442000000123456789", "萨莉亚", "*餐饮服务*餐饮费", "80.00"), ensure_ascii=False)
        self.step(files=[image], fields=[fields])
        invalid_subject = self.step(subjects=["1=餐费"])
        self.assertTrue(invalid_subject["needs_user"])
        self.assertIn("没有「餐费」这个科目", invalid_subject["reply"])
        self.assertEqual(self.app_manifest()["form"]["rows"][0]["subject"], "")
        self.assertTrue(invalid_subject["reply"].endswith("请从中选一个，或说取消。"))
        # The rejection is cached for the same message id and does not loop state.
        replay = self.step(subjects=["1=餐费"], message_id="same-message")
        repeat = self.step(subjects=["1=餐费"], message_id="same-message")
        self.assertEqual(replay, repeat)

        cancelled = self.step(cancel=True)
        self.assertEqual(cancelled["reply"], "已取消本次报销，未生成报销单。")
        self.assertFalse(cancelled["active"])
        idle = self.step()
        self.assertFalse(idle["active"])

    def test_invalid_subject_reply_does_not_partially_update_other_rows(self):
        self.step(entry=True)
        self.add_header()
        first = self.file("first-atomic.jpg", b"first-atomic")
        second = self.file("second-atomic.jpg", b"second-atomic")
        fields_a = json.dumps(
            invoice_fields("26442000000123456789", "萨莉亚", "*餐饮服务*餐饮费", "80.00"),
            ensure_ascii=False,
        )
        fields_b = json.dumps(
            invoice_fields("26442000000123456780", "滴滴出行", "*运输服务*客运服务费", "35.00"),
            ensure_ascii=False,
        )
        self.step(files=[first], fields=[fields_a])
        self.step(files=[second], fields=[fields_b])
        self.step(done=True)
        invalid = self.step(subjects=["1=员工福利费", "2=回家报销"])
        self.assertTrue(invalid["needs_user"])
        self.assertIn("没有「回家报销」这个科目", invalid["reply"])
        rows = self.app_manifest()["form"]["rows"]
        self.assertEqual([row["subject"] for row in rows], ["", ""])
        valid = self.step(subjects=["1=员工福利费", "2=员工福利费"])
        self.assertTrue(valid["done"])
        rows = self.app_manifest()["form"]["rows"]
        self.assertEqual([row["subject"] for row in rows], ["员工福利费", "员工福利费"])

    def test_entry_restarts_current_flow(self):
        started = self.step(entry=True)
        self.assertEqual(started["phase"], "header")
        first = self.add_header()
        self.assertEqual(first["phase"], "collect")
        image = self.file("restart.jpg", b"restart")
        fields = json.dumps(
            invoice_fields("26442000000123456789", "萨莉亚", "*餐饮服务*餐饮费", "80.00"),
            ensure_ascii=False,
        )
        self.step(files=[image], fields=[fields])
        restarted = self.step(entry=True)
        self.assertEqual(restarted["phase"], "header")
        self.assertEqual(restarted["reply"], flow.OPENING_PROMPT)
        first_manifest = json.loads(
            (reimbursement.ROOT / first["app"] / "manifest.json").read_text(encoding="utf-8")
        )
        self.assertEqual(first_manifest["lifecycle"], "canceled")
        self.assertEqual(self.step(files=[image], fields=[fields])["phase"], "header")
        second = self.step(headers=[
            "applicant=李四", "department=销售部", "project=", "category=销售",
        ])
        self.assertEqual(second["phase"], "collect")
        self.assertNotEqual(second["app"], first["app"])
        self.assertEqual(len(list(reimbursement.ROOT.glob("*/manifest.json"))), 2)
        # The invoice queued before the new header was flushed into the new
        # app, and the canceled draft's copy no longer blocks it.
        second_manifest = json.loads(
            (reimbursement.ROOT / second["app"] / "manifest.json").read_text(encoding="utf-8")
        )
        self.assertEqual(len(second_manifest["materials"]), 1)
        self.assertEqual(second_manifest["form"]["rows"][0]["summary"], "餐饮费")

    def test_cancel_marks_canceled_and_keeps_files(self):
        self.step(entry=True)
        created = self.add_header()
        image = self.file("cancel.jpg", b"cancel")
        self.step(files=[image], fields=[json.dumps(
            invoice_fields("26442000000123456789", "萨莉亚", "*餐饮服务*餐饮费", "80.00"), ensure_ascii=False
        )])
        cancelled = self.step(cancel=True)
        self.assertEqual(cancelled["reply"], "已取消本次报销，未生成报销单。")
        self.assertFalse(cancelled["active"])
        app_dir = reimbursement.ROOT / created["app"]
        self.assertTrue(app_dir.is_dir())
        manifest = json.loads((app_dir / "manifest.json").read_text(encoding="utf-8"))
        self.assertEqual(manifest["lifecycle"], "canceled")
        self.assertTrue(list((app_dir / "materials").iterdir()))
        idle = self.step()
        self.assertFalse(idle["active"])

    def user_template(self) -> Path:
        workbook = openpyxl.load_workbook(reimbursement.TEMPLATE)
        workbook["报销单模板一 (3)"]["A2"] = "用户上传模板"
        path = self.folder / "用户模板.xlsx"
        workbook.save(path)
        return path

    def test_template_uploaded_before_entry_is_remembered(self):
        template = self.user_template()
        saved = self.step(template=str(template))
        self.assertTrue(saved["template_saved"])
        self.assertIn("已收到报销模板", saved["reply"])
        self.step(entry=True)
        header = self.add_header()
        app = header["app"]
        manifest = json.loads((reimbursement.ROOT / app / "manifest.json").read_text(encoding="utf-8"))
        self.assertEqual(manifest["template"]["source"], "user")
        image = self.file("tpl.jpg", b"tpl-invoice")
        fields = json.dumps(invoice_fields("26442000000123456789", "萨莉亚", "*餐饮服务*餐饮费", "80.00"), ensure_ascii=False)
        self.step(files=[image], fields=[fields])
        self.step(done=True)
        self.step(choices=["1=餐饮费:业务招待费|员工福利费"])
        done = self.step(subjects=["1=员工福利费"])
        self.assertTrue(done["done"])
        sheet = openpyxl.load_workbook(Path(done["xlsx"]))["报销单模板一 (3)"]
        self.assertEqual(sheet["A2"].value, "用户上传模板")

    def test_template_uploaded_during_active_flow_attaches_to_app(self):
        self.step(entry=True)
        created = self.add_header()
        app = created["app"]
        template = self.user_template()
        self.step(template=str(template))
        manifest = json.loads((reimbursement.ROOT / app / "manifest.json").read_text(encoding="utf-8"))
        self.assertEqual(manifest["template"]["source"], "user")
        self.assertTrue((reimbursement.ROOT / app / manifest["template"]["file"]).is_file())

    def add_invoice(self, name: str, data: bytes, number: str, seller: str, item: str, amount: str) -> dict:
        path = self.file(name, data)
        fields = json.dumps(invoice_fields(number, seller, item, amount), ensure_ascii=False)
        return self.step(files=[path], fields=[fields])

    def test_remove_single_invoice_recalculates_and_drops_material(self):
        self.step(entry=True)
        self.add_header()
        self.add_invoice("one.jpg", b"one", "26442000000123456789", "萨莉亚", "*餐饮服务*餐饮费", "80.00")
        self.add_invoice("two.jpg", b"two", "26442000000123456780", "滴滴出行", "*运输服务*客运服务费", "35.00")
        manifest = self.app_manifest()
        removed_file = reimbursement.ROOT / manifest["id"] / manifest["materials"][1]["file"]
        self.assertTrue(removed_file.is_file())

        removed = self.step(removes=[2])
        self.assertEqual(
            removed["reply"],
            "已撤回第 2 张（滴滴出行 ¥35.00）。\n"
            "现有 1 张，合计 ¥80.00：\n"
            "1）萨莉亚 ¥80.00\n"
            "继续发，发完回复「好了」；有特殊要求（项目、某张票的科目等）一起说。",
        )
        manifest = self.app_manifest()
        self.assertEqual(len(manifest["form"]["rows"]), 1)
        self.assertEqual([m["kind"] for m in manifest["materials"]], ["invoice"])
        self.assertEqual(manifest["form"]["rows"][0]["summary"], "餐饮费")
        self.assertFalse(removed_file.exists())

        self.step(done=True)
        prompt = self.step(choices=["1=餐饮费:业务招待费|员工福利费"])
        self.assertIn("1 张发票已收齐，合计 ¥80.00。", prompt["reply"])
        done = self.step(subjects=["1=员工福利费"])
        self.assertTrue(done["done"])
        sheet = openpyxl.load_workbook(Path(done["xlsx"]))["报销单模板一 (3)"]
        self.assertEqual(sheet["I5"].value, 80)
        self.assertEqual(sheet["K5"].value, "员工福利费")

    def test_replace_invoice_clears_subject_updates_total_and_rejects_duplicate(self):
        self.step(entry=True)
        self.add_header()
        first = self.file("replace-first.jpg", b"replace-first")
        fields_a = json.dumps(
            invoice_fields("26442000000123456789", "萨莉亚", "*餐饮服务*餐饮费", "80.00"),
            ensure_ascii=False,
        )
        self.step(files=[first], fields=[fields_a])
        self.add_invoice("replace-second.jpg", b"replace-second", "26442000000123456780", "滴滴出行", "*运输服务*客运服务费", "35.00")
        old_manifest = self.app_manifest()
        old_file = reimbursement.ROOT / old_manifest["id"] / old_manifest["materials"][1]["file"]

        replacement = self.file("replacement.jpg", b"replacement")
        new_fields = json.dumps(
            invoice_fields("26442000000123456781", "麦当劳", "*餐饮服务*餐饮费", "55.00"),
            ensure_ascii=False,
        )
        replaced = self.step(files=[replacement], replaces=["2"], fields=[new_fields])
        self.assertEqual(
            replaced["reply"],
            "已用 麦当劳 ¥55.00 替换第 2 张（原 滴滴出行 ¥35.00）。\n"
            "现有 2 张，合计 ¥135.00：\n"
            "1）萨莉亚 ¥80.00\n"
            "2）麦当劳 ¥55.00\n"
            "继续发，发完回复「好了」；有特殊要求（项目、某张票的科目等）一起说。",
        )
        manifest = self.app_manifest()
        self.assertEqual(len(manifest["materials"]), 2)
        self.assertEqual(manifest["form"]["rows"][1]["summary"], "餐饮费")
        self.assertEqual(manifest["form"]["rows"][1]["amount"], "55.00")
        self.assertEqual(manifest["form"]["rows"][1]["subject"], "")
        self.assertEqual(manifest["materials"][1]["sha256"], reimbursement._sha256(Path(replacement)))
        self.assertFalse(old_file.exists())

        duplicate = self.step(files=[first], replaces=["2"], fields=[fields_a])
        self.assertIn("第 2 张没换成：这张票已在本单第 1 张", duplicate["reply"])
        self.assertEqual(self.app_manifest()["form"]["rows"][1]["amount"], "55.00")

        self.step(done=True)
        self.step(choices=["1=餐饮费:业务招待费|员工福利费", "2=餐饮费:业务招待费|员工福利费"])
        done = self.step(subjects=["1=员工福利费", "2=业务招待费"])
        self.assertTrue(done["done"])
        sheet = openpyxl.load_workbook(Path(done["xlsx"]))["报销单模板一 (3)"]
        self.assertEqual(sheet["I25"].value, 135)
        self.assertEqual(sheet["K5"].value, "员工福利费")
        self.assertEqual(sheet["K6"].value, "业务招待费")

    def test_reocr_local_reopens_and_preserves_valid_subject(self):
        self.step(entry=True)
        self.add_header()
        self.add_invoice("reocr.jpg", b"reocr-image", "26442000000123456789", "萨莉亚", "*餐饮服务*餐饮费", "80.00")
        self.step(done=True)
        self.step(choices=["1=餐饮费:业务招待费|员工福利费"])
        first = self.step(subjects=["1=员工福利费"])
        self.assertTrue(first["done"])
        first_output = Path(first["xlsx"])
        app_id = self.app_manifest()["id"]

        reimbursement.CONFIG_PATH.write_text(json.dumps({"recognition": "local"}), encoding="utf-8")
        original_extract = reimbursement._extract_embedded_fields
        original_ocr = reimbursement._ocr_text
        self.addCleanup(setattr, reimbursement, "_extract_embedded_fields", original_extract)
        self.addCleanup(setattr, reimbursement, "_ocr_text", original_ocr)
        reimbursement._extract_embedded_fields = lambda _path: {}
        reimbursement._ocr_text = lambda _path: "重新识别 OCR 文本"
        asked = self.step(reocrs=[1])
        self.assertEqual(asked["reply"], "")
        manifest = self.app_manifest()
        stored = (reimbursement.ROOT / app_id / manifest["materials"][0]["file"]).resolve()
        actual_needs = [{**item, "file": str(Path(item["file"]).resolve())} for item in asked["needs_fields"]]
        self.assertEqual(actual_needs, [{
            "file": str(stored),
            "name": stored.name,
            "ocr_text": "重新识别 OCR 文本",
            "action": "reocr",
            "row": 1,
        }])
        self.assertEqual(manifest["lifecycle"], "draft")

        updated_fields = json.dumps(
            invoice_fields("26442000000123456789", "萨莉亚", "*餐饮服务*餐饮费", "120.00"),
            ensure_ascii=False,
        )
        updated = self.step(reocrs=[1], fields=[updated_fields])
        self.assertEqual(
            updated["reply"],
            "已重新打开上一笔报销单，可继续修改。\n"
            "已重新识别第 1 张：萨莉亚 ¥120.00（原 萨莉亚 ¥80.00）。\n"
            "现有 1 张，合计 ¥120.00：\n"
            "1）萨莉亚 ¥120.00｜员工福利费\n"
            "继续发，发完回复「好了」；有特殊要求（项目、某张票的科目等）一起说。",
        )
        manifest = self.app_manifest()
        self.assertEqual(manifest["form"]["rows"][0]["amount"], "120.00")
        self.assertEqual(manifest["form"]["rows"][0]["subject"], "员工福利费")
        self.assertEqual(manifest["materials"][0]["fields"]["total_with_tax"], "120.00")

        regenerated = self.step(done=True)
        self.assertTrue(regenerated["done"])
        second_output = Path(regenerated["xlsx"])
        self.assertNotEqual(second_output, first_output)
        self.assertTrue(first_output.is_file())
        sheet = openpyxl.load_workbook(second_output)["报销单模板一 (3)"]
        self.assertEqual(sheet["I5"].value, 120)
        self.assertEqual(sheet["I25"].value, 120)
        self.assertEqual(sheet["K5"].value, "员工福利费")
        self.assertEqual(len(self.app_manifest()["exports"]), 2)

    def test_reopen_completed_order_replaces_row_and_regenerates(self):
        self.step(entry=True)
        self.add_header()
        self.add_invoice("reopen-one.jpg", b"reopen-one", "26442000000123456789", "萨莉亚", "*餐饮服务*餐饮费", "80.00")
        self.add_invoice("reopen-two.jpg", b"reopen-two", "26442000000123456780", "滴滴出行", "*运输服务*客运服务费", "35.00")
        self.step(done=True)
        self.step(choices=["1=餐饮费:业务招待费|员工福利费", "2=交通费:交通费|差旅费"])
        first = self.step(subjects=["1=员工福利费", "2=交通费"])
        self.assertTrue(first["done"])
        first_output = Path(first["xlsx"])

        reopened = self.step(reopen=True)
        self.assertEqual(
            reopened["reply"],
            "已重新打开上一笔报销单。\n"
            "现有 2 张，合计 ¥115.00：\n"
            "1）萨莉亚 ¥80.00｜员工福利费\n"
            "2）滴滴出行 ¥35.00｜交通费\n"
            "可撤回/替换/重新识别某张，或回复「好了」重新生成。",
        )
        self.assertTrue(reopened["active"])
        self.assertEqual(self.app_manifest()["lifecycle"], "draft")

        replacement = self.file("reopen-new.jpg", b"reopen-new")
        new_fields = json.dumps(
            invoice_fields("26442000000123456781", "麦当劳", "*餐饮服务*餐饮费", "50.00"),
            ensure_ascii=False,
        )
        replaced = self.step(files=[replacement], replaces=["2"], fields=[new_fields])
        self.assertIn("已用 麦当劳 ¥50.00 替换第 2 张（原 滴滴出行 ¥35.00）。", replaced["reply"])
        self.assertIn("现有 2 张，合计 ¥130.00：", replaced["reply"])
        self.assertIn("1）萨莉亚 ¥80.00｜员工福利费", replaced["reply"])
        self.assertIn("2）麦当劳 ¥50.00", replaced["reply"])

        self.step(done=True)
        choices = self.step(choices=["2=餐饮费:业务招待费|员工福利费"])
        self.assertIn("还差 1 张：", choices["reply"])
        done = self.step(subjects=["2=业务招待费"])
        self.assertTrue(done["done"])
        output = Path(done["xlsx"])
        self.assertNotEqual(output, first_output)
        self.assertTrue(first_output.is_file())
        sheet = openpyxl.load_workbook(output)["报销单模板一 (3)"]
        self.assertEqual(sheet["I25"].value, 130)
        self.assertEqual(sheet["K5"].value, "员工福利费")
        self.assertEqual(sheet["K6"].value, "业务招待费")

    def test_remove_queued_invoice_before_app_and_invalid_rows_report_user_errors(self):
        self.step(entry=True)
        self.add_invoice("queued-one.jpg", b"queued-one", "26442000000123456789", "萨莉亚", "*餐饮服务*餐饮费", "80.00")
        self.add_invoice("queued-two.jpg", b"queued-two", "26442000000123456780", "滴滴出行", "*运输服务*客运服务费", "35.00")
        removed = self.step(removes=[1])
        self.assertIn("已撤回第 1 张（萨莉亚 ¥80.00）。", removed["reply"])
        self.assertIn("现有 1 张，合计 ¥35.00：", removed["reply"])
        self.assertIn("1）滴滴出行 ¥35.00", removed["reply"])
        self.assertIn("还差基本信息", removed["reply"])

        missing = self.step(removes=[5])
        self.assertTrue(missing["needs_user"])
        self.assertEqual(missing["reply"], "没有第 5 张")
        conflict = self.step(removes=[1], files=[self.file("conflict.jpg", b"conflict")], replaces=["1"])
        self.assertTrue(conflict["needs_user"])
        self.assertIn("重复处理", conflict["reply"])

        created = self.add_header()
        self.assertEqual(created["phase"], "collect")
        manifest = self.app_manifest()
        self.assertEqual(len(manifest["form"]["rows"]), 1)
        self.assertEqual(manifest["form"]["rows"][0]["summary"], "客运服务费")

if __name__ == "__main__":
    unittest.main()
