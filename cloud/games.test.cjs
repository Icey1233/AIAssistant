"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const { randomBytes, createHash } = require("node:crypto");

const authRoot = "aiassistant/auth-v2/";
const size = 2 * 1024 * 1024;
const hello = Buffer.from("<!doctype html><h1>试玩</h1>");
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64");
const file = { name: "试玩.HTML", size: hello.length };
const cover = { name: "封面.png", size: png.length };
const part = (id, bytes = hello, index = 0, kind = "file") => ({ id, kind, index, data: bytes.toString("base64") });
const describe = (id, revision) => ({ id, revision, name: " 游戏一 ", description: " 第一行\n第二行 ", version: " 1.2 " });

function fixture(generation = 2) {
  const db = new Map();
  const api = {};
  class Store {
    async put(name, bytes, { headers }) {
      if (db.has(name) && headers["x-oss-forbid-overwrite"] === "true") throw { status: 409 };
      db.set(name, Buffer.from(bytes));
    }
    async get(name) {
      if (!db.has(name)) throw { code: "NoSuchKey" };
      return { content: db.get(name) };
    }
    async list({ prefix, "max-keys": count }) {
      const names = [...db.keys()].filter(key => key.startsWith(prefix)).sort();
      return { objects: names.slice(0, count).map(name => ({ name, size: db.get(name).length })), isTruncated: names.length > count };
    }
  }
  class STS {
    async request(_, { Policy }) {
      assert.ok(Policy.includes(authRoot + "*"));
      return { Credentials: { AccessKeyId: "demo", AccessKeySecret: "demo", SecurityToken: "demo",
        Expiration: new Date(Date.now() + 3600000).toISOString() } };
    }
  }
  vm.runInNewContext(fs.readFileSync(__dirname + "/index.js", "utf8"), {
    exports: api, __dirname, Buffer, process: { env: {} },
    require: name => ({
      "node:fs": { readFileSync: () => Buffer.alloc(32) }, "ali-oss": Store, "@alicloud/pop-core": STS,
    })[name] || require(name),
  });
  const session = (scope, until = Date.now() + 60000) => {
    const token = randomBytes(32).toString("base64url");
    db.set(authRoot + "sessions/" + createHash("sha256").update(token).digest("hex"),
      Buffer.from(JSON.stringify({ generation, scope, until })));
    return { token, generation };
  };
  if (generation === 3) db.set(authRoot + "owner-v3", Buffer.from("{}"));
  const owner = session();
  async function request(action, data = {}, status = 200) {
    const result = await api.handler(JSON.stringify({
      requestContext: { http: { method: "POST" } }, headers: { origin: "https://icey1233.github.io" },
      body: Buffer.from(JSON.stringify({ action, ...data })).toString("base64"), isBase64Encoded: true,
    }), { accountId: "1", credentials: { securityToken: "mock" } });
    assert.equal(result.headers["Cache-Control"], "no-store");
    if (status === null) return result.statusCode;
    assert.equal(result.statusCode, status, action);
    return JSON.parse(result.body);
  }
  const write = (action, data, status) => request(action, { ...owner, ...data }, status);
  return { db, request, owner, session, write };
}

for (const generation of [2, 3]) {
  test("only a current full account session can write, generation " + generation, async () => {
    const { owner, request, session, write } = fixture(generation);
    for (const invalid of [{}, session("skills"), session(undefined, 0), { ...owner, generation: 5 }, { token: owner.token }]) {
      for (const action of ["games-start", "games-part", "games-publish", "games-remove"]) {
        await request(action, { ...invalid, file }, 401);
      }
    }
    await write("games-start", { file });
    await write("logout");
    await write("games-start", { file }, 401);
  });
}

test("an incomplete draft is private, an explicit release is public and withdrawal blocks every part", async () => {
  const { request, write } = fixture();
  const original = await request("games-list");
  const { id, chunkSize } = await write("games-start", { file: { ...file, extra: "private" }, cover });
  assert.equal(chunkSize, size);
  const item = describe(id, original.revision);
  await write("games-part", part(id));
  await write("games-publish", item, 400);
  await write("games-part", part(id, png, 0, "cover"));
  const read = { id, kind: "file", index: 0 };
  await request("games-file", read, 404);
  await request("games-file", { ...read, kind: "cover" }, 404);
  assert.deepEqual(await request("games-list"), original);
  const next = await write("games-publish", item);
  assert.deepEqual(await request("games-list"), next);
  const game = next.games[0];
  assert.deepEqual(game.file, { ...file, type: "text/html" });
  assert.deepEqual(game.cover, { ...cover, type: "image/png" });
  assert.equal(game.name, "游戏一");
  assert.equal(game.description, "第一行\n第二行");
  assert.equal(game.version, "1.2");
  assert.ok(Number.isFinite(Date.parse(game.uploadedAt)));
  assert.equal(typeof next.revision, "string");
  assert.equal((await request("games-file", read)).data, hello.toString("base64"));
  assert.equal((await request("games-file", { ...read, kind: "cover" })).data, png.toString("base64"));
  await request("games-file", { ...read, index: 1 }, 404);
  await request("games-file", { ...read, kind: "constructor" }, 404);
  await write("games-remove", item, 409);
  const removed = await write("games-remove", { id, revision: next.revision });
  assert.deepEqual(await request("games-list"), removed);
  assert.deepEqual(removed.games, []);
  await request("games-file", read, 404);
  await request("games-file", { ...read, kind: "cover" }, 404);
});

test("strict lengths, non-overwriting idempotent retries and lossless multi-part downloads", async () => {
  const { write, request } = fixture();
  const { id } = await write("games-start", { file: { name: "pack.zip", size: size + 1 } });
  const a = randomBytes(size), b = Buffer.from([0xff]);
  const { revision } = await request("games-list");
  await write("games-part", part(id, b), 400);
  await write("games-part", part(id, b, 2), 400);
  await write("games-part", part(id, b, 1));
  await write("games-part", part(id, b, 1));
  await write("games-part", part(id, Buffer.from([0]), 1), 409);
  await write("games-publish", describe(id, revision), 400);
  await write("games-part", part(id, a));
  await write("games-publish", describe(id, revision));
  await write("games-part", part(id, Buffer.from([1]), 1), 409);
  for (const [index, expected] of [a, b].entries()) {
    const { data } = await request("games-file", { id, kind: "file", index });
    assert.deepEqual(Buffer.from(data, "base64"), expected);
  }
});

test("extensions, names, metadata, upload expiry and exact size limits", async () => {
  const { db, request, write } = fixture();
  for (const name of ["../demo.zip", "invalid.js", "file.apk\u0000", "a\\b.html", ".zip", "file.\u202Eexe"]) {
    await write("games-start", { file: { ...file, name } }, 400);
  }
  await write("games-start", { file: { ...file, size: 0 } }, 400);
  await write("games-start", { file: { ...file, size: 64 * size + 1 } }, 413);
  await write("games-start", { file: { ...file, size: 64 * size } });
  await write("games-start", { file, cover: { ...cover, name: "file.svg" } }, 400);
  await write("games-start", { file, cover: { ...cover, size: size + 1 } }, 413);
  const { id } = await write("games-start", { file, cover });
  await write("games-part", part(id, Buffer.alloc(png.length), 0, "cover"), 400);
  await write("games-part", { ...part(id), data: "!" }, 400);
  await write("games-part", { ...part(id), index: "0" }, 400);
  await write("games-part", part("../uploads"), 404);
  await write("games-part", part(id));
  await write("games-part", part(id, png, 0, "cover"));
  const item = describe(id, (await request("games-list")).revision);
  for (const bad of [{ name: "" }, { version: "\n" }, { description: "测".repeat(601) }]) {
    await write("games-publish", { ...item, ...bad }, 400);
  }
  await write("games-publish", { ...item, description: "测".repeat(600) });
  const manifest = authRoot + "games/uploads/" + id;
  db.set(manifest, Buffer.from(JSON.stringify({ file, until: 0 })));
  await write("games-part", part(id), 404);
  await write("games-publish", item, 404);
});

test("two simultaneous releases with one revision cannot overwrite each other", async () => {
  const { request, write } = fixture();
  const { revision } = await request("games-list");
  const uploads = await Promise.all([1, 2].map(() => write("games-start", { file })));
  await Promise.all(uploads.map(({ id }) => write("games-part", part(id))));
  const statuses = await Promise.all(uploads.map(({ id }) => write("games-publish", describe(id, revision), null)));
  assert.deepEqual(statuses.slice().sort(), [200, 409]);
  const current = await request("games-list");
  assert.equal(current.games.length, 1);
  const retry = uploads[statuses.indexOf(409)].id;
  const next = await write("games-publish", describe(retry, current.revision));
  assert.deepEqual(next.games.map(game => game.id), [retry, current.games[0].id]);
});
