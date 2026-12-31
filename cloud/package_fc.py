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
mail = "--mail" in sys.argv[1:]
if mail:
    source = source / "mail"
target = home / ("aiassistant-mail.zip" if mail else "aiassistant-sts.zip")
if len(sys.argv) > 1 and not mail:
    target = Path(sys.argv[1]).resolve()
if target.suffix != ".zip" or source.parent in target.parents:
    sys.exit("请将 .zip 部署包保存到网站目录之外。")

with TemporaryDirectory() as folder:
    stage = Path(folder)
    for name in ("index.js", "package.json", "package-lock.json"):
        shutil.copyfile(source / name, stage / name)
    subprocess.run(["npm", "ci", "--omit=dev", "--ignore-scripts", "--no-fund", "--no-audit"], cwd=stage, check=True)
    if not mail:
        # This local setup credential can only approve the first browser before registration.
        key = home / "initial-setup"
        if not key.exists():
            fd = os.open(key, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
            with os.fdopen(fd, "w") as file:
                file.write(secrets.token_urlsafe(32))
        if key.is_symlink() or key.stat().st_mode & 0o077 or key.stat().st_size != 43:
            sys.exit("请检查本机初始化文件的访问权限。")
        shutil.copyfile(source / "storage-policy.json", stage / "storage-policy.json")
        shutil.copyfile(source / "skills.js", stage / "skills.js")
        shutil.copyfile(source / "games.js", stage / "games.js")
        shutil.copyfile(source / "skill-bundle.js", stage / "skill-bundle.js")
        shutil.copyfile(source.parent / "skills" / "seed.json", stage / "seed.json")
        (stage / "setup.sha256").write_bytes(hashlib.sha256(key.read_bytes()).digest())
    shutil.make_archive(str(target.with_suffix("")), "zip", folder)
print("已生成", target)
