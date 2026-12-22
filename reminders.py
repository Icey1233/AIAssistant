"""Local-only daily reminders. launchd runs the installed copy without the model service."""
from datetime import date, datetime
import json
import os
from pathlib import Path
import plistlib
import shutil
import subprocess
import sys
import tempfile


LABEL = "com.icey1233.aiassistant.reminders"
FOLDER = Path.home() / "Library/Application Support/AIAssistant"
AGENT = Path.home() / "Library/LaunchAgents" / (LABEL + ".plist")
SUMMARY = FOLDER / "counts.json"
BREAK = "喝水，起来走走"
TIMES = [(9, 30, "早计划"), (10, 30, BREAK), (15, 30, BREAK),
         (18, 30, "工作收尾"), (22, 30, "生活复盘")]


def save_counts(data):
    if not AGENT.exists():
        return False
    counts = {"date": datetime.now().date().isoformat()}
    for key in ("company", "personal", "feedback", "finished", "personalFinished"):
        value = data.get(key)
        if type(value) is not int or not 0 <= value < 10000000:
            raise ValueError("待办统计格式错误")
        counts[key] = value
    overrides = data.get("workdayOverrides", {})
    if not isinstance(overrides, dict) or any(
        date.fromisoformat(day).isoformat() != day or type(working) is not bool
        for day, working in overrides.items()
    ):
        raise ValueError("上班日期格式错误")
    counts["workdayOverrides"] = overrides
    with tempfile.NamedTemporaryFile(dir=FOLDER, mode="w", delete=False) as file:
        json.dump(counts, file)
    os.replace(file.name, SUMMARY)
    return True


def reminder(now, counts):
    due = [slot for slot in TIMES if slot[:2] <= (now.hour, now.minute)]
    if not due:
        return None
    hour, minute, title = due[-1]
    # launchd can coalesce missed notifications when the Mac wakes.
    if (now.hour - hour) * 60 + now.minute - minute >= 30:
        return None
    if title == BREAK:
        exceptions = (counts or {}).get("workdayOverrides", {})
        if not exceptions.get(now.date().isoformat(), now.weekday() < 5):
            return None
        return title, "活动 5 分钟"
    if not counts:
        return title, "打开小助手查看详情"
    current = counts["date"] == now.date().isoformat()
    if title == "早计划":
        line = f"工作待办 {counts['company']} · 生活待办 {counts['personal']}"
    elif title == "工作收尾":
        line = f"待办 {counts['company']} · 待跟进 {counts['feedback']}"
        if current:
            line += f" · 今日完成 {counts['finished']}"
    else:
        line = f"待办 {counts['personal']}"
        if current:
            line += f" · 今日完成 {counts['personalFinished']}"
    return title, line if current else "上次同步 · " + line


def notify():
    try:
        counts = json.loads(SUMMARY.read_text())
    except (OSError, ValueError):
        counts = None
    result = reminder(datetime.now(), counts)
    if result:
        title, line = result
        script = ('on run argv\n display notification (item 2 of argv) '
                  'with title (item 1 of argv) sound name "Glass"\nend run')
        subprocess.run(["/usr/bin/osascript", "-e", script, "猫死机 · " + title, line], check=True)


def configure(enable):
    domain = f"gui/{os.getuid()}"
    service = domain + "/" + LABEL
    if subprocess.run(["launchctl", "print", service], stdout=subprocess.DEVNULL,
                      stderr=subprocess.DEVNULL).returncode == 0:
        subprocess.run(["launchctl", "bootout", service], check=True)
    target = FOLDER / "reminders.py"
    if not enable:
        for file in (AGENT, target, SUMMARY):
            file.unlink(missing_ok=True)
        return
    FOLDER.mkdir(parents=True, exist_ok=True, mode=0o700)
    AGENT.parent.mkdir(parents=True, exist_ok=True)
    if Path(__file__).resolve() != target:
        shutil.copyfile(__file__, target)
    AGENT.write_bytes(plistlib.dumps({
        "Label": LABEL, "ProgramArguments": [sys.executable, str(target)],
        "StartCalendarInterval": [{"Hour": h, "Minute": m} for h, m, _ in TIMES],
    }))
    subprocess.run(["launchctl", "bootstrap", domain, str(AGENT)], check=True)


if __name__ == "__main__":
    if len(sys.argv) == 1:
        notify()
    elif sys.argv[1] in ("--install", "--remove"):
        configure(sys.argv[1] == "--install")
    else:
        sys.exit("使用 --install 开启提醒，--remove 关闭提醒。")
