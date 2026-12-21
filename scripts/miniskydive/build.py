import json
import os
from pathlib import Path
import subprocess
import sys

root = Path(__file__).resolve().parent
source = Path(sys.argv[1]).resolve()
tmp = Path(os.environ["RUNNER_TEMP"]) / "mini-build"
out = root / "runtime"
def call(*args):
    subprocess.run([sys.executable, *args], check=True)

call("-m", "pip", "install", "pyinstaller>=6.12,<7", "websockets>=14,<16", str(source))
call("-m", "pip", "install", "--no-deps", "silero-vad==6.2.0")
from importlib.util import find_spec
vad = Path(find_spec("silero_vad").origin).parent / "data/silero_vad.onnx"
call("-m", "PyInstaller", "--add-data", str(vad) + os.pathsep + "models", "--noconfirm", "--name", "MiniSkydive",
     "--distpath", str(out), "--workpath", str(tmp), "--specpath", str(tmp),
     "--collect-all", "skydive_agent", "--collect-all", "sherpa_onnx",
     "--collect-all", "onnxruntime", "--collect-all", "uvicorn",
     "--add-data", str(source / "LICENSE") + os.pathsep + ".", str(root / "worker.py"))
exe = out / "MiniSkydive" / ("MiniSkydive.exe" if os.name == "nt" else "MiniSkydive")
schema = json.loads(subprocess.check_output([exe, "--schema"]).splitlines()[-1])
(out / "defaults.json").write_text(json.dumps(schema), encoding="utf8")
call(str(root / "smoke.py"), str(exe))
