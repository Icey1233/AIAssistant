#!/bin/zsh
set -eu
cd "${0:A:h}"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
url="http://127.0.0.1:48621/"
if curl --max-time 2 -fsS "$url" 2>/dev/null | grep -q '猫死机 · 首页'; then
  open "$url"
  exit
fi
if ! command -v node >/dev/null || ! node -e 'process.exit(Number(process.versions.node.split(".")[0]) < 20 ? 1 : 0)'; then
  echo "请先安装 Node.js 20 或以上版本。"
  exit 1
fi
echo "这是本机演示。关闭窗口或按 Control+C 结束服务，演示上传将被清空。"
node cloud/site-preview.cjs &
server=$!
trap 'kill "$server" 2>/dev/null || true' EXIT
trap 'exit' INT TERM HUP
for attempt in {1..50}; do
  if ! kill -0 "$server" 2>/dev/null; then exit 1; fi
  if curl --max-time 1 -fsS "$url" 2>/dev/null | grep -q '猫死机 · 首页'; then
    open "$url"
    wait "$server"
    exit
  fi
  sleep 0.15
done
echo "本机预览启动超时，请检查端口 48621 是否被占用。"
exit 1
