"""Private desktop entry point. No public MiniSkydive management API."""
import asyncio
import dataclasses
import json
import os
import re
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
    cfg["agent"].update(auto_capture_screen=True, allow_slow_bash=False, dry_run=False)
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
    cfg.agent.dry_run = False
    cfg.llm.api_key_value = data["token"]
    cfg.llm.fallback_api_key_value = data["fallback"]
    cfg.asr.api_key_value = data["speech"]
    return cfg


locale = "en"


def set_locale(value):
    global locale
    if isinstance(value, str) and re.fullmatch(r"[a-z]{2,3}(-[A-Za-z]{2,4})?", value):
        locale = value.split("-")[0]


class CaptureFailed(RuntimeError):
    pass


def capture_error():
    return ("无法读取当前屏幕，已停止任务。请检查屏幕录制权限和显示器连接。" if locale == "zh" else
            "Task stopped: screen capture failed. Check screen access and the connected display.")


windows_tasks = None


async def run():
    global windows_tasks
    message = json.loads(sys.stdin.buffer.readline())
    from connection import external_console
    endpoint = message["config"].get("websocket")
    config = message["config"]
    engine = config.get("engine", "miniskydive")
    if engine not in ("freefall", "miniskydive") or (endpoint and engine != "miniskydive"):
        raise ValueError("Invalid engine")
    set_locale(config.get("locale") or ("zh" if config.get("zh") else "en"))
    native = config.get("interface") == "native" and not endpoint
    if native and engine == "freefall":
        from native_service import serve_freefall
        return await serve_freefall(configure(config), message["nonce"])
    if endpoint:
        cfg = AppConfig()
        cfg.agent.dry_run = False
        service = external_console(endpoint)
    else:
        cfg = configure(message["config"])
        if native:
            pass  # Original client provides frames, audio and the input executor.
        elif engine == "freefall":
            from freefall_engine import install
            if sys.platform == "win32" and config.get("controlMode") in ("background", "guide", "dry-run"):
                from native_service import WindowsTasks, serve_freefall
                ready = asyncio.get_running_loop().create_future()
                brain = asyncio.create_task(serve_freefall(cfg, message["nonce"], ready))
                await asyncio.wait([ready, brain], return_when=asyncio.FIRST_COMPLETED)
                if brain.done():
                    await brain
                    raise RuntimeError("Brain stopped")
                windows_tasks = WindowsTasks(ready.result())
            install(cfg, lambda: locale, windows_tasks)
        else:
            from skydive_agent.agent import runtime
            from skydive_agent.api import skydive_session

            class LocalizedRuntime(runtime.SkyDiveRuntime):
                async def _run_goal(self, *args, **kwargs):
                    self.memory.system_prompt = runtime.SHARED_SYSTEM_PROMPT + (
                        f"\nUse {locale} for user-facing replies. Keep command syntax unchanged.")
                    try:
                        return await super()._run_goal(*args, **kwargs)
                    except CaptureFailed as exc:
                        self._state, self._current_goal = "idle", None
                        await self._emit("error", message=str(exc))
                        return {"status": "error", "error": str(exc)}

                async def _capture_post_action_frame(self, label, *, fresh_after):
                    # One fresh capture after each action; never return the last
                    # image if a native capture fails.
                    if self._frame_provider is not None:
                        frame = await asyncio.to_thread(self._frame_provider, self._frame_seq + 1)
                        return self._store_captured_frame(frame, label), True
                    return await super()._capture_post_action_frame(label, fresh_after=fresh_after)

            skydive_session.SkyDiveRuntime = LocalizedRuntime
        service = create_app(cfg)
    from skydive_agent.api import server
    if message["config"].get("captions", True):
        server.CONSOLE_HTML = server.CONSOLE_HTML.replace('addLog("user", d.text);', 'showCaption(d.text); addLog("user", d.text);')
    else:
        server.CONSOLE_HTML = server.CONSOLE_HTML.replace("showCaption(d.text, 7000);", "")
    server.CONSOLE_HTML = server.CONSOLE_HTML.replace("micActive = false;\n    micBtn", """micActive = false;
    if (ws?.readyState === 1) ws.send(JSON.stringify({type:"live.stop", data:{}}));
    micBtn""")
    server.CONSOLE_HTML = server.CONSOLE_HTML.replace('modes: ["drive", "dry-run"]', 'modes: ["drive"]')
    if not endpoint and not native and engine == "miniskydive":
        class DesktopSession(server.SkydiveAppSession):
            def _provide_latest_frame(self, seq):
                # The embedded console never streams native frames. Do not use
                # upstream's synthetic JPEG or retry actions against stale pixels.
                try:
                    agent = self.runtime.cfg.agent
                    return self._capture_local_target(max_edge=max(640, agent.watch_max_edge),
                                                      jpeg_quality=agent.jpeg_quality, seq=seq)
                except Exception as exc:
                    raise CaptureFailed(capture_error()) from exc

        server.SkydiveAppSession = DesktopSession
    if engine == "freefall":
        server.CONSOLE_HTML = server.CONSOLE_HTML.replace("MiniSkydive Console", "Freefall").replace(
            '<select id="targetSelect">', '<select id="targetSelect" disabled>')
    if config.get("floating"):
        # No polling or ADB scans during local control. Preview is opt-in.
        for old, new in [
            ('src="/v1/device/screenshot.jpg"', ''),
            ('function refreshScreen() {', 'function refreshScreen() { if (!document.body.classList.contains("preview")) return;'),
            ('loadDeviceInfo();\nconnectWS();', 'connectWS();'),
            ('if (e.key === "Enter") sendPrompt();', 'if (e.key === "Enter" && !e.isComposing) sendPrompt();'),
        ]:
            if old not in server.CONSOLE_HTML:
                raise RuntimeError("Console protocol changed")
            server.CONSOLE_HTML = server.CONSOLE_HTML.replace(old, new)
    routes = {"/console", "/v1/device", "/v1/device/screenshot.jpg", "/v1/session"}

    if native:
        routes = {"/v1/device", "/v1/config", "/v1/session", "/health"}
        if sys.platform == "win32":
            # The original Windows peer owns capture, audio, cursor and input.
            # Never start a second WebSocket session from the toolbar.
            routes.add("/console")
            server.CONSOLE_HTML = server.CONSOLE_HTML.split("<script>", 1)[0] + "</body></html>"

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
        if native and scope.get("path") == "/v1/config" and scope.get("method") == "POST":
            # Model endpoints and keys are bound to the consent shown by Vivi.
            body = bytearray()
            while True:
                event = await receive()
                if event["type"] == "http.disconnect":
                    return
                body.extend(event.get("body", b""))
                if not event.get("more_body"):
                    break
            data = json.loads(body)
            safe = {k: data[k] for k in ("virtual_cursor", "agent", "capture", "watch_max_edge", "jpeg_quality") if k in data}

            async def filtered():
                return {"type": "http.request", "body": json.dumps(safe).encode(), "more_body": False}

            return await service(scope, filtered, send)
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
    for line in sys.stdin.buffer:
        data = json.loads(line)
        if "id" in data and windows_tasks:
            windows_tasks.receive(data)
        else:
            set_locale(data.get("locale"))
    os._exit(0)


if __name__ == "__main__":
    if "--native-mini" in sys.argv and sys.platform == "win32":
        import miniskydive_win
        sys.argv = [sys.argv[0], "--url", os.environ["VIVI_ENDPOINT"]]
        miniskydive_win.main()
    elif "--verify-freefall" in sys.argv:
        from verify_brain import verify
        asyncio.run(verify())
    elif "--permissions" in sys.argv and sys.platform == "darwin":
        import Quartz
        from skydive_agent.actions.executor import check_macos_permissions
        permissions = check_macos_permissions()
        print(json.dumps({
            "screen": permissions["screen_recording"],
            "access": permissions["accessibility"],
            "input": bool(Quartz.CGPreflightListenEventAccess()),
        }))
    elif "--schema" in sys.argv:
        print(json.dumps(defaults()))
    else:
        # Read the launch envelope before starting the EOF watchdog.
        async def main():
            task = asyncio.create_task(run())
            await asyncio.sleep(0)
            threading.Thread(target=watch_parent, daemon=True).start()
            await task
        asyncio.run(main())
