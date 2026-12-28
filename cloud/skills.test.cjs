"use strict";

// Exercise the real FC handler with isolated OSS and STS doubles.
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { createHash, randomBytes, scryptSync } = require("node:crypto");
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { skillsAction } = require("./skills.js");

const random = () => randomBytes(32).toString("base64url");
const authRoot = "aiassistant/auth-v2/";
const publicCategory = { id: "life", name: "生活", visibility: "public" };
const privateCategory = { id: "unity", name: "内部测试", visibility: "private" };
const item = { id: "alpha", title: "测试", summary: "摘要", category: "life", status: "maintenance",
  version: "1.0", visibility: "inherit", content: "# 正文\n" };
const seed = { categories: [publicCategory], skills: [item] };

function fixture() {
  const api = {}, db = new Map();
  class Store {
    async put(name, value, { headers }) {
      if (headers["x-oss-forbid-overwrite"] === "true" && db.has(name)) throw { status: 409 };
      db.set(name, Buffer.from(value));
    }
    async get(name) {
      if (!db.has(name)) throw { code: "NoSuchKey" };
      return { content: db.get(name) };
    }
    async list({ prefix, "max-keys": count }) {
      return { objects: [...db.keys()].filter(key => key.startsWith(prefix)).sort().slice(0, count).map(name => ({ name })) };
    }
  }
  class RPC {
    async request(_, { Policy }) {
      return { Credentials: { AccessKeyId: "mock", AccessKeySecret: "mock", SecurityToken: Policy,
        Expiration: new Date(Date.now() + 3600000).toISOString() } };
    }
  }
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "index.js"), "utf8"), {
    exports: api, __dirname, Buffer, process: { env: {} },
    require: name => ({
      "node:fs": { readFileSync: () => Buffer.alloc(32) }, "ali-oss": Store, "@alicloud/pop-core": RPC,
      "./skills.js": { skillsAction: (...args) => skillsAction(...args, seed) },
    })[name] || require(name),
  });
  async function request(action, payload = {}, status = 200) {
    const res = await api.handler(JSON.stringify({
      requestContext: { http: { method: "POST" } }, headers: { origin: "https://icey1233.github.io" },
      body: Buffer.from(JSON.stringify({ action, ...payload })).toString("base64"), isBase64Encoded: true,
    }), { accountId: "1", credentials: { securityToken: "mock" } });
    if (status) assert.equal(res.statusCode, status, action + " response");
    assert.equal(res.headers["Cache-Control"], "no-store");
    return status ? JSON.parse(res.body) : res.statusCode;
  }
  const token = random(), generation = 2;
  const key = authRoot + "sessions/" + createHash("sha256").update(token).digest("hex");
  db.set(key, Buffer.from(JSON.stringify({ until: Date.now() + 60000, generation })));
  const auth = { token, generation };
  const save = (revision, kind, item, status) => request("skills-save", { ...auth, revision, kind, item }, status);
  return { request, save, auth, db };
}

test("anonymous visibility, category inheritance, explicit overrides, retraction and Markdown preservation", async () => {
  const { request, save, auth } = fixture();
  const original = await request("skills-list", auth);
  assert.equal(original.skills[0].available, true);
  assert.ok(!JSON.stringify(original).includes("正文"));
  assert.deepEqual(await request("skills-read", { id: "alpha" }), { content: item.content });
  const hidden = await save(original.revision, "category", privateCategory);
  const saved = await save(hidden.revision, "skill", { ...item, id: "private", category: "unity",
    title: "private title", content: "# private content" });
  const updated = await save(saved.revision, "skill", { ...item, id: "open", category: "unity", visibility: "public" });
  const guest = await request("skills-list");
  assert.deepEqual(guest.categories, [publicCategory]);
  assert.equal(guest.skills.find(skill => skill.id === "open").category, "");
  assert.doesNotMatch(JSON.stringify(guest), /private title|unity|内部测试|private content/);
  await request("skills-read", { id: "private" }, 404);
  assert.deepEqual(await request("skills-read", { id: "private", ...auth }), { content: "# private content" });
  const published = await save(updated.revision, "category", { ...privateCategory, visibility: "public" });
  assert.deepEqual(await request("skills-read", { id: "private" }), { content: "# private content" });
  const revised = await save(published.revision, "skill", { ...published.skills.find(i => i.id === "private"),
    visibility: "private", status: "stopped" });
  await request("skills-read", { id: "private" }, 404);
  assert.deepEqual(await request("skills-read", { id: "private", ...auth }), { content: "# private content" });
  const paused = await save(revised.revision, "skill", { ...item, status: "stopped", id: "empty", content: undefined });
  assert.equal(paused.skills[0].available, false);
  await request("skills-read", { id: "empty", ...auth }, 404);
  const uploaded = await save(paused.revision, "skill", { ...item, id: "empty", status: "stopped" });
  assert.equal(uploaded.skills.find(i => i.id === "empty").available, true);
  assert.deepEqual(await request("skills-read", { id: "empty" }), { content: item.content });
});

test("authorization, invalid input and UTF-8 size limits", async () => {
  const { request, save, auth } = fixture();
  const { revision } = await request("skills-list", auth);
  await request("skills-save", { revision, kind: "skill", item }, 401);
  await request("skills-list", { ...auth, generation: 3 }, 401);
  await request("skills-read", { id: "alpha", token: random(), generation: 2 }, 401);
  await request("skills-read", { id: "../owner", ...auth }, 404);
  for (const patch of [{ id: "x/y" }, { category: "absent" }, { title: " " }, { visibility: "bogus" },
    { content: "\0" }, { status: "unuploaded" }, { id: "missing", content: undefined }]) {
    await save(revision, "skill", { ...item, ...patch }, 400);
  }
  await save(revision, "skill", { ...item, content: "界".repeat(349526) }, 413);
  const content = "x".repeat(1024 * 1024);
  await save(revision, "skill", { ...item, content });
  assert.equal((await request("skills-read", { id: "alpha" })).content.length, content.length);
  await request("logout", auth);
  await request("skills-list", auth, 401);
  await request("skills-save", { revision, ...auth }, 401);
});

test("only one concurrent upload becomes visible and an older editor cannot overwrite it", async () => {
  const { request, save, auth } = fixture();
  const { revision } = await request("skills-list", auth);
  const content = ["# A", "# B"];
  const statuses = await Promise.all(content.map(text => save(revision, "skill", { ...item, content: text }, null)));
  assert.deepEqual([...statuses].sort(), [200, 409]);
  await save(revision, "skill", item, 409);
  assert.deepEqual(await request("skills-read", { id: "alpha" }), { content: content[statuses.indexOf(200)] });
});

test("Skill-scoped v3 login cannot initialize tools, obtain STS or validate against mail", async () => {
  const { request, db } = fixture();
  const scope = "skills", salt = random(), proof = randomBytes(32).toString("hex"), generation = 3;
  await request("start", { scope }, 403);
  await request("login", { scope, proof, generation, salt }, 403);
  const verifier = scryptSync(proof, salt, 32, { N: 65536, r: 8, p: 2, maxmem: 96 * 1024 * 1024 });
  db.set(authRoot + "owner-v3", Buffer.from(JSON.stringify({ salt, verifier: verifier.toString("hex") })));
  const { token, scope: returnedScope } = await request("login", { scope, proof, generation, salt });
  assert.equal(returnedScope, scope);
  const auth = { token, generation };
  assert.equal((await request("verify", { ...auth, scope })).scope, scope);
  for (const action of ["verify", "storage", "stage", "activate"]) await request(action, auth, 401);
  const { revision } = await request("skills-list", auth);
  await request("skills-save", { ...auth, revision, kind: "category", item: privateCategory });
  await request("logout", auth);
  await request("verify", { ...auth, scope }, 401);
});
