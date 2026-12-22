#!/usr/local/bin/python3
"""Mac 本机桥接。网页只持有本次启动的连接码，模型和目标地址由本机配置决定。"""
import http.client
import json
import os
from pathlib import Path
import secrets
import ssl
import sys
import threading
import tomllib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit
import webbrowser

sys.dont_write_bytecode = True
import reminders


PORT = 43176
ORIGINS = {"null", "https://icey1233.github.io"}
MAX_BYTES = 12 * 1024 * 1024
SLOTS = threading.BoundedSemaphore(2)


class Model:
    def __init__(self):
        config = tomllib.loads((Path.home() / ".codex/config.toml").read_text())
        provider = config["model_providers"][config["model_provider"]]
        self.url = urlsplit(provider["base_url"])
        if (provider["wire_api"] != "responses" or self.url.scheme != "https"
                or not self.url.hostname or self.url.username or self.url.query or self.url.fragment):
            raise ValueError("需要使用 HTTPS 的 Codex Responses 服务。")
        key = os.environ.get(provider["env_key"])
        if not key:
            raise ValueError("当前终端缺少 Codex 的服务密钥，请在能使用 Codex 的终端中启动。")
        self.headers = {
            **provider.get("http_headers", {}),
            "Authorization": "Bearer " + key,
            "Content-Type": "application/json",
            "Accept": "text/event-stream",
        }
        self.model = config["model"]
        self.context = ssl.create_default_context(cafile="/etc/ssl/cert.pem")

    def answer(self, content):
        parts = [{"type": "input_text", "text": content["text"]}]
        if "image" in content:
            parts.append({"type": "input_image", "image_url": content["image"]})
        body = {"model": self.model, "store": False, "stream": True,
                "input": [{"role": "user", "content": parts}]}
        conn = http.client.HTTPSConnection(self.url.hostname, self.url.port,
                                           context=self.context, timeout=90)
        try:
            conn.request("POST", self.url.path.rstrip("/") + "/responses", json.dumps(body), self.headers)
            response = conn.getresponse()
            if response.status != 200:
                raise ValueError(f"模型服务返回 {response.status}，请检查本机 Codex 的连接和额度。")
            for line in response:
                if not line.startswith(b"data:") or line[5:].strip() == b"[DONE]":
                    continue
                event = json.loads(line[5:])
                if event.get("type") == "response.completed":
                    result = event["response"]
                    text = "\n".join(part["text"] for item in result["output"]
                                     if item["type"] == "message" for part in item["content"]
                                     if part["type"] == "output_text")
                    if text.strip():
                        return {"text": text, "model": result["model"]}
                    break
                if event.get("type") in ("response.failed", "response.incomplete", "error"):
                    break
            raise ValueError("模型未返回完整回答，请重试。")
        finally:
            conn.close()


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass  # 请求内容和连接信息只留在内存中

    def reply(self, status, data):
        payload = json.dumps(data).encode()
        self.send_response(status)
        origin = self.headers.get("Origin")
        if origin in ORIGINS:
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Access-Control-Allow-Methods", "POST")
            self.send_header("Access-Control-Allow-Headers", "Content-Type, Authorization")
            self.send_header("Access-Control-Allow-Private-Network", "true")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)

    def allowed(self):
        return (self.headers.get("Host") == f"127.0.0.1:{PORT}"
                and self.headers.get("Origin") in ORIGINS and self.path in ("/connect", "/ask", "/counts"))

    def do_OPTIONS(self):
        self.reply(200 if self.allowed() else 403, {})

    def do_POST(self):
        if not self.allowed() or not secrets.compare_digest(
                self.headers.get("Authorization", "").encode(), b"Bearer " + self.server.code.encode()):
            return self.reply(403, {"error": "连接码失效，请在 AI 设置中重新连接。"})
        if self.headers.get_content_type() != "application/json":
            return self.reply(415, {})
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if not 0 < size <= MAX_BYTES:
                return self.reply(413, {"error": "内容过大，请缩小图片或缩短文本。"})
            self.connection.settimeout(10)
            data = json.loads(self.rfile.read(size))
            if self.path == "/counts" and isinstance(data, dict):
                try:
                    return self.reply(200, {"enabled": reminders.save_counts(data)})
                except OSError:
                    return self.reply(500, {"error": "Mac 提醒统计未写入。"})
            if self.path == "/connect":
                return self.reply(200, {"model": self.server.model.model,
                                        "host": self.server.model.url.hostname})
            if not isinstance(data, dict) or not isinstance(data.get("text"), str):
                return self.reply(400, {})
            if "image" in data and not str(data["image"]).startswith(
                    ("data:image/png;base64,", "data:image/jpeg;base64,", "data:image/webp;base64,")):
                return self.reply(400, {"error": "请使用 PNG、JPEG 或 WebP 截图。"})
        except (ValueError, TimeoutError):
            return self.reply(400, {})
        if not SLOTS.acquire(blocking=False):
            return self.reply(429, {"error": "已有两个请求在处理，请稍后重试。"})
        try:
            answer = self.server.model.answer(data)
        except (OSError, http.client.HTTPException, json.JSONDecodeError, KeyError, TypeError):
            return self.reply(502, {"error": "模型服务连接中断或响应异常，请重试。"})
        except ValueError as error:
            return self.reply(502, {"error": str(error)})
        finally:
            SLOTS.release()
        self.reply(200, answer)


def main():
    try:
        model = Model()
    except (OSError, KeyError, tomllib.TOMLDecodeError):
        sys.exit("无法读取本机 Codex 服务配置，请检查 ~/.codex/config.toml。")
    except ValueError as error:
        sys.exit(str(error))
    try:
        server = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    except OSError:
        sys.exit("本机端口已占用。如果小助手已启动，请使用原终端中的连接码。")
    with server:
        server.model = model
        server.code = secrets.token_urlsafe(16)
        print(f"猫死机 · AI 小助手    {model.model} · {model.url.hostname}")
        print("本地页面将自动连接。其他标签页可在「AI 小助手 → 连接 Codex」中输入连接码。")
        print("本次连接码：", server.code)
        print("使用期间请保留此窗口，按 Control + C 断开。")
        page = Path(__file__).resolve().parent / "projects/index.html"
        webbrowser.open(page.as_uri() + "#codex=" + server.code)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            print("已断开。")


if __name__ == "__main__":
    main()
