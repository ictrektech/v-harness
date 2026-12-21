"""Private desktop entry point. No public MiniSkydive management API."""
import asyncio
import dataclasses
import json
import os
import socket
import sys
import threading

import uvicorn
from skydive_agent.config import AppConfig
from skydive_agent.api.server import create_app


def defaults():
    cfg = dataclasses.asdict(AppConfig())
    del cfg["server"]
    for group in cfg.values():
        for key in list(group):
            if "api_key" in key:
                del group[key]
    cfg["vad"]["backend"] = "auto"
    cfg["agent"].update(auto_capture_screen=True, allow_slow_bash=False)
    cfg["context"].update(persistent_desktop_memory=False, restore_recent_memory=False)
    cfg["llm"].update(base_url="", model="")
    return cfg


def configure(data):
    cfg = AppConfig()
    for section, fields in defaults().items():
        for name, default in fields.items():
            value = data[section][name]
            if type(value) is not type(default) and not (type(default) is float and type(value) is int):
                raise ValueError(name)
            setattr(getattr(cfg, section), name, value)
    cfg.llm.api_key_value = data["token"]
    cfg.llm.fallback_api_key_value = data["fallback"]
    cfg.asr.api_key_value = data["speech"]
    return cfg


async def run():
    message = json.loads(sys.stdin.buffer.readline())
    from connection import external_console
    endpoint = message["config"].get("websocket")
    if endpoint:
        cfg = AppConfig()
        cfg.agent.dry_run = message["config"]["agent"]["dry_run"]
        service = external_console(endpoint)
    else:
        cfg = configure(message["config"])
        service = create_app(cfg)
    from skydive_agent.api import server
    if message["config"].get("captions", True):
        server.CONSOLE_HTML = server.CONSOLE_HTML.replace('addLog("user", d.text);', 'showCaption(d.text); addLog("user", d.text);')
    else:
        server.CONSOLE_HTML = server.CONSOLE_HTML.replace("showCaption(d.text, 7000);", "")
    server.CONSOLE_HTML = server.CONSOLE_HTML.replace("micActive = false;\n    micBtn", """micActive = false;
    if (ws?.readyState === 1) ws.send(JSON.stringify({type:"live.stop", data:{}}));
    micBtn""")
    if cfg.agent.dry_run:
        server.CONSOLE_HTML = server.CONSOLE_HTML.replace('mode: "drive"', 'mode: "dry-run"')
    routes = {"/console", "/v1/device", "/v1/device/screenshot.jpg", "/v1/session"}

    async def private(scope, receive, send):
        if scope["type"] != "lifespan":
            headers = dict(scope["headers"])
            if (headers.get(b"x-vivi-session") != message["nonce"].encode()
                    or scope["path"] not in routes):
                if scope["type"] == "websocket":
                    await send({"type": "websocket.close"})
                else:
                    await send({"type": "http.response.start", "status": 403, "headers": []})
                    await send({"type": "http.response.body", "body": b""})
                return
        await service(scope, receive, send)

    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        cfg.server.port = sock.getsockname()[1]
        instance = uvicorn.Server(uvicorn.Config(private, access_log=False, log_level="error", ws="websockets"))
        task = asyncio.create_task(instance.serve(sockets=[sock]))
        while not instance.started:
            if task.done():
                return await task
            await asyncio.sleep(.05)
        print("READY", cfg.server.port, flush=True)
        await task


def watch_parent():
    sys.stdin.buffer.read()
    os._exit(0)


if __name__ == "__main__":
    if "--schema" in sys.argv:
        print(json.dumps(defaults()))
    else:
        # Read the launch envelope before starting the EOF watchdog.
        async def main():
            task = asyncio.create_task(run())
            await asyncio.sleep(0)
            threading.Thread(target=watch_parent, daemon=True).start()
            await task
        asyncio.run(main())
