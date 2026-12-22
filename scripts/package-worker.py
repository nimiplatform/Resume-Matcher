"""Bundle the document worker and its headless Chromium for this platform."""

import os
import shutil
import subprocess
import sys
from pathlib import Path

root = Path(__file__).resolve().parents[1]
local = root / ".nimi/local"
# Keep the Python runtime inside the helper executable on macOS. Electron
# signs the helper, not a partial Python.framework in its Resources tree.
mac = sys.platform == "darwin"
worker_dist = local / "worker"
if mac:
    worker_dist = worker_dist / "resume-worker"

child_env = {
    **os.environ,
    "PYTHONDONTWRITEBYTECODE": "1",
    "PYTHONUTF8": "1",
}

subprocess.run(
    [
        sys.executable,
        "-I",
        "-B",
        "-X",
        "utf8",
        "-m",
        "playwright",
        "install",
        "chromium",
        "--only-shell",
    ],
    env={**child_env, "PLAYWRIGHT_BROWSERS_PATH": str(local / "resume-browser")},
    check=True,
)
subprocess.run(
    [
        sys.executable,
        "-I",
        "-B",
        "-X",
        "utf8",
        "-m",
        "PyInstaller",
        "--noconfirm",
        "--onefile" if mac else "--onedir",
        "--name",
        "resume-worker",
        "--paths",
        str(root / "apps/backend"),
        "--workpath",
        str(local / "worker-build"),
        "--distpath",
        str(worker_dist),
        "--specpath",
        str(local),
        "--collect-all",
        "markitdown",
        "--collect-all",
        "playwright",
        "--collect-all",
        "magika",
        "--collect-all",
        "pypdfium2",
        "--collect-submodules",
        "sqlalchemy.dialects.sqlite",
        "--hidden-import",
        "aiosqlite",
        "--hidden-import",
        "psycopg",
        str(root / "apps/backend/app/nimi_worker.py"),
    ],
    env=child_env,
    check=True,
)

# Ensure zero stray bytecode files exist in packaged extraResource directories.
for target_dir in (local / "worker" / "resume-worker", local / "resume-browser"):
    if not target_dir.exists():
        continue
    for pycache_dir in list(target_dir.rglob("__pycache__")):
        if pycache_dir.is_dir():
            shutil.rmtree(pycache_dir)
    for bytecode in list(target_dir.rglob("*.pyc")) + list(target_dir.rglob("*.pyo")):
        if bytecode.is_file():
            bytecode.unlink()
    remaining = list(target_dir.rglob("*.pyc")) + list(target_dir.rglob("*.pyo"))
    if remaining:
        raise RuntimeError(f"Packaged worker directory retains bytecode files: {remaining[:5]}")
