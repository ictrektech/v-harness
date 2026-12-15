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
        self.assertEqual(started["reply"], "请回复报销人、部门、项目，例如：张三 研发部 项目A")
        reply = self.add_header()
        self.assertEqual(reply["phase"], "collect")
        self.assertEqual(reply["reply"], "好的。请一张一张发发票图片，发完回复「好了」。")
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
        self.assertEqual(ack1["reply"], "已收第 1 张：萨莉亚 ¥80.00。\n继续发，发完回复「好了」。")
        ack2 = self.step(
            files=[second],
            fields=[json.dumps(invoice_fields("26442000000123456780", "滴滴出行", "*运输服务*客运服务费", "35.00"), ensure_ascii=False)],
        )
        self.assertEqual(ack2["reply"], "已收第 2 张：滴滴出行 ¥35.00。\n继续发，发完回复「好了」。")

        asked = self.step(done=True)
        self.assertEqual(asked["reply"], "")
        self.assertEqual([row["row"] for row in asked["needs_choices"]], [1, 2])
        self.assertEqual(asked["needs_choices"][0]["seller_name"], "萨莉亚")
        self.assertEqual(asked["allowed_subjects"], fill_form.subjects(reimbursement.TEMPLATE))

        prompt = self.step(choices=["1=餐饮费:业务招待费|员工福利费", "2=交通费:交通费|差旅费"])
        self.assertEqual(
            prompt["reply"],
            "还差二项：\n第 1 张餐饮费选科目：1 业务招待费 / 2 员工福利费\n"
            "第 2 张交通费选科目：1 交通费 / 2 差旅费",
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
            "已收第 1 张：萨莉亚 ¥80.00。\n请回复报销人、部门、项目，例如：张三 研发部 项目A",
        )
        done = self.step(done=True)
        self.assertEqual(done["phase"], "header")
        self.assertIn("好的，已收 1 张。", done["reply"])

        partial = self.step(headers=["applicant=张三", "department=研发部"])
        self.assertEqual(partial["phase"], "header")
        self.assertIn("还差：项目", partial["reply"])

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
        self.assertEqual(header["reply"], "好的，已收 1 张。继续发，发完回复「好了」。")

    def test_missing_category_returns_needs_category_and_recovers(self):
        self.step(entry=True)
        result = self.step(headers=["applicant=张三", "department=研发部", "project=项目A"])
        self.assertTrue(result.get("needs_category"))
        self.assertEqual(result["allowed_categories"], fill_form.categories(reimbursement.TEMPLATE))
        self.assertEqual(result["reply"], "")
        created = self.step(headers=["category=研发"])
        self.assertEqual(created["phase"], "collect")
        self.assertIn("好的。请一张一张发发票图片", created["reply"])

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
        self.assertEqual(added["reply"], "已收第 1 张：萨莉亚 ¥80.00。\n继续发，发完回复「好了」。")
        replay = self.step(files=[image], fields=[fields], message_id="m-1")
        self.assertEqual(replay, added)

    def test_local_recognition_adds_invoice_without_fields(self):
        reimbursement.CONFIG_PATH.write_text(json.dumps({"recognition": "local"}), encoding="utf-8")
        self.step(entry=True)
        self.add_header()
        image = self.file("local.jpg", b"local-bytes")
        original_extract = reimbursement._extract_embedded_fields
        original_recognise = reimbursement._recognise_with_retry
        self.addCleanup(setattr, reimbursement, "_extract_embedded_fields", original_extract)
        self.addCleanup(setattr, reimbursement, "_recognise_with_retry", original_recognise)
        reimbursement._extract_embedded_fields = lambda _path: {}
        reimbursement._recognise_with_retry = lambda _path: invoice_fields(
            "26442000000123456789", "萨莉亚", "*餐饮服务*餐饮费", "80.00"
        )
        result = self.step(files=[image])
        self.assertEqual(result["reply"], "已收第 1 张：萨莉亚 ¥80.00。\n继续发，发完回复「好了」。")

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
        self.assertIn("还差一项：", partial["reply"])
        self.assertIn("第 2 张交通费选科目", partial["reply"])

        fields = json.dumps(invoice_fields(numbers[2], sellers[2], items[2], amounts[2]), ensure_ascii=False)
        late = self.step(files=[files[2]], fields=[fields])
        self.assertEqual(late["phase"], "subject")
        self.assertEqual(late["reply"], "")
        self.assertEqual([row["row"] for row in late["needs_choices"]], [3])

        off_script = self.step()
        self.assertTrue(off_script.get("needs_choices"))

        resumed = self.step(choices=["3=餐饮费:业务招待费|员工福利费"])
        self.assertIn("还差二项：", resumed["reply"])
        self.assertIn("第 2 张交通费选科目", resumed["reply"])
        self.assertIn("第 3 张餐饮费选科目", resumed["reply"])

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
        with self.assertRaises(reimbursement.WorkflowError) as caught:
            self.step(headers=["category=不存在"])
        self.assertEqual(caught.exception.code, "invalid-category")
        self.add_header()
        image = self.file("third.jpg", b"third-bytes")
        fields = json.dumps(invoice_fields("26442000000123456789", "萨莉亚", "*餐饮服务*餐饮费", "80.00"), ensure_ascii=False)
        self.step(files=[image], fields=[fields])
        with self.assertRaises(reimbursement.WorkflowError) as caught:
            self.step(subjects=["1=餐费"])
        self.assertEqual(caught.exception.code, "invalid-subject")

        cancelled = self.step(cancel=True)
        self.assertEqual(cancelled["reply"], "已取消本次报销。")
        self.assertFalse(cancelled["active"])
        idle = self.step()
        self.assertFalse(idle["active"])

    def test_entry_restarts_current_flow(self):
        started = self.step(entry=True)
        self.assertEqual(started["phase"], "header")
        first = self.add_header()
        self.assertEqual(first["phase"], "collect")
        restarted = self.step(entry=True)
        self.assertEqual(restarted["phase"], "header")
        self.assertEqual(restarted["reply"], "请回复报销人、部门、项目，例如：张三 研发部 项目A")
        second = self.step(headers=[
            "applicant=李四", "department=销售部", "project=", "category=销售",
        ])
        self.assertEqual(second["phase"], "collect")
        self.assertNotEqual(second["app"], first["app"])
        self.assertEqual(len(list(reimbursement.ROOT.glob("*/manifest.json"))), 2)

    def test_cancel_marks_canceled_and_keeps_files(self):
        self.step(entry=True)
        created = self.add_header()
        image = self.file("cancel.jpg", b"cancel")
        self.step(files=[image], fields=[json.dumps(
            invoice_fields("26442000000123456789", "萨莉亚", "*餐饮服务*餐饮费", "80.00"), ensure_ascii=False
        )])
        cancelled = self.step(cancel=True)
        self.assertEqual(cancelled["reply"], "已取消本次报销。")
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

if __name__ == "__main__":
    unittest.main()
