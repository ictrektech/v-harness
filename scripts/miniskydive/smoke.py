"""Exercise the real console without recording media or calling a model."""
import asyncio
import json
import secrets
import subprocess
import sys
from urllib.error import HTTPError
from urllib.request import Request, urlopen

import websockets


async def smoke(command):
    cfg = json.loads(subprocess.check_output([*command, "--schema"]).splitlines()[-1])
    assert cfg["agent"]["dry_run"] and not cfg["agent"]["allow_slow_bash"]
    cfg["asr"]["mode"] = "mock"
    cfg["llm"].update(base_url="http://127.0.0.1:1/v1", model="test")
    cfg.update(token="", fallback="", speech="")
    nonce = secrets.token_hex()
    with subprocess.Popen(command, stdin=subprocess.PIPE, stdout=subprocess.PIPE) as child:
        try:
            child.stdin.write(json.dumps(dict(config=cfg, nonce=nonce)).encode() + b"\n")
            child.stdin.flush()
            while line := child.stdout.readline():
                if line.startswith(b"READY "):
                    break
            assert line, "Worker exited before startup"
            host = "127.0.0.1:" + line.decode().split()[1]
            headers = {"X-Vivi-Session": nonce}
            for route, auth in [("/console", {}), ("/v1/device/screenshot.jpg", {}), ("/v1/config", headers)]:
                try:
                    urlopen(Request("http://" + host + route, headers=auth), timeout=5)
                except HTTPError as error:
                    assert error.code == 403
                else:
                    raise AssertionError(route)
            with urlopen(Request("http://" + host + "/console", headers=headers), timeout=5) as res:
                assert b'mode: "dry-run"' in res.read()
            async with websockets.connect("ws://" + host + "/v1/session", additional_headers=headers) as ws:
                await ws.send(json.dumps({"type": "session.create", "data": {"mode": "dry-run"}}))
                assert await asyncio.wait_for(ws.recv(), 10)
            child.stdin.close()
            assert child.wait(timeout=10) == 0
        finally:
            if child.poll() is None:
                child.kill()


asyncio.run(smoke(sys.argv[1:]))
