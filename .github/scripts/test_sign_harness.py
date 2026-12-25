"""Unit tests for sign-harness.py bundle signing selection."""

import importlib.util
import os
import plistlib
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch


MODULE_PATH = Path(__file__).with_name("sign-harness.py")
SPEC = importlib.util.spec_from_file_location("sign_harness", MODULE_PATH)
sign_harness = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(sign_harness)


class SignBundleTests(unittest.TestCase):
    def test_preserves_staged_cua_helper_and_signs_other_bundles(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / "ViviHarness.app"
            (root / "Contents/MacOS").mkdir(parents=True)
            (root / "Contents/MacOS/ViviHarness").write_bytes(bytes.fromhex("cffaedfe") + b"\0" * 8)
            (root / "Contents/Info.plist").write_bytes(plistlib.dumps({"CFBundleExecutable": "ViviHarness"}))

            helper = root / (
                "Contents/Resources/app.asar.unpacked/dsh/node_modules/@deepseek-ai/"
                "dsh-cua-macos/native/bin/darwin-arm64/" + "a" * 64 + "/DSH Computer Use.app"
            )
            helper_bin = helper / "Contents/MacOS/dsh-cua-native"
            helper_bin.parent.mkdir(parents=True)
            helper_bin.write_bytes(bytes.fromhex("cffaedfe") + b"\0" * 8)
            helper_companion = helper / "Contents/Helpers/dsh-app-cast-helper"
            helper_companion.parent.mkdir(parents=True)
            helper_companion.write_bytes(bytes.fromhex("cffaedfe") + b"\0" * 8)
            (helper / "Contents/Info.plist").write_bytes(plistlib.dumps({"CFBundleExecutable": "dsh-cua-native"}))

            other_app = root / "Contents/Resources/vos/skills/sample/Other.app"
            other_bin = other_app / "Contents/MacOS/Other"
            other_bin.parent.mkdir(parents=True)
            other_bin.write_bytes(bytes.fromhex("cffaedfe") + b"\0" * 8)
            (other_app / "Contents/Info.plist").write_bytes(plistlib.dumps({"CFBundleExecutable": "Other"}))

            signed = []

            def fake_run(*args, **kwargs):
                if args[0] == "codesign" and args[1] == "--force":
                    signed.append(Path(args[-1]))
                return None

            def fake_read(*args, **kwargs):
                if args[0] == "file":
                    return "Mach-O executable"
                return ""

            cwd = Path.cwd()
            try:
                os.chdir(Path(__file__).resolve().parents[2])
                with patch.object(sign_harness, "run", side_effect=fake_run), \
                        patch.object(sign_harness, "read", side_effect=fake_read):
                    sign_harness.sign_bundle(root, "test-identity", Path(tmp) / "test.keychain-db")
            finally:
                os.chdir(cwd)

            self.assertNotIn(helper, signed)
            self.assertNotIn(helper_bin, signed)
            self.assertNotIn(helper_companion, signed)
            self.assertNotIn(other_bin, signed, "nested principal executable must not be signed standalone")
            self.assertIn(other_app, signed)
            self.assertIn(root, signed)


if __name__ == "__main__":
    unittest.main()
