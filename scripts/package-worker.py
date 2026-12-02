"""Bundle the document worker and its headless Chromium for this platform."""

import os
import subprocess
import sys
from pathlib import Path

root = Path(__file__).resolve().parents[1]
local = root / ".nimi/local"
subprocess.run(
    [sys.executable, "-m", "playwright", "install", "chromium", "--only-shell"],
    env={**os.environ, "PLAYWRIGHT_BROWSERS_PATH": str(local / "resume-browser")},
    check=True,
)
subprocess.run(
    [
        sys.executable,
        "-m",
        "PyInstaller",
        "--noconfirm",
        "--name",
        "resume-worker",
        "--paths",
        str(root / "apps/backend"),
        "--workpath",
        str(local / "worker-build"),
        "--distpath",
        str(local / "worker"),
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
    check=True,
)
