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

const file = (path, data = "") => ({ path, data: Buffer.from(data).toString("base64") });
const entry = file("SKILL.md", "# 示例\n");
const bundle = { name: "example", files: [entry, file("assets/示例.dat", [0, 255, 1]),
  { ...file("scripts/check.sh", "exit 0\n"), executable: true }, file("references/empty.txt")] };
const packaged = { ...item, id: "example", content: undefined, bundle };
const info = { name: bundle.name, count: bundle.files.length,
  size: bundle.files.reduce((sum, f) => sum + Buffer.from(f.data, "base64").length, 0) };

test("bundles follow the same ACLs, preserve binary data, and list only package metadata", async () => {
  const { request, save, auth, db } = fixture();
  const start = await request("skills-list", auth);
  assert.equal(start.bundleVersion, 1);
  await request("skills-save", { revision: start.revision, kind: "bundle", item: packaged }, 401);
  const hidden = await save(start.revision, "category", privateCategory);
  const saved = await save(hidden.revision, "bundle", { ...packaged, category: "unity", bundleInfo: { name: "fake" } });
  assert.equal(saved.bundleVersion, 1);
  assert.deepEqual(saved.skills[0].bundleInfo, info);
  assert.doesNotMatch(JSON.stringify(saved), /SKILL\.md|check\.sh|executable|示例\.dat/);
  assert.equal([...db.keys()].filter(k => k.includes("/skills/bodies/")).length, 1);
  const id = packaged.id;
  assert.doesNotMatch(JSON.stringify(await request("skills-list")), /example|unity/);
  await request("skills-read", { id }, 404);
  assert.deepEqual(await request("skills-read", { id, ...auth }), { bundle });
  const published = await save(saved.revision, "skill", { ...saved.skills[0], visibility: "public", status: "stopped" });
  const guest = await request("skills-list");
  assert.equal(guest.bundleVersion, 1);
  assert.equal(guest.skills[0].category, "");
  assert.deepEqual(guest.skills[0].bundleInfo, info);
  assert.doesNotMatch(JSON.stringify(guest), /unity|SKILL\.md|check\.sh|executable|示例\.dat/);
  assert.deepEqual(await request("skills-read", { id }), { bundle });
  const withdrawn = await save(published.revision, "bundle", { ...published.skills[0], visibility: "private" });
  await request("skills-read", { id }, 404);
  assert.deepEqual(await request("skills-read", { id, ...auth }), { bundle });
  await request("logout", auth);
  await request("skills-read", { id, ...auth }, 401);
  await save(withdrawn.revision, "bundle", packaged, 401);
});

test("replace a whole package atomically, retain metadata edits and require explicit downgrade to Markdown", async () => {
  const { request, save, auth } = fixture();
  const { revision } = await request("skills-list", auth);
  const id = item.id;
  await save(revision, "skill", { ...item, bundle }, 400);
  await save(revision, "bundle", { ...item, bundle }, 400);
  await save(revision, "skill", packaged, 400);
  const first = await save(revision, "bundle", { ...packaged, id });
  const candidates = ["old", "new"].map(name => ({ name, files: [entry, file("assets/" + name, name)] }));
  const statuses = await Promise.all(candidates.map(update =>
    save(first.revision, "bundle", { ...packaged, id, bundle: update }, null)));
  assert.deepEqual([...statuses].sort(), [200, 409]);
  const winner = candidates[statuses.indexOf(200)];
  assert.deepEqual(await request("skills-read", { id }), { bundle: winner });
  const latest = await request("skills-list", auth);
  const legacy = { ...item, replaceBundle: "true" };
  await save(latest.revision, "skill", legacy, 400);
  await save(latest.revision, "skill", item, 400);
  await save(latest.revision, "skill", { ...item, content: undefined, status: "unuploaded" }, 400);
  assert.deepEqual(await request("skills-read", { id }), { bundle: winner });
  const plain = await save(latest.revision, "skill", { ...item, replaceBundle: true });
  assert.ok(!plain.skills[0].bundleInfo);
  assert.deepEqual(await request("skills-read", { id }), { content: item.content });
});

test("malformed packages never write a body or change the catalog", async () => {
  const { request, save, auth, db } = fixture();
  const { revision } = await request("skills-list", auth);
  const invalid = [
    null, {}, { ...bundle, extra: "unexpected" },
    ...["", "..", "a/b", "x".repeat(101), "nul.txt", "é".normalize("NFD")].map(name => ({ ...bundle, name })),
    ...[[], [file("skill.md", "x")], [file("SKILL.md", "\n")], [file("SKILL.md", "x\0")],
      [file("SKILL.md", [255])], [entry, entry], [entry, file("skill.md")], [entry, null],
      [entry, { ...file("f"), executable: 1 }], [entry, { ...file("f"), symlink: "out" }],
      [entry, file("scripts"), file("scripts/a")], [entry, file("scripts/a"), file("Scripts")],
      [entry, file("Scripts/a"), file("scripts/b")],
      ...["../x", "x/..", "./x", "/x", "scripts//x", "C:/x", "a\\b", "\0", "a./b", "b ", "aux",
        "__MACOSX/a", ".DS_Store", "a/".repeat(16) + "x", "x".repeat(241), "界".repeat(86), "\ud800"]
        .map(name => [entry, file(name)]),
      ...["YQ", "YQ==\n", "YQ===", "YR==", "____", 42].map(data => [entry, { path: "x", data }]),
    ].map(files => ({ name: "a", files })),
  ];
  const before = [...db.keys()];
  for (const value of invalid) await save(revision, "bundle", { ...packaged, bundle: value }, 400);
  assert.deepEqual([...db.keys()], before);
});

test("bundle byte, entry, file-count and request limits include the exact supported boundaries", async () => {
  const { request, save, auth } = fixture();
  const { revision } = await request("skills-list", auth);
  const MiB = 1024 * 1024;
  const send = (files, status) => save(revision, "bundle", { ...packaged, bundle: { name: "a", files } }, status);
  const extras = Array.from({ length: 254 }, (_, i) => file("empty/" + i));
  await request("skills-list", { ...auth, padding: "a".repeat(2049) }, 400);
  await send([entry, file("a"), file("b"), ...extras], 413);
  await send([file("SKILL.md", "x".repeat(MiB + 1))], 413);
  const parts = [file("SKILL.md", "x".repeat(MiB)), file("data.bin", Buffer.alloc(2 * MiB, 0xff))];
  await send([...parts, file("overflow", "x")], 413);
  const saved = await send([...parts, ...extras], 200);
  assert.deepEqual(saved.skills[0].bundleInfo, { name: "a", size: 3 * MiB, count: 256 });
  const readBack = await request("skills-read", { id: packaged.id });
  assert.equal(readBack.bundle.files[1].data, parts[1].data);
});
