"""Sign the paired release in the isolated macOS job."""
import re
import base64
import hashlib
import json
import os
import plistlib
from pathlib import Path
import secrets
import shutil
import subprocess
import tempfile


def run(*args, **kwargs):
    result = subprocess.run(args, **kwargs)
    if result.returncode:
        raise SystemExit(f"{args[0]} failed with status {result.returncode}")
    return result


def read(*args):
    return run(*args, text=True, stdout=subprocess.PIPE).stdout.strip()



def release_inputs():
    os.umask(0o077)
    version = Path("ictrek.app/VERSION").read_text().strip()
    if os.environ["GITHUB_REPOSITORY"] != "ictrektech/v-harness":
        raise RuntimeError("Unexpected release repository")
    cert = {"identity": "Developer ID Application: Vivibit Inc. (Z8MNM7RZ3U)",
            "p12Base64": os.environ.pop("APPLE_P12_BASE64"),
            "password": os.environ.pop("APPLE_P12_PASSWORD")}
    asc = {"keyId": os.environ.pop("APPLE_KEY_ID"), "issuerId": os.environ.pop("APPLE_ISSUER_ID"),
           "privateKeyBase64": os.environ.pop("APPLE_P8_BASE64")}
    data = subprocess.check_output(
        ["/usr/bin/openssl", "pkcs12", "-clcerts", "-nokeys", "-passin", "env:P12_PASSWORD"],
        input=base64.b64decode(cert["p12Base64"], validate=True), env={"P12_PASSWORD": cert["password"]})
    leaf = subprocess.check_output(["/usr/bin/openssl", "x509", "-outform", "DER"], input=data)
    if hashlib.sha256(leaf).hexdigest() != "016da30a88c824f46e4fffa9d6e26e186a4005aa5d1f717683ae07b62d3b0932":
        raise RuntimeError("Unexpected Developer ID certificate")
    return version, {"certificates": {"developerIdApplication": cert}, "appStoreConnect": asc}

def is_macos_bundle(folder):
    """Only sign folders codesign recognizes as bundles; skill samples can share the suffix."""
    if folder.suffix not in (".app", ".framework", ".xpc", ".appex"):
        return False
    return (folder / "Contents" / "Info.plist").is_file() or (folder / "Info.plist").is_file()


def sign_bundle(app, identity, keychain):
    # Sign leaf Mach-O files before the frameworks, helpers and main bundle.
    command = ["codesign", "--force", "--timestamp", "--options", "runtime",
               "--keychain", keychain, "--sign", identity]
    entitlements = Path("apps/desktop/scripts/macos-entitlements.plist")
    magics = {bytes.fromhex(value) for value in
              ("cffaedfe", "feedfacf", "cefaedfe", "feedface", "cafebabe", "cafebabf")}
    # Staged Computer Use helpers are already Developer ID signed, notarized and stapled.
    # Re-signing them would change entitlements and break their current.json bundle digest.
    cua_bundles = [
        folder for folder in app.rglob("DSH Computer Use.app")
        if "dsh-cua-macos" in folder.parts and "native" in folder.parts and "bin" in folder.parts
    ]
    for parent, dirs, files in os.walk(app, topdown=False):
        folder = Path(parent)
        if any(folder == bundle or bundle in folder.parents for bundle in cua_bundles):
            continue
        # codesign treats the main executable as its enclosing bundle. Sign it
        # with the bundle once every nested helper has its final signature.
        principal = None
        info = folder.parent / "Info.plist"
        if folder.name == "MacOS" and info.is_file():
            with info.open("rb") as source:
                principal = plistlib.load(source).get("CFBundleExecutable")
        for filename in files:
            if filename == principal:
                continue
            item = folder / filename
            if item.is_symlink() or not item.is_file():
                continue
            with item.open("rb") as source:
                if source.read(4) not in magics:
                    continue
            if "Mach-O" in read("file", "-b", item):
                if "executable" in read("file", "-b", item):
                    run(*command, "--entitlements", entitlements, item)
                else:
                    run(*command, item)
        if folder == app or is_macos_bundle(folder):
            run(*command, "--entitlements", entitlements, folder)
    run("codesign", "--verify", "--deep", "--strict", app)


def notarize(app, prefix, credentials, keychain, key):
    identity = credentials["certificates"]["developerIdApplication"]["identity"]
    sign_bundle(app, identity, keychain)
    image = prefix.parent / (prefix.name + ".dmg")
    image_source = app.parent / "volume"
    image_source.mkdir()
    app = app.rename(image_source / app.name)
    (image_source / "Applications").symlink_to("/Applications")
    run("hdiutil", "create", "-volname", "ViviHarness", "-srcfolder", image_source,
        "-format", "UDZO", "-fs", "HFS+", image)
    run("codesign", "--timestamp", "--keychain", keychain, "--sign", identity, image)
    asc = credentials["appStoreConnect"]
    result = json.loads(read("xcrun", "notarytool", "submit", image, "--key", key,
                             "--issuer", asc["issuerId"], "--key-id", asc["keyId"],
                             "--wait", "--output-format", "json"))
    if result.get("status") != "Accepted":
        raise SystemExit(f"Apple notarization failed for {image.name}, submission {result.get('id')}")
    for artifact in (app, image):
        run("xcrun", "stapler", "staple", artifact)
        run("xcrun", "stapler", "validate", artifact)
        run("codesign", "--verify", "--strict", artifact)
    run("spctl", "--assess", "--type", "execute", app)


def sign(app, prefix, common, private):
    cert = common["certificates"]["developerIdApplication"]
    p12 = private / "identity.p12"
    p12.write_bytes(base64.b64decode(cert["p12Base64"], validate=True))
    key = private / "AuthKey.p8"
    key.write_bytes(base64.b64decode(common["appStoreConnect"]["privateKeyBase64"], validate=True))
    chain = private / "release.keychain-db"
    password = secrets.token_hex(32)
    previous = [line.strip().strip('"') for line in read("security", "list-keychains", "-d", "user").splitlines()]
    run("security", "create-keychain", "-p", password, chain)
    try:
        run("security", "list-keychains", "-d", "user", "-s", chain, *previous)
        run("security", "unlock-keychain", "-p", password, chain)
        run("security", "set-keychain-settings", "-lut", "21600", chain)
        run("security", "import", p12, "-k", chain, "-P", cert["password"],
            "-T", "/usr/bin/codesign", stdout=subprocess.DEVNULL)
        run("security", "set-key-partition-list", "-S", "apple-tool:,apple:", "-s",
            "-k", password, chain, stdout=subprocess.DEVNULL)
        identities = read("security", "find-identity", "-v", "-p", "codesigning", chain)
        matches = [line.split()[1] for line in identities.splitlines() if cert["identity"] in line]
        if len(matches) != 1:
            raise SystemExit("Expected one valid Vivibit Developer ID identity")
        cert["identity"] = matches[0]
        run("security", "unlock-keychain", "-p", password, chain)
        notarize(app, prefix, common, chain, key)
    finally:
        run("security", "delete-keychain", chain)
        run("security", "list-keychains", "-d", "user", "-s", *previous)


if __name__ == "__main__":
    version, credentials = release_inputs()
    arch = os.environ["ARCH"]
    if arch != "arm64":
        raise SystemExit("Expected an Apple silicon build")
    expected = "arm64"
    name = f"ViviHarness-{version}-mac-{arch}"
    output = Path("signed").resolve()
    output.mkdir()
    with tempfile.TemporaryDirectory() as directory:
        work = Path(directory)
        mount = work / "mount"
        app = work / "ViviHarness.app"
        run("hdiutil", "attach", "-nobrowse", "-readonly", "-mountpoint", mount,
            Path("input") / (name + "-unsigned.dmg"))
        try:
            run("ditto", mount / app.name, app)
        finally:
            run("hdiutil", "detach", mount)
        info = plistlib.loads((app / "Contents/Info.plist").read_bytes())
        normalized = re.sub(r"[.]vos[.]0+(?=\d+$)", ".vos.", version)
        if (info["CFBundleIdentifier"] != "com.ictrek.viviharness"
                or info["CFBundleShortVersionString"] not in (version, normalized)
                or info["CFBundleExecutable"] != "ViviHarness"
                or read("lipo", "-archs", app / "Contents/MacOS/ViviHarness") != expected):
            raise SystemExit("Unexpected app identity, version or architecture")
        sign(app, output / name, credentials, work)
