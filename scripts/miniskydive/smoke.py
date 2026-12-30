"""Exercise the real console without recording media or calling a model."""
import asyncio
import json
import secrets
import os
import subprocess
import sys
import io
from PIL import Image
from urllib.error import HTTPError
from urllib.request import Request, urlopen

import websockets


async def smoke(command, engine):
    cfg = json.loads(subprocess.check_output([*command, "--schema"]).splitlines()[-1])
    assert not cfg["agent"]["dry_run"] and not cfg["agent"]["allow_slow_bash"]
    cfg["agent"]["dry_run"] = True  # old saved configuration must not override drive
    cfg["asr"]["mode"] = "mock"
    cfg["llm"].update(base_url="http://127.0.0.1:1/v1", model="test")
    cfg.update(engine=engine, token="", fallback="", speech="")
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
                console = res.read()
                assert b'mode: "drive"' in console
                assert (b"Freefall" in console) == (engine == "freefall")
                assert b'simulated: true' not in console
            async with websockets.connect("ws://" + host + "/v1/session", additional_headers=headers) as ws:
                await ws.send(json.dumps({"type": "session.create", "data": {"mode": "drive"}}))
                async with asyncio.timeout(15):
                    while True:
                        event = json.loads(await ws.recv())
                        if event["type"] == "session.created":
                            assert event["data"]["provider"].endswith(":test")
                            assert event["session"]
                            break
                child.stdin.write(b'{"locale":"zh-CN"}\n{"locale":"en"}\n')
                child.stdin.flush()
                print(engine, "session created:", sys.platform, flush=True)
                if os.environ.get("GITHUB_ACTIONS") == "true" and os.environ.get("RUNNER_ENVIRONMENT") == "github-hosted":
                    # Only capture an ephemeral hosted runner. Never persist or upload frames.
                    req = Request("http://" + host + "/v1/device/screenshot.jpg", headers=headers)
                    with urlopen(req, timeout=20) as res:
                        assert res.headers.get_content_type() == "image/jpeg"
                        frame = res.read()
                        assert frame.startswith(b"\xff\xd8") and frame.endswith(b"\xff\xd9")
                        for size, color in [((640,400),(18,24,38)), ((896,560),(24,28,36))]:
                            buf = io.BytesIO()
                            Image.new("RGB", size, color).save(buf, format="JPEG", quality=60)
                            assert frame != buf.getvalue(), "synthetic fallback screen"
                        print("Native capture verified:", sys.platform, len(frame), "bytes", flush=True)
            child.stdin.close()
            assert child.wait(timeout=10) == 0
        finally:
            if child.poll() is None:
                child.kill()


for engine in ("miniskydive", "freefall"):
    asyncio.run(smoke(sys.argv[1:], engine))


async def native(command, engine):
    from freefall.server import owner_proof, OWNER_APP_ROLE, OWNER_BRAIN_ROLE
    cfg = json.loads(subprocess.check_output([*command, "--schema"]).splitlines()[-1])
    cfg["asr"]["mode"] = "mock"
    cfg["llm"].update(base_url="http://127.0.0.1:1/v1", model="test")
    cfg.update(engine=engine, interface="native", token="", fallback="", speech="")
    nonce = secrets.token_hex()
    with subprocess.Popen(command, stdin=subprocess.PIPE, stdout=subprocess.PIPE) as child:
        try:
            child.stdin.write(json.dumps(dict(config=cfg, nonce=nonce)).encode() + b"\n")
            child.stdin.flush()
            while line := child.stdout.readline():
                if line.startswith(b"READY "):
                    break
            assert line, "No native worker"
            host = "127.0.0.1:" + line.decode().split()[1]
            if engine == "miniskydive":
                for key in ("bad", nonce):
                    req = Request("http://" + host + "/v1/config", headers={"X-Vivi-Session": key})
                    try:
                        with urlopen(req, timeout=4) as res:
                            assert key == nonce and res.status == 200
                    except HTTPError as error:
                        assert key != nonce and error.code == 403
            else:
                for key in ("bad", nonce):
                    salt = secrets.token_hex()
                    data = dict(mode="dry-run", modes=["dry-run"], owner_nonce=salt,
                                owner_proof=owner_proof(key, OWNER_APP_ROLE, salt))
                    async with websockets.connect("ws://" + host + "/v1/session", proxy=None) as ws:
                        await ws.send(json.dumps({"type": "session.create", "data": data}))
                        try:
                            response = json.loads(await asyncio.wait_for(ws.recv(), 8))
                            assert key == nonce and response["type"] == "session.created", response["type"]
                            assert response["data"]["owner_proof"] == owner_proof(key, OWNER_BRAIN_ROLE, salt)
                        except websockets.ConnectionClosedError as error:
                            assert key != nonce and error.rcvd.code == 1008
            print(engine, "native session authentication verified")
        finally:
            child.kill()


for engine in ("miniskydive", "freefall"):
    asyncio.run(native(sys.argv[1:], engine))
