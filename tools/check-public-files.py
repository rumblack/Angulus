"""Reject tracked Apps Script backend files before building public Pages."""
from pathlib import PurePosixPath
import os
import subprocess
import sys

tracked = subprocess.check_output(["git", "ls-files", "-z"])
blocked = []
for raw_path in tracked.split(b"\0"):
    if not raw_path:
        continue
    path = os.fsdecode(raw_path)
    parts = tuple(part.casefold() for part in PurePosixPath(path).parts)
    if (
        "google-apps-script" in parts
        or parts[-1].endswith(".gs")
        or parts[-1] in {"appsscript.json", ".clasp.json", ".clasprc.json"}
    ):
        blocked.append(path)

if blocked:
    print("公開儲存庫不應含 Apps Script 後端檔案：", file=sys.stderr)
    print("\n".join(blocked), file=sys.stderr)
    sys.exit(1)
print("公開儲存庫後端檔案檢查通過")
