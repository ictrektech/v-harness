#!/usr/bin/env python3
"""Checks for the template, deterministic fill and workflow."""

from __future__ import annotations

import contextlib
import io
import json
import re
import shutil
import subprocess
import sys
import tempfile
import unittest
from unittest import mock
import zipfile
from pathlib import Path

import openpyxl

SKILL = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(SKILL / "scripts"))

import fill_form  # noqa: E402
import reimbursement  # noqa: E402

TEMPLATE = SKILL / "assets" / "费用报销单模板一.xlsx"


def user_template_path(folder: str) -> Path:
    workbook = openpyxl.load_workbook(TEMPLATE)
    workbook["报销单模板一 (3)"]["A2"] = "用户上传模板"
    target = Path(folder) / "用户模板.xlsx"
    workbook.save(target)
    return target


def row(**overrides):
    base = {
        "date": "2026.12.1",
        "applicant": "张三",
        "summary": "测试摘要",
        "amount": "100.00",
        "subject": "办公费",
        "special_invoice": False,
    }
    base.update(overrides)
    return base


def payload(**overrides):
    base = {
        "department": "软件开发部",
        "category": "管理",
        "applicant": "张三",
        "filler": "张三",
        "fill_date": "2026-12-07",
        "pages": 3,
        "loan": "0",
        "rows": [row()],
    }
    base.update(overrides)
    return base


class FillTests(unittest.TestCase):
    def run_fill(self, data, check=False):
        folder = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, folder, True)
        source = Path(folder) / "input.json"
        output = Path(folder) / "out.xlsx"
        source.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
        return fill_form.fill(source, output, TEMPLATE, check), output

    def test_template_is_clean_and_keeps_its_contract(self):
        workbook = openpyxl.load_workbook(TEMPLATE)
        self.assertEqual(
            workbook.sheetnames,
            ["报销单模板一 (3)", "报销单模板一", "合并粘贴示例"],
        )
        sheet = workbook["报销单模板一 (3)"]
        areas = sheet.print_area if isinstance(sheet.print_area, list) else [sheet.print_area]
        self.assertTrue(all(area.endswith("!$A$1:$M$34") or area == "$A$1:$M$34" for area in areas))
        self.assertEqual(sheet.page_setup.orientation, "landscape")
        self.assertEqual(sheet["I25"].value, "=SUM(I5:I24)")
        formula = sheet["B28"].value
        self.assertTrue(type(formula).__name__ == "ArrayFormula" or (isinstance(formula, str) and formula.startswith("=")))
        self.assertIsNone(sheet["D5"].value)
        self.assertIsNone(sheet["M1"].value)
        self.assertEqual([sheet[f"A{i}"].value for i in range(5, 25)], list(range(1, 21)))

    def test_fills_header_rows_and_merged_cells(self):
        receipt, output = self.run_fill(
            payload(pages=20, rows=[row(amount="108.93"), row(date="2026.12.2", amount="45", subject="交通费")])
        )
        self.assertEqual(receipt["totals"]["amount"], "153.93")
        self.assertEqual(receipt["totals"]["pages_upper"], "贰拾")
        sheet = openpyxl.load_workbook(output)["报销单模板一 (3)"]
        self.assertEqual(sheet["M1"].value, "软件开发部")
        self.assertEqual(sheet["M2"].value, "管理")
        self.assertIn("贰拾", sheet["L3"].value)
        self.assertEqual(sheet["D5"].value, "测试摘要")
        self.assertEqual(sheet["I5"].value, 108.93)
        self.assertEqual(sheet["J5"].value, None)
        self.assertEqual(sheet["K5"].value, "办公费")
        self.assertEqual(sheet["J34"].value, "张三")
        self.assertEqual(sheet["C26"].value, 153.93)

    def test_special_invoice_fills_tax_only(self):
        receipt, output = self.run_fill(payload(rows=[row(amount="113", tax="13", special_invoice=True)]))
        self.assertEqual(receipt["totals"]["tax"], "13.00")
        self.assertEqual(openpyxl.load_workbook(output)["报销单模板一 (3)"]["J5"].value, 13.0)

    def test_saved_file_keeps_none_fill_for_voffice(self):
        # openpyxl drops patternType="none" from the shared fill; LibreOffice
        # based viewers render the bare <patternFill/> as solid black.
        _, output = self.run_fill(payload())
        with zipfile.ZipFile(output) as archive:
            styles = archive.read("xl/styles.xml").decode("utf-8")
        self.assertIsNone(re.search(r"<patternFill\s*/>", styles))
        self.assertIn('patternType="none"', styles)

    def test_output_copies_template_entries_byte_for_byte(self):
        # Zip surgery must not rewrite anything except the filled worksheet
        # and the active tab, so viewer quirks in re-serialised styles can
        # never regress.
        _, output = self.run_fill(payload())
        with zipfile.ZipFile(TEMPLATE) as template, zipfile.ZipFile(output) as saved:
            self.assertEqual(set(template.namelist()), set(saved.namelist()))
            changed = {name for name in template.namelist() if template.read(name) != saved.read(name)}
        self.assertEqual(
            changed,
            {"xl/worksheets/sheet3.xml", "xl/workbook.xml"},
        )

    def test_unknown_subject_is_rejected(self):
        with self.assertRaises(fill_form.FormError) as caught:
            self.run_fill(payload(rows=[row(subject="餐费")]))
        self.assertEqual(caught.exception.code, "invalid-subject")
        self.assertIn("不在模板里", caught.exception.message)

    def test_unknown_category_names_the_four_options(self):
        with self.assertRaises(fill_form.FormError) as caught:
            self.run_fill(payload(category="管理层"))
        self.assertEqual(caught.exception.code, "invalid-category")
        self.assertIn("研发", caught.exception.message)
        self.assertIn("生产制造", caught.exception.message)
        self.assertIn("销售", caught.exception.message)
        self.assertIn("管理", caught.exception.message)

    def test_empty_subject_says_it_is_empty(self):
        with self.assertRaises(fill_form.FormError) as caught:
            self.run_fill(payload(rows=[row(subject="")]))
        self.assertEqual(caught.exception.code, "missing-subject")
        self.assertIn("还没填科目", caught.exception.message)

    def test_only_the_filled_sheet_stays_visible(self):
        _, output = self.run_fill(payload())
        workbook = openpyxl.load_workbook(output)
        self.assertEqual(workbook["报销单模板一 (3)"].sheet_state, "visible")
        self.assertEqual(workbook["报销单模板一"].sheet_state, "hidden")
        self.assertEqual(workbook["合并粘贴示例"].sheet_state, "hidden")

    def test_writes_summary_values(self):
        _, output = self.run_fill(payload(rows=[row(amount="100"), row(amount="53.93", subject="交通费")]))
        cached = openpyxl.load_workbook(output, data_only=True)["报销单模板一 (3)"]
        self.assertEqual(cached["I25"].value, 153.93)
        self.assertEqual(cached["A26"].value, "应补款")
        self.assertEqual(cached["C26"].value, 153.93)
        self.assertEqual(cached["B28"].value, "办公费")
        self.assertEqual(cached["C28"].value, 100)
        self.assertEqual(cached["B29"].value, "交通费")
        self.assertEqual(cached["C29"].value, 53.93)
        self.assertEqual(cached["F28"].value, "张三")
        self.assertEqual(cached["G28"].value, 153.93)
        plain = openpyxl.load_workbook(output)["报销单模板一 (3)"]
        self.assertEqual(plain["I25"].value, 153.93)
        self.assertNotIn("SUM", str(plain["I25"].value))

    def test_rejects_invalid_rows(self):
        cases = [
            (payload(rows=[row() for _ in range(21)]), "too-many-rows"),
            (payload(rows=[row(subject="餐费")]), "invalid-subject"),
            (payload(rows=[row(tax="13")]), "unexpected-tax"),
            (payload(rows=[row(special_invoice=True)]), "missing-tax"),
            (payload(rows=[row(date="2026/13/40")]), "invalid-date"),
            (payload(rows=[row(amount="-1")]), "negative-amount"),
        ]
        for data, code in cases:
            with self.subTest(code=code), self.assertRaises(fill_form.FormError) as caught:
                self.run_fill(data)
            self.assertEqual(caught.exception.code, code)


class WorkflowTests(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, self.folder, True)
        self.root = Path(self.folder) / "reimbursements"
        reimbursement.ROOT = self.root
        reimbursement.CONFIG_PATH = Path(self.folder) / "reimbursement.json"
        reimbursement.CONFIG_PATH.write_text(json.dumps({"recognition": "cloud"}), encoding="utf-8")
        self.invoice = Path(self.folder) / "invoice.pdf"
        self.invoice.write_bytes(b"%PDF-1.4\n")
        self.fields = Path(self.folder) / "fields.json"
        self.fields.write_text(
            json.dumps(
                {
                    "invoice_number": "26442000000123456789",
                    "invoice_type": "普通发票",
                    "issue_date": "2026-12-01",
                    "item_name": "*信息技术服务*宽带充值",
                    "total_with_tax": "108.93",
                },
                ensure_ascii=False,
            ),
            encoding="utf-8",
        )

    def app_id(self) -> str:
        manifest = json.loads(next(self.root.glob("*/manifest.json")).read_text(encoding="utf-8"))
        return manifest["id"]

    def test_config_switch(self):
        self.assertEqual(reimbursement._recognition(), "cloud")
        self.assertEqual(reimbursement.main(["config", "--recognition", "local"]), 0)
        self.assertEqual(reimbursement._recognition(), "local")
        self.assertEqual(reimbursement.main(["config", "--recognition", "cloud"]), 0)
        self.assertEqual(reimbursement._recognition(), "cloud")
        self.assertEqual(reimbursement._model(), "auto")
        self.assertEqual(reimbursement.main(["config", "--model", "manual/paddleocr-vl"]), 0)
        self.assertEqual(reimbursement._model(), "manual/paddleocr-vl")
        self.assertEqual(reimbursement._recognition(), "cloud")

    def test_local_compute_and_invoice_switches(self):
        reimbursement.CONFIG_PATH.write_text(
            json.dumps({"localCompute": True, "invoiceOcr": False, "model": "auto"}),
            encoding="utf-8",
        )
        self.assertTrue(reimbursement._local_compute())
        self.assertFalse(reimbursement._invoice_ocr())
        self.assertEqual(reimbursement._recognition(), "cloud")

        reimbursement.CONFIG_PATH.write_text(
            json.dumps({"localCompute": True, "invoiceOcr": True, "model": "auto"}),
            encoding="utf-8",
        )
        self.assertTrue(reimbursement._local_compute())
        self.assertTrue(reimbursement._invoice_ocr())
        self.assertEqual(reimbursement._recognition(), "local")

        reimbursement.CONFIG_PATH.write_text(
            json.dumps({"localCompute": False, "invoiceOcr": False, "model": "auto"}),
            encoding="utf-8",
        )
        self.assertFalse(reimbursement._local_compute())
        self.assertFalse(reimbursement._invoice_ocr())
        self.assertEqual(reimbursement._recognition(), "cloud")
        self.assertEqual(reimbursement.main(["ocr", str(self.invoice)]), 2)

    def test_config_stores_department_and_category(self):
        self.assertEqual(reimbursement.main(["config", "--department", "研发部", "--category", "研发"]), 0)
        self.assertEqual(reimbursement.main(["config"]), 0)
        config = json.loads(reimbursement.CONFIG_PATH.read_text(encoding="utf-8"))
        self.assertEqual(config["department"], "研发部")
        self.assertEqual(config["category"], "研发")
        self.assertEqual(reimbursement.main(["config", "--department", ""]), 0)
        config = json.loads(reimbursement.CONFIG_PATH.read_text(encoding="utf-8"))
        self.assertIsNone(config["department"])

    def test_init_field_defaults_without_questions(self):
        # user + config beats everything
        reimbursement.main(["config", "--department", "研发部", "--category", "研发"])
        self.assertEqual(reimbursement.main(["init", "--applicant", "张三"]), 0)
        manifest = json.loads(next(self.root.glob("*/manifest.json")).read_text(encoding="utf-8"))
        self.assertEqual(manifest["form"]["department"], "研发部")
        self.assertEqual(manifest["form"]["category"], "研发")
        self.assertEqual(manifest["form"]["pending"], [])

        # second app without args inherits nothing from the first one
        self.assertEqual(reimbursement.main(["config", "--department", "", "--category", ""]), 0)
        self.assertEqual(reimbursement.main(["init", "--applicant", "张三"]), 0)
        apps = sorted(self.root.iterdir(), key=lambda p: p.stat().st_mtime, reverse=True)
        manifest = json.loads((apps[0] / "manifest.json").read_text(encoding="utf-8"))
        self.assertIsNone(manifest["form"]["department"])
        self.assertIsNone(manifest["form"]["category"])
        self.assertEqual(manifest["form"]["pending"], ["department", "category"])

        # nothing known: fields stay empty and land in pending for the final
        # batched confirmation, instead of an immediate question
        self.root = Path(self.folder) / "fresh"
        reimbursement.ROOT = self.root
        self.assertEqual(reimbursement.main(["init", "--applicant", "李四"]), 0)
        result = json.loads((self.root / "manifest.json").parent.joinpath(
            sorted(self.root.iterdir())[0] / "manifest.json").read_text(encoding="utf-8"))
        self.assertIsNone(result["form"]["department"])
        self.assertIsNone(result["form"]["category"])
        self.assertEqual(result["form"]["pending"], ["department", "category"])

    def test_update_resolves_pending_fields(self):
        self.assertEqual(reimbursement.main(["init", "--applicant", "张三"]), 0)
        app = self.app_id()
        manifest = json.loads(next(self.root.glob("*/manifest.json")).read_text(encoding="utf-8"))
        self.assertEqual(manifest["form"]["pending"], ["department", "category"])
        self.assertEqual(reimbursement.main(["update", "--app", app, "--header", "department=研发部", "--header", "category=研发"]), 0)
        manifest = json.loads(next(self.root.glob("*/manifest.json")).read_text(encoding="utf-8"))
        self.assertEqual(manifest["form"]["pending"], [])

    def test_cloud_flow_fill_and_dedup(self):
        self.assertEqual(reimbursement.main(["init", "--applicant", "张三", "--department", "软件开发部", "--category", "管理"]), 0)
        app = self.app_id()
        self.assertEqual(reimbursement.main(["add", str(self.invoice), "--app", app, "--fields-file", str(self.fields)]), 0)
        self.assertEqual(reimbursement.main(["add", str(self.invoice), "--app", app, "--fields-file", str(self.fields)]), 0)
        manifest = json.loads(next(self.root.glob("*/manifest.json")).read_text(encoding="utf-8"))
        self.assertEqual(len(manifest["materials"]), 1)
        self.assertEqual(manifest["form"]["rows"][0]["summary"], "宽带充值")
        self.assertEqual(reimbursement.main(["update", "--app", app, "--row", "1", "--field", "subject=办公费"]), 0)
        self.assertEqual(reimbursement.main(["update", "--app", app, "--header", "pages=1"]), 0)
        self.assertEqual(reimbursement.main(["fill", "--app", app]), 0)
        manifest = json.loads(next(self.root.glob("*/manifest.json")).read_text(encoding="utf-8"))
        self.assertEqual(manifest["status"], "filled")
        self.assertEqual(manifest["template"]["source"], "bundled")
        exported = self.root / manifest["id"] / manifest["exports"][0]["path"]
        self.assertTrue(exported.is_file())
        self.assertEqual(openpyxl.load_workbook(exported)["报销单模板一 (3)"]["K5"].value, "办公费")

    def test_cloud_mode_requires_fields(self):
        reimbursement.main(["init", "--applicant", "张三", "--category", "管理"])
        app = self.app_id()
        self.assertEqual(reimbursement.main(["add", str(self.invoice), "--app", app]), 2)

    def test_local_mode_requires_fields_from_ocr_text(self):
        reimbursement.CONFIG_PATH.write_text(json.dumps({"recognition": "local"}), encoding="utf-8")
        original_ocr = reimbursement._ocr_text
        self.addCleanup(setattr, reimbursement, "_ocr_text", original_ocr)
        reimbursement._ocr_text = lambda _path: "发票号码：26442000000123456789\n价税合计 ¥108.93"
        reimbursement.main(["init", "--applicant", "张三", "--category", "管理"])
        app = self.app_id()
        self.assertEqual(reimbursement.main(["add", str(self.invoice), "--app", app]), 2)
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            self.assertEqual(reimbursement.main(["ocr", str(self.invoice)]), 0)
        payload = json.loads(out.getvalue().strip())
        self.assertEqual(payload["text"], "发票号码：26442000000123456789\n价税合计 ¥108.93")
        self.assertEqual(
            reimbursement.main(["add", str(self.invoice), "--app", app, "--fields-file", str(self.fields)]),
            0,
        )
        manifest = json.loads(next(self.root.glob("*/manifest.json")).read_text(encoding="utf-8"))
        self.assertEqual(manifest["form"]["rows"][0]["amount"], "108.93")

    def test_local_mode_without_pdfdetach_falls_back_without_crashing(self):
        real_run = subprocess.run

        def missing_detach(cmd, *args, **kwargs):
            if cmd and cmd[0] == "pdfdetach":
                raise FileNotFoundError(2, "No such file or directory", "pdfdetach")
            return real_run(cmd, *args, **kwargs)

        self.assertEqual(self.invoice.suffix.lower(), ".pdf")
        with mock.patch("subprocess.run", side_effect=missing_detach):
            self.assertEqual(reimbursement._extract_embedded_fields(self.invoice), {})
            reimbursement.CONFIG_PATH.write_text(json.dumps({"recognition": "local"}), encoding="utf-8")
            reimbursement.main(["init", "--applicant", "张三", "--category", "管理"])
            app = self.app_id()
            out = io.StringIO()
            with contextlib.redirect_stdout(out):
                code = reimbursement.main(["add", str(self.invoice), "--app", app])
        payload = json.loads(out.getvalue().strip())
        self.assertEqual(code, 2, payload)
        self.assertEqual(payload["code"], "local-fields-required")

    def test_add_without_app_is_rejected(self):
        self.assertEqual(reimbursement.main(["init", "--applicant", "张三"]), 0)
        self.assertEqual(reimbursement.main(["add", str(self.invoice), "--fields-file", str(self.fields)]), 2)

    def test_fill_requires_department(self):
        self.assertEqual(reimbursement.main(["init", "--applicant", "张三"]), 0)
        app = self.app_id()
        self.assertEqual(reimbursement.main(["add", str(self.invoice), "--app", app, "--fields-file", str(self.fields)]), 0)
        self.assertEqual(
            reimbursement.main(["update", "--app", app, "--header", "category=管理", "--row", "1", "--field", "subject=办公费"]),
            0,
        )
        self.assertEqual(reimbursement.main(["fill", "--app", app]), 2)

    def test_update_requires_row_for_fields(self):
        self.assertEqual(reimbursement.main(["init", "--applicant", "张三"]), 0)
        app = self.app_id()
        self.assertEqual(reimbursement.main(["add", str(self.invoice), "--app", app, "--fields-file", str(self.fields)]), 0)
        self.assertEqual(reimbursement.main(["update", "--app", app, "--field", "subject=办公费"]), 2)

    def test_update_rejects_two_rows_in_one_command(self):
        self.assertEqual(reimbursement.main(["init", "--applicant", "张三"]), 0)
        app = self.app_id()
        self.assertEqual(reimbursement.main(["add", str(self.invoice), "--app", app, "--fields-file", str(self.fields)]), 0)
        self.assertEqual(
            reimbursement.main(
                [
                    "update",
                    "--app",
                    app,
                    "--row",
                    "1",
                    "--field",
                    "subject=办公费",
                    "--row",
                    "2",
                    "--field",
                    "subject=交通费",
                ]
            ),
            2,
        )

    def test_each_row_keeps_its_own_subject(self):
        self.assertEqual(reimbursement.main(["init", "--applicant", "张三", "--department", "研发部", "--category", "管理"]), 0)
        app = self.app_id()
        second_invoice = Path(self.folder) / "invoice2.pdf"
        second_invoice.write_bytes(b"%PDF-1.4\nsecond\n")
        second_fields = Path(self.folder) / "fields2.json"
        data = json.loads(self.fields.read_text(encoding="utf-8"))
        data["invoice_number"] = "26442000000123456780"
        second_fields.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
        self.assertEqual(reimbursement.main(["add", str(self.invoice), "--app", app, "--fields-file", str(self.fields)]), 0)
        self.assertEqual(reimbursement.main(["add", str(second_invoice), "--app", app, "--fields-file", str(second_fields)]), 0)
        self.assertEqual(reimbursement.main(["update", "--app", app, "--row", "1", "--field", "subject=差旅费"]), 0)
        self.assertEqual(reimbursement.main(["update", "--app", app, "--row", "2", "--field", "subject=固定资产"]), 0)
        self.assertEqual(reimbursement.main(["fill", "--app", app]), 0)
        manifest = json.loads(next(self.root.glob("*/manifest.json")).read_text(encoding="utf-8"))
        exported = self.root / manifest["id"] / manifest["exports"][0]["path"]
        sheet = openpyxl.load_workbook(exported)["报销单模板一 (3)"]
        self.assertEqual(sheet["K5"].value, "差旅费")
        self.assertEqual(sheet["K6"].value, "固定资产")

    def test_add_requires_item_name(self):
        self.assertEqual(reimbursement.main(["init", "--applicant", "张三"]), 0)
        app = self.app_id()
        self.assertEqual(
            reimbursement.main(
                [
                    "add",
                    str(self.invoice),
                    "--app",
                    app,
                    "--fields",
                    '{"invoice_number":"12345678","total_with_tax":"100.00","amount":"100.00"}',
                ]
            ),
            2,
        )
        manifest = json.loads(next(self.root.glob("*/manifest.json")).read_text(encoding="utf-8"))
        self.assertEqual(manifest["form"]["rows"], [])

    def test_user_uploaded_template_on_init_is_used_for_fill(self):
        template = user_template_path(self.folder)
        self.assertEqual(
            reimbursement.main([
                "init", "--applicant", "张三", "--department", "研发部", "--category", "管理",
                "--template", str(template),
            ]),
            0,
        )
        app = self.app_id()
        self.assertEqual(
            reimbursement.main(["add", str(self.invoice), "--app", app, "--fields-file", str(self.fields)]),
            0,
        )
        self.assertEqual(
            reimbursement.main(["update", "--app", app, "--row", "1", "--field", "subject=办公费"]),
            0,
        )
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            self.assertEqual(reimbursement.main(["fill", "--app", app]), 0)
        result = json.loads(out.getvalue().strip())
        self.assertEqual(result["template"], {
            "source": "user",
            "name": "用户模板.xlsx",
            "file": "template_用户模板.xlsx",
        })
        manifest = json.loads((self.root / app / "manifest.json").read_text(encoding="utf-8"))
        self.assertEqual(manifest["template"]["source"], "user")
        self.assertTrue((self.root / app / "template_用户模板.xlsx").is_file())
        exported = self.root / app / manifest["exports"][0]["path"]
        sheet = openpyxl.load_workbook(exported)["报销单模板一 (3)"]
        self.assertEqual(sheet["A2"].value, "用户上传模板")
        self.assertEqual(sheet["K5"].value, "办公费")
        self.assertEqual(sheet["C5"].value, "张三")
        self.assertEqual(sheet["M2"].value, "管理")

    def test_user_uploaded_template_can_be_passed_to_fill(self):
        template = user_template_path(self.folder)
        self.assertEqual(
            reimbursement.main(["init", "--applicant", "张三", "--department", "研发部", "--category", "管理"]),
            0,
        )
        app = self.app_id()
        self.assertEqual(
            reimbursement.main(["add", str(self.invoice), "--app", app, "--fields-file", str(self.fields)]),
            0,
        )
        self.assertEqual(
            reimbursement.main(["update", "--app", app, "--row", "1", "--field", "subject=办公费"]),
            0,
        )
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            self.assertEqual(reimbursement.main(["fill", "--app", app, "--template", str(template)]), 0)
        result = json.loads(out.getvalue().strip())
        self.assertEqual(result["template"]["source"], "user")
        manifest = json.loads((self.root / app / "manifest.json").read_text(encoding="utf-8"))
        exported = self.root / app / manifest["exports"][0]["path"]
        sheet = openpyxl.load_workbook(exported)["报销单模板一 (3)"]
        self.assertEqual(sheet["A2"].value, "用户上传模板")

    def test_status_reads_fields_from_form(self):
        self.assertEqual(reimbursement.main(["init", "--applicant", "张三", "--category", "管理"]), 0)
        app = self.app_id()
        self.assertEqual(reimbursement.main(["update", "--app", app, "--header", "department=研发部"]), 0)
        import contextlib
        import io

        buffer = io.StringIO()
        with contextlib.redirect_stdout(buffer):
            self.assertEqual(reimbursement.main(["status"]), 0)
        data = json.loads(buffer.getvalue().strip().splitlines()[-1])
        entry = data["apps"][0]
        self.assertEqual(entry["department"], "研发部")
        self.assertEqual(entry["category"], "管理")

    def test_status_lists_every_missing_field(self):
        self.assertEqual(reimbursement.main(["init", "--applicant", "张三"]), 0)
        app = self.app_id()
        self.assertEqual(reimbursement.main(["add", str(self.invoice), "--app", app, "--fields-file", str(self.fields)]), 0)
        import contextlib
        import io

        buffer = io.StringIO()
        with contextlib.redirect_stdout(buffer):
            self.assertEqual(reimbursement.main(["status"]), 0)
        data = json.loads(buffer.getvalue().strip().splitlines()[-1])
        self.assertEqual(data["apps"][0]["missing"], ["department", "category", "row-1-subject"])

    def test_discard_keeps_files_in_place_and_releases_duplicate_check(self):
        self.assertEqual(
            reimbursement.main(["init", "--applicant", "张三", "--department", "研发部", "--category", "管理"]),
            0,
        )
        first = self.app_id()
        self.assertEqual(
            reimbursement.main(["add", str(self.invoice), "--app", first, "--fields-file", str(self.fields)]),
            0,
        )
        self.assertEqual(reimbursement.main(["discard", "--app", first]), 0)
        first_dir = self.root / first
        self.assertTrue(first_dir.is_dir())
        manifest = json.loads((first_dir / "manifest.json").read_text(encoding="utf-8"))
        self.assertEqual(manifest["lifecycle"], "canceled")
        self.assertTrue((first_dir / "materials").is_dir())
        self.assertTrue(list((first_dir / "materials").iterdir()))
        self.assertEqual(
            reimbursement.main(["init", "--applicant", "李四", "--department", "研发部", "--category", "管理"]),
            0,
        )
        second = next(
            path.parent.name
            for path in self.root.glob("*/manifest.json")
            if path.parent.name != first
        )
        self.assertEqual(
            reimbursement.main(["add", str(self.invoice), "--app", second, "--fields-file", str(self.fields)]),
            0,
        )

    def test_completed_app_does_not_block_same_invoice_in_new_draft(self):
        self.assertEqual(
            reimbursement.main(["init", "--applicant", "张三", "--department", "研发部", "--category", "管理"]),
            0,
        )
        first = self.app_id()
        self.assertEqual(
            reimbursement.main(["add", str(self.invoice), "--app", first, "--fields-file", str(self.fields)]),
            0,
        )
        self.assertEqual(
            reimbursement.main(["update", "--app", first, "--row", "1", "--field", "subject=办公费"]),
            0,
        )
        self.assertEqual(reimbursement.main(["fill", "--app", first]), 0)
        first_manifest = json.loads((self.root / first / "manifest.json").read_text(encoding="utf-8"))
        self.assertEqual(first_manifest["lifecycle"], "completed")
        self.assertEqual(
            reimbursement.main(["init", "--applicant", "李四", "--department", "研发部", "--category", "管理"]),
            0,
        )
        second = next(
            path.parent.name
            for path in self.root.glob("*/manifest.json")
            if path.parent.name != first
        )
        self.assertNotEqual(first, second)
        self.assertEqual(
            reimbursement.main(["add", str(self.invoice), "--app", second, "--fields-file", str(self.fields)]),
            0,
        )

    def test_remove_row_also_removes_material_and_file(self):
        self.assertEqual(
            reimbursement.main(["init", "--applicant", "张三", "--department", "研发部", "--category", "管理"]),
            0,
        )
        app = self.app_id()
        second_invoice = Path(self.folder) / "invoice2.pdf"
        second_invoice.write_bytes(b"%PDF-1.4\nsecond\n")
        second_fields = Path(self.folder) / "fields2.json"
        data = json.loads(self.fields.read_text(encoding="utf-8"))
        data["item_name"] = "*运输服务*客运服务费"
        data["total_with_tax"] = "35.00"
        second_fields.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
        self.assertEqual(reimbursement.main(["add", str(self.invoice), "--app", app, "--fields-file", str(self.fields)]), 0)
        self.assertEqual(reimbursement.main(["add", str(second_invoice), "--app", app, "--fields-file", str(second_fields)]), 0)
        manifest = json.loads((self.root / app / "manifest.json").read_text(encoding="utf-8"))
        first_file = self.root / app / manifest["materials"][0]["file"]
        self.assertTrue(first_file.is_file())
        self.assertEqual(reimbursement.main(["update", "--app", app, "--remove-row", "1"]), 0)
        manifest = json.loads((self.root / app / "manifest.json").read_text(encoding="utf-8"))
        self.assertEqual(len(manifest["form"]["rows"]), 1)
        self.assertEqual(len(manifest["materials"]), 1)
        self.assertEqual(manifest["form"]["rows"][0]["summary"], "客运服务费")
        self.assertEqual(manifest["materials"][0]["sha256"], reimbursement._sha256(second_invoice))
        self.assertFalse(first_file.exists())
        self.assertTrue((self.root / app / manifest["materials"][0]["file"]).is_file())

    def test_replace_and_reocr_commands_update_row_and_reopen_completed(self):
        self.assertEqual(
            reimbursement.main(["init", "--applicant", "张三", "--department", "研发部", "--category", "管理"]),
            0,
        )
        app = self.app_id()
        self.assertEqual(reimbursement.main(["add", str(self.invoice), "--app", app, "--fields-file", str(self.fields)]), 0)
        self.assertEqual(reimbursement.main(["update", "--app", app, "--row", "1", "--field", "subject=办公费"]), 0)
        self.assertEqual(reimbursement.main(["fill", "--app", app]), 0)
        self.assertEqual(reimbursement.main(["reopen", "--app", app]), 0)
        manifest = json.loads((self.root / app / "manifest.json").read_text(encoding="utf-8"))
        self.assertEqual(manifest["lifecycle"], "draft")

        replacement = Path(self.folder) / "replacement.pdf"
        replacement.write_bytes(b"%PDF-1.4\nreplacement\n")
        fields = json.loads(self.fields.read_text(encoding="utf-8"))
        fields["total_with_tax"] = "120.00"
        fields["item_name"] = "*餐饮服务*餐饮费"
        fields_file = Path(self.folder) / "replacement-fields.json"
        fields_file.write_text(json.dumps(fields, ensure_ascii=False), encoding="utf-8")
        old_file = self.root / app / manifest["materials"][0]["file"]
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            self.assertEqual(
                reimbursement.main([
                    "replace", str(replacement), "--app", app, "--row", "1", "--fields-file", str(fields_file),
                ]),
                0,
            )
        manifest = json.loads((self.root / app / "manifest.json").read_text(encoding="utf-8"))
        self.assertEqual(manifest["form"]["rows"][0]["amount"], "120.00")
        self.assertEqual(manifest["form"]["rows"][0]["subject"], "")
        self.assertFalse(old_file.exists())
        self.assertTrue((self.root / app / manifest["materials"][0]["file"]).is_file())

        self.assertEqual(reimbursement.main(["update", "--app", app, "--row", "1", "--field", "subject=差旅费"]), 0)
        reocr_fields = json.loads(self.fields.read_text(encoding="utf-8"))
        reocr_fields["total_with_tax"] = "130.00"
        reocr_file = Path(self.folder) / "reocr-fields.json"
        reocr_file.write_text(json.dumps(reocr_fields, ensure_ascii=False), encoding="utf-8")
        self.assertEqual(
            reimbursement.main(["reocr", "--app", app, "--row", "1", "--fields-file", str(reocr_file)]),
            0,
        )
        manifest = json.loads((self.root / app / "manifest.json").read_text(encoding="utf-8"))
        self.assertEqual(manifest["form"]["rows"][0]["amount"], "130.00")
        self.assertEqual(manifest["form"]["rows"][0]["subject"], "差旅费")
        self.assertEqual(manifest["materials"][0]["fields"]["total_with_tax"], "130.00")


if __name__ == "__main__":
    unittest.main(verbosity=2)
