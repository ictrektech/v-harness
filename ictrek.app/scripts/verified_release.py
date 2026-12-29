"""Vendored from VAI apps/tools/publish/verified_release.py."""
import json
import re
import time
import urllib.error
import urllib.request

CATALOG = "https://raw.githubusercontent.com/ictrektech/vos-publisher/catalog/versions"


def verified_release(app, repository):
    if not re.fullmatch(r"com\.ictrek\.[a-z0-9.-]+", app):
        raise ValueError("Invalid dependency ID")
    # A unique query prevents a stale CDN response immediately after delivery.
    request = urllib.request.Request(f"{CATALOG}/{app}.json?at={time.time_ns()}")
    try:
        response = urllib.request.urlopen(request, timeout=12)
    except OSError as error:
        if isinstance(error, urllib.error.HTTPError) and error.code < 500:
            raise
        # Same public branch via GitHub Contents if the raw CDN is unavailable.
        request = urllib.request.Request(
            f"https://api.github.com/repos/ictrektech/vos-publisher/contents/versions/{app}.json?ref=catalog",
            headers={"Accept": "application/vnd.github.raw+json"})
        response = urllib.request.urlopen(request, timeout=30)
    with response:
        record = json.load(response)
    if (record.get("id") != app or record.get("repository") != repository
            or record.get("channel") != "stable" or not record.get("published_at")
            or record.get("draft") or record.get("prerelease")
            or record.get("tag_name") != "v" + record.get("version", "")):
        raise ValueError(f"{app}: invalid verified stable release")
    if not any(a.get("name", "").endswith("_pull.tar") and a.get("state") == "uploaded"
               and a.get("size", 0) > 0 and re.fullmatch(r"sha256:[0-9a-f]{64}", a.get("digest", ""))
               for a in record.get("assets", [])):
        raise ValueError(f"{app}: published Release has no VOS pull package")
    return record
