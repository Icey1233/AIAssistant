"use strict";

// Run "node cloud/skills-preview.cjs" and visit http://127.0.0.1:8766/skills/.
// Disposable demo only. All records, including the demo owner, disappear on exit.
const http = require("node:http");
const vm = require("node:vm");
const fs = require("node:fs");
const path = require("node:path");
const { randomBytes, createHash, pbkdf2Sync } = require("node:crypto");

const port = Number(process.argv[2] || 8766);
const host = "127.0.0.1:" + port;
const root = path.resolve(__dirname, "../skills");
const db = new Map();
class PreviewStore {
  async put(key, bytes, { headers = {} } = {}) {
    if (headers["x-oss-forbid-overwrite"] === "true" && db.has(key)) {
      throw Object.assign(new Error("Already exists"), { status: 409, code: "FileAlreadyExists" });
    }
    db.set(key, Buffer.from(bytes));
  }
  async get(key) {
    if (!db.has(key)) throw Object.assign(new Error("Missing"), { status: 404, code: "NoSuchKey" });
    return { content: Buffer.from(db.get(key)) };
  }
  async list({ prefix, "max-keys": limit = 1000 }) {
    const keys = [...db.keys()].filter(name => name.startsWith(prefix)).sort();
    return { objects: keys.slice(0, limit).map(name => ({ name, size: db.get(name).length })), isTruncated: keys.length > limit };
  }
}
class PreviewSTS {
  async request() {
    return { Credentials: {
      AccessKeyId: "demo", AccessKeySecret: "demo", SecurityToken: "demo",
      Expiration: new Date(Date.now() + 3600000).toISOString(),
    } };
  }
}

const random = () => randomBytes(32).toString("base64url");
const sha = value => createHash("sha256").update(value).digest();
const setup = random();
const api = {};
// Keep the production handler unchanged. Neither its deployment secret nor the
// cloud SDK is loaded here. Test the same login, sessions and library actions.
vm.runInNewContext(fs.readFileSync(path.join(__dirname, "index.js"), "utf8"), {
  exports: api, __dirname, Buffer, process: { env: {} },
  require(name) {
    if (name === "node:fs") return { readFileSync: () => sha(setup) };
    if (name === "ali-oss") return PreviewStore;
    if (name === "@alicloud/pop-core") return PreviewSTS;
    if (name === "./seed.json") return require("../skills/seed.json");
    return require(name);
  },
});
function invoke(body) {
  return api.handler(JSON.stringify({
    requestContext: { http: { method: "POST", sourceIp: "127.0.0.1" } },
    headers: { origin: "https://icey1233.github.io" }, body,
  }), { accountId: "1", credentials: { securityToken: "demo" } });
}
async function createDemoOwner() {
  async function call(action, data) {
    const result = await invoke(JSON.stringify({ action, ...data }));
    if (result.statusCode !== 200) throw new Error("Demo initialization failed at " + action);
    return JSON.parse(result.body);
  }
  const device = random();
  await call("approve", { device: sha(device).toString("hex"), setup });
  const { salt, generation } = await call("start", { device });
  const proof = sha(pbkdf2Sync("demo-skills-2026", "login:" + salt, 600000, 32, "sha256")).toString("hex");
  const { token } = await call("login", { device, salt, generation, proof });
  await call("logout", { token });
}

const types = {
  ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json",
  ".md": "text/markdown", ".svg": "image/svg+xml", ".png": "image/png", ".webp": "image/webp",
  ".jpg": "image/jpeg", ".woff2": "font/woff2",
};
const allowed = new Set(["start", "login", "verify", "logout", "skills-list", "skills-save", "skills-read"]);
const server = http.createServer(async (req, res) => {
  const end = (code, body = "", headers = {}) => res.writeHead(code, headers).end(body);
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Security-Policy", "default-src 'self'; connect-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (req.headers.host !== host) return end(403);
  const url = req.url.split("?")[0];
  if (url === "/api/skills") {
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
      if (!allowed.has(JSON.parse(body)?.action)) return end(400);
      const reply = await invoke(body);
      return end(reply.statusCode, reply.body, reply.headers);
    } catch (error) {
      return end(error instanceof SyntaxError ? 400 : 500);
    }
  }
  if (!["GET", "HEAD"].includes(req.method)) return end(405);
  if (url === "/" || url === "/skills") return end(302, "", { Location: "/skills/" });
  if (!url.startsWith("/skills/")) return end(404);
  try {
    const file = await fs.promises.realpath(path.join(root, decodeURIComponent(url.slice(8)) || "index.html"));
    const type = types[path.extname(file)];
    if (!file.startsWith(root + path.sep) || !type) return end(404);
    let body = await fs.promises.readFile(file);
    // This standalone preview only serves the library, not the rest of the site.
    if (file === path.join(root, "index.html")) body = body.toString().replace('<nav class="public-links"', '<nav hidden class="public-links"');
    return end(200, body, { "Content-Type": type + "; charset=utf-8" });
  } catch {
    return end(404);
  }
});
if (require.main === module) createDemoOwner().then(() => server.listen(port, "127.0.0.1"));
module.exports = { createDemoOwner, invoke };
