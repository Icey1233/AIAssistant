"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { webcrypto: crypto, createHash, pbkdf2Sync } = require("node:crypto");
const source = fs.readFileSync(path.join(__dirname, "../skills/skills-auth.js"), "utf8");
const revision = "AIAssistant.projects.v1.loginRevision";
const future = () => Date.now() + 60000;
const fire = (target, type, props = {}) => target.dispatchEvent(Object.assign(new Event(type), props));
const once = (target, type) => new Promise(resolve => target.addEventListener(type, resolve, { once: true }));

function setup(hostname = "icey1233.github.io") {
  const calls = [], tab = new Map(), changes = [];
  const window = new EventTarget(), document = new EventTarget();
  const env = { calls, tab, changes, window, dbReads: 0 };
  const indexedDB = { open(name) {
    assert.equal(name, "AIAssistant.directory");
    env.dbReads++;
    const open = { result: {
      close() {},
      transaction(table, mode) {
        assert.equal(table, "settings");
        assert.equal(mode, "readonly");
        return { objectStore: () => ({ get(key) {
          assert.equal(key, "cloud-login-v2");
          const read = { result: env.tool };
          queueMicrotask(() => read.onsuccess());
          return read;
        } }) };
      },
    } };
    queueMicrotask(() => open.onsuccess());
    return open;
  } };
  async function fetch(url, options) {
    const fields = JSON.parse(options.body);
    calls.push({ url, ...fields });
    const [status, data] = await env.respond(fields);
    return { status, ok: status === 200, json: async () => data };
  }
  vm.runInNewContext(source, {
    crypto, location: { hostname }, window, document, fetch, Event, AbortSignal, Blob, TextEncoder, TextDecoder,
    indexedDB, localStorage: { setItem: key => changes.push(key) },
    sessionStorage: {
      getItem: key => tab.get(key) ?? null, setItem: (key, value) => tab.set(key, value), removeItem: key => tab.delete(key),
    },
    setTimeout(fn, delay) { env.expire = fn; env.delay = delay; },
    clearTimeout() { env.expire = null; },
  });
  return Object.assign(env, { auth: window.SkillAuth });
}

async function toolSession(generation) {
  const key = await crypto.subtle.generateKey({name: "AES-GCM", length: 256}, false, ["encrypt", "decrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = await crypto.subtle.encrypt({
    name: "AES-GCM", iv, additionalData: Buffer.from("cloud-login-v2"),
  }, key, Buffer.from("test-tool-token"));
  return { key, generation, sealed: new Blob([iv, cipher]), until: future() };
}

for (const generation of [2, 3]) {
  test("restores verified shared token, generation " + generation + ", logout notifies tools", async () => {
    const env = setup();
    env.tool = await toolSession(generation === 2 ? undefined : generation);
    env.respond = () => [200, { until: future(), generation }];
    const { auth, calls } = env;
    assert.deepEqual(await Promise.all([auth.restore(), auth.restore()]), [true, true]);
    assert.ok(auth.shared);
    await auth.request("skills-list");
    await auth.logout();
    assert.deepEqual(calls.map(c => c.action), ["verify", "skills-list", "logout"]);
    assert.ok(calls.every(c => c.token === "test-tool-token" && c.generation === generation));
    assert.deepEqual(env.changes, [revision]);
    assert.equal(env.tab.size, 0);
    assert.equal(auth.active, false);
  });
}

test("uses the shared login proof, limits the token to Skill and persists only in this tab", async () => {
  const env = setup();
  const { auth, calls, window } = env;
  env.respond = ({ action }) => action === "start" ? [200, { generation: 3, salt: "test" }] :
    [200, { generation: 3, scope: "skills", token: "local-skill", until: future() }];
  await auth.login("example-password");
  const proof = createHash("sha256").update(pbkdf2Sync("example-password", "login:test", 600000, 32, "sha256")).digest("hex");
  assert.equal(calls[1].proof, proof);
  assert.equal(calls[1].scope, "skills");
  assert.equal(calls[1].generation, 3);
  assert.equal(JSON.stringify(calls).includes("example-password"), false);
  assert.equal(env.tab.size, 1);
  assert.equal(env.dbReads, 0);
  assert.equal(auth.shared, false);
  const refreshed = once(window, "skill-refresh");
  fire(window, "pagehide", { persisted: true });
  assert.equal(auth.active, false);
  fire(window, "pageshow", { persisted: true });
  await refreshed;
  assert.equal(calls.at(-1).action, "verify");
  assert.equal(calls.at(-1).scope, "skills");
  assert.ok(auth.active);
  await auth.logout();
  assert.equal(env.tab.size, 0);
  assert.deepEqual(env.changes, []);
});

test("localhost never reads a tool login or forwards a personal password", async () => {
  const env = setup("127.0.0.1");
  env.tool = await toolSession(3);
  env.respond = () => [200, { salt: "test", generation: 2, scope: "skills", token: "demo", until: future() }];
  assert.equal(await env.auth.restore(), false);
  await assert.rejects(env.auth.login("personal-password"), { status: 401 });
  assert.equal(env.calls.length, 0);
  await env.auth.request("skills-list", { token: "ignored" });
  assert.equal("token" in env.calls[0], false);
  await env.auth.login("demo-skills-2026");
  assert.equal(env.dbReads, 0);
  assert.ok(env.calls.every(call => call.url === "/api/skills"));
  assert.ok(env.auth.active);
});

test("blocks initial setup, rejects unscoped login and version mismatch", async () => {
  const env = setup();
  env.respond = () => [200, { initial: true, salt: "test" }];
  await assert.rejects(env.auth.login("example-password"), { status: 403 });
  assert.equal(env.calls.length, 1);
  env.respond = () => [200, { salt: "test", generation: 2, token: "unscoped", until: future() }];
  await assert.rejects(env.auth.login("example-password"), { status: 401 });
  assert.equal(env.calls.at(-1).action, "logout");
  assert.equal(env.tab.size, 0);
  env.tool = await toolSession(3);
  assert.equal(await env.auth.restore(), false);
});

test("tool logout rejects stale content, login restores, expiry clears the view", async () => {
  const env = setup();
  const { window, auth } = env;
  env.tool = await toolSession(3);
  let release, locks = 0;
  env.respond = ({ action }) => action === "skills-read" ? new Promise(resolve => { release = resolve; }) :
    [200, { generation: 3, until: future() }];
  window.addEventListener("skill-lock", () => locks++);
  assert.equal(await auth.restore(), true);
  const late = auth.request("skills-read", { id: "example" });
  env.tool = null;
  fire(window, "storage", { key: revision });
  assert.equal(auth.active, false);
  release([200, { content: "hidden" }]);
  await assert.rejects(late, { status: 401 });
  env.tool = await toolSession(3);
  const refreshed = once(window, "skill-refresh");
  fire(window, "storage", { key: revision });
  await refreshed;
  assert.ok(auth.shared);
  assert.ok(env.delay > 0 && env.delay <= 60000);
  env.expire();
  assert.equal(auth.active, false);
  assert.ok(locks >= 2);
  await auth.restore();
  env.respond = () => [401];
  await assert.rejects(auth.request("skills-list"), { status: 401 });
  assert.equal(auth.active, false);
});
