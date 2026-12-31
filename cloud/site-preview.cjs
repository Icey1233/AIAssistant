"use strict";

// Local-only site demo. The same FC handler runs with disposable sessions and
// an in-memory object store. No cloud credentials, sync, mail or real index.
const http = require("node:http");
const fs = require("node:fs/promises");
const path = require("node:path");
const { createDemoOwner, invoke } = require("./skills-preview.cjs");
const { actions: gameActions } = require("./games.js");
const root = path.resolve(__dirname, "..");
const port = Number(process.argv[2] || 48621);
const host = "127.0.0.1:" + port;
const auth = ["start", "login", "verify", "logout"];
const routes = new Map([
  ["/api/account", auth],
  ["/api/skills", [...auth, "skills-list", "skills-save", "skills-read"]],
  ["/api/games", gameActions],
]);
const types = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".webp": "image/webp",
  ".jpg": "image/jpeg", ".mp4": "video/mp4", ".woff2": "font/woff2",
};
const pages = new Set(["/", "/games/", "/games/early-return/", "/games/ni-bie-zhe-yang/", "/projects/", "/skills/"]);
const assets = new Set([
  ...["cover","phone","room","yard","mart","closet","cast","stuff","supplies","closet-props"]
    .map(name => "/games/early-return/art/" + name + ".webp"),
  ...["room","yard","mart"].map(name => "/games/early-return/screens/" + name + ".jpg"),
  ...["cover","lift","search","neck"].map(name => "/games/ni-bie-zhe-yang/screens/" + name + ".jpg"),
  ...["/games/cover", "/skills/cover", "/projects/lake", "/projects/morning"].flatMap(name => [name + "-480.jpg", name + "-1080.jpg"]),
  "/site.js", "/site.css", "/games/upload.js", "/games/publish.css", "/projects/session.js", "/games/catalog.json", "/games/cover.jpg", "/skills/seed.json", "/skills/cover.jpg", "/projects/cover.jpg",
  "/games/demo/harbor.jpg", "/games/demo/station.jpg", "/games/demo/preview.mp4",
  "/projects/cat-folder.png", "/projects/lake.jpg", "/projects/morning.jpg",
  "/projects/ocr/local.js", "/projects/ocr/tesseract.min.js",
  "/skills/vendor/markdown-it.min.js", "/skills/vendor/zip-native.min.js",
]);
async function allowed(url) {
  if (assets.has(url) || /^\/(games|projects|skills)\/[a-z0-9_-]+\.svg$/.test(url)) return true;
  // Only serve source files referenced by each page, never arbitrary paths.
  const directory = url.slice(0, url.lastIndexOf("/") + 1);
  if (!pages.has(directory)) return false;
  const file = path.posix.basename(url);
  if (file === "index.html") return true;
  if (!/^[a-z0-9_-]+\.(js|css)$/.test(file)) return false;
  const html = await fs.readFile(path.join(root, directory, "index.html"), "utf8");
  return [...html.matchAll(/(?:src|href)=["'](?:\.\/)?([^?"']+)/g)].some(match => match[1] === file);
}

const server = http.createServer(async (req, res) => {
  const end = (status, body = "", headers = {}) => res.writeHead(status, headers).end(body);
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Security-Policy", "default-src 'self'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'; connect-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' data: blob:; worker-src 'self' blob:; frame-src 'self' blob:; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'self'");
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (req.headers.host !== host) return end(403);
  const url = req.url.split("?")[0];
  if (routes.has(url)) {
    if (req.method !== "POST") return end(405);
    if (req.headers.origin !== "http://" + host) return end(403);
    try {
      let size = 0;
      const chunks = [];
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 4.5 * 1024 * 1024) return end(413);
        chunks.push(chunk);
      }
      const body = Buffer.concat(chunks).toString("utf8");
      const action = JSON.parse(body)?.action;
      if (!routes.get(url).includes(action)) return end(400);
      const reply = await invoke(body);
      if (action === "start" && reply.statusCode === 200) {
        reply.body = JSON.stringify({ ...JSON.parse(reply.body), preview: true });
      }
      return end(reply.statusCode, reply.body, reply.headers);
    } catch (error) {
      return end(error instanceof SyntaxError ? 400 : 500);
    }
  }
  if (!["GET", "HEAD"].includes(req.method)) return end(405);
  if (url === "/favicon.ico") return end(204);
  if (pages.has(url + "/")) return end(302, "", { Location: url + "/" + req.url.slice(url.length) });
  const file = pages.has(url) ? url + "index.html" : url;
  if (file === "/games/ni-bie-zhe-yang/index.html") {
    // The offline game embeds its title font as a WOFF2 data URL.
    res.setHeader("Content-Security-Policy", res.getHeader("Content-Security-Policy") + "; font-src 'self' data:");
  }
  try {
    if (!await allowed(file)) return end(404);
    const resolved = path.join(root, file);
    if (await fs.realpath(resolved) !== resolved) return end(404);
    return end(200, await fs.readFile(resolved), { "Content-Type": types[path.extname(file)] });
  } catch {
    return end(404);
  }
});
createDemoOwner().then(() => server.listen(port, "127.0.0.1", () => console.log("本地体验 http://" + host + "/")));
