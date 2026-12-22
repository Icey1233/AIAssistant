"""Build the FC ZIP without putting credentials or dependencies in the static site."""
import hashlib
import os
from pathlib import Path
import secrets
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory


source = Path(__file__).resolve().parent
home = Path.home() / "Library/Application Support/AIAssistant"
home.mkdir(parents=True, exist_ok=True, mode=0o700)
target = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else home / "aiassistant-sts.zip"
if target.suffix != ".zip" or source.parent in target.parents:
    sys.exit("请将 .zip 部署包保存到网站目录之外。")

key = home / "配对密钥.txt"
if not key.exists():
    fd = os.open(key, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, "w") as file:
        file.write(secrets.token_urlsafe(32) + "\n")
token = key.read_bytes().strip()
if len(token) != 43 or key.is_symlink() or key.stat().st_mode & 0o077:
    sys.exit("请检查本机配对密钥格式和访问权限。")

with TemporaryDirectory() as folder:
    stage = Path(folder)
    for name in ("index.js", "package.json", "package-lock.json", "storage-policy.json"):
        shutil.copyfile(source / name, stage / name)
    subprocess.run(["npm", "ci", "--omit=dev", "--ignore-scripts", "--no-fund", "--no-audit"], cwd=stage, check=True)
    (stage / "pairing.sha256").write_bytes(hashlib.sha256(token).digest())
    shutil.make_archive(str(target.with_suffix("")), "zip", folder)
print("已生成", target)
