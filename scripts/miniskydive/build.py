import json
import os
from pathlib import Path
import subprocess
import sys

root = Path(__file__).resolve().parent
source = Path(sys.argv[1]).resolve()
freefall = Path(sys.argv[2]).resolve()
tmp = Path(os.environ["RUNNER_TEMP"]) / "mini-build"
out = root / "runtime"
from native_build import build_clients
build_clients(source, freefall, out, tmp)


def call(*args):
    subprocess.run([sys.executable, *args], check=True)

call("-m", "pip", "install", "pyinstaller>=6.12,<7", "websockets>=15,<16", "mss==10.2.0", "python-socks", "msgpack", "cryptography",
     "pyobjc-framework-ScreenCaptureKit; sys_platform=='darwin'", str(source))
call("-m", "pip", "install", "--no-deps", "silero-vad==6.2.0")
from importlib.util import find_spec
vad = Path(find_spec("silero_vad").origin).parent / "data/silero_vad.onnx"
os.environ["PYTHONPATH"] = str(freefall / "src") + os.pathsep + os.environ.get("PYTHONPATH", "")
call("-m", "PyInstaller", "--add-data", str(vad) + os.pathsep + "models", "--noconfirm", "--name", "MiniSkydive",
     "--distpath", str(out), "--workpath", str(tmp), "--specpath", str(tmp),
     "--paths", str(freefall / "src"), "--paths", str(tmp),
     "--collect-all", "freefall", "--collect-all", "sounddevice",
     *(["--hidden-import", "miniskydive_win", "--hidden-import", "tkinter"] if os.name == "nt" else []),
     "--add-data", str(freefall / "LICENSE") + os.pathsep + "Freefall",
     "--collect-all", "skydive_agent", "--collect-all", "sherpa_onnx",
     "--collect-all", "onnxruntime", "--collect-all", "uvicorn",
     "--add-data", str(source / "LICENSE") + os.pathsep + ".", str(root / "worker.py"))
exe = out / "MiniSkydive" / ("MiniSkydive.exe" if os.name == "nt" else "MiniSkydive")
schema = json.loads(subprocess.check_output([exe, "--schema"]).splitlines()[-1])
(out / "defaults.json").write_text(json.dumps(schema), encoding="utf8")
subprocess.run([exe, "--verify-freefall"], check=True, timeout=60)
call(str(root / "smoke.py"), str(exe))

# Exercise native input only on disposable GitHub desktops, never on a developer machine.
if os.environ.get("GITHUB_ACTIONS") == "true" and os.environ.get("RUNNER_ENVIRONMENT") == "github-hosted":
    sys.path.insert(0, str(freefall / "src"))
    import asyncio, time
    from skydive_agent.actions.executor import make_platform_executor
    from skydive_agent.types import ActionCommand
    from freefall.act.backend import make_input_backend
    from freefall.act.events import OSEvent
    from freefall.capture.displays import cursor_position
    backend = make_input_backend(True)
    if sys.platform == "darwin":
        from freefall_engine import DesktopExecutor
        from freefall.commands import Command
        from freefall.clock import SessionClock
        executor = DesktopExecutor(backend, SessionClock(), live=True)
        result = asyncio.run(executor.execute(Command("open", {"text": "Calculator"}, 'open "Calculator"'), None))
        assert result.injected and not result.error, result.error
        for _ in range(40):
            if subprocess.run(["/usr/bin/pgrep", "-x", "Calculator"], stdout=subprocess.DEVNULL).returncode == 0:
                break
            time.sleep(.25)
        else:
            raise RuntimeError("Freefall did not launch Calculator")
        print("Freefall native Calculator launch verified", flush=True)
    origin = cursor_position()
    try:
        for name, x in (("MiniSkydive", 141), ("Freefall", 231)):
            if name == "MiniSkydive":
                cmd = ActionCommand("move", {"x": x, "y": 150}, "move")
                result = asyncio.run(make_platform_executor(dry_run=False).execute(cmd, None))
                assert result.ok and not result.simulated, result.error
            else:
                backend.post(OSEvent("mouse_move", x=x, y=150))
            time.sleep(.25)
            px, py = cursor_position()
            assert abs(px-x) <= 2 and abs(py-150) <= 2, f"{name} native pointer move failed"
            print(name, "OS cursor position verified", flush=True)
    finally:
        backend.post(OSEvent("mouse_move", x=origin[0], y=origin[1]))
