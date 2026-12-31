"use strict";

const { createHash, randomBytes, timingSafeEqual, scrypt } = require("node:crypto");
const { promisify } = require("node:util");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const OSS = require("ali-oss");
const RPCClient = require("@alicloud/pop-core");
const policy = require("./storage-policy.json");
const { skillsAction } = require("./skills.js");
const { gamesAction, actions: gameActions } = require("./games.js");
const skillActions = ["skills-list", "skills-read", "skills-save"];
const sessionActions = ["storage", ...skillActions, ...gameActions, "verify", "logout", "stage", "activate"];

async function gameReply(client, input, authorized) {
  const { statusCode, data } = await gamesAction(client, input, authorized);
  return reply(statusCode, data);
}

async function skillReply(client, input, authorized) {
  const { statusCode, data } = await skillsAction(client, input, authorized);
  return reply(statusCode, data);
}

const origin = "https://icey1233.github.io";
const setupHash = readFileSync(join(__dirname, "setup.sha256"));
const privateRoot = "aiassistant/auth-v2/";
const dataRoot = "aiassistant/v2/";
const migratedRoot = salt => "aiassistant/v3/" + salt + "/";
const week = 7 * 24 * 60 * 60 * 1000;
const digest = (input) => createHash("sha256").update(input).digest("hex");
const random = () => randomBytes(32).toString("base64url");
const tokenPattern = /^[a-zA-Z0-9_-]{43}$/;
const hashPattern = /^[a-f0-9]{64}$/;
const derive = promisify(scrypt);

function reply(statusCode, data = {}) {
  return {
    statusCode, isBase64Encoded: false, body: JSON.stringify(data),
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", Vary: "Origin" },
  };
}

async function assume(context, prefix, seconds) {
  const { accountId, credentials } = context;
  if (!/^\d+$/.test(accountId) || !credentials?.securityToken) throw new Error("issuer_role_missing");
  const sts = new RPCClient({
    accessKeyId: credentials.accessKeyId, accessKeySecret: credentials.accessKeySecret,
    securityToken: credentials.securityToken, apiVersion: "2015-04-01",
    endpoint: "https://sts.cn-beijing.aliyuncs.com",
  });
  const result = await sts.request("AssumeRole", {
    RoleArn: "acs:ram::" + accountId + ":role/aiassistantstorage",
    RoleSessionName: prefix === privateRoot ? "AiAssistantLogin" : "AiAssistantWeb",
    DurationSeconds: seconds,
    Policy: JSON.stringify(policy).replaceAll("aiassistant/*", prefix + "*"),
  }, { method: "POST", timeout: 8000 });
  const { AccessKeyId, AccessKeySecret, SecurityToken, Expiration } = result.Credentials;
  if (!AccessKeyId || !AccessKeySecret || !SecurityToken || !Expiration) throw new Error("incomplete_credentials");
  return { AccessKeyId, AccessKeySecret, SecurityToken, Expiration };
}

let storage;
async function authStorage(context) {
  if (storage?.expires > Date.now() + 60000) return storage.client;
  const auth = await assume(context, privateRoot, 3600);
  const client = new OSS({
    region: "oss-cn-beijing", bucket: "super-auto", secure: true, authorizationV4: true,
    accessKeyId: auth.AccessKeyId, accessKeySecret: auth.AccessKeySecret, stsToken: auth.SecurityToken,
    timeout: 6000,
  });
  storage = { client, expires: Date.parse(auth.Expiration) };
  return client;
}

async function read(client, name) {
  try {
    const result = await client.get(privateRoot + name);
    return JSON.parse(result.content.toString());
  } catch (error) {
    if (error.code === "NoSuchKey") return null;
    throw error;
  }
}

async function store(client, name, value, create = false) {
  const headers = create ? { "x-oss-forbid-overwrite": "true" } : {};
  await client.put(privateRoot + name, Buffer.from(JSON.stringify(value)), { headers });
}

async function issue(client, generation, scope) {
  const token = random();
  const until = Date.now() + week;
  await store(client, "sessions/" + digest(token), { until, generation, scope }, true);
  return reply(200, { token, until, generation, scope });
}

// One migration from the original account. The original owner and data
// remain intact. The administrator approves one live session in FC.
async function migrate(client, context, input, session) {
  const id = digest("approve-v3:" + input.token).slice(0, 24);
  if (process.env.AIASSISTANT_RESET_ID !== id) return reply(403);
  if (input.action === "stage") {
    const salt = random();
    const until = Math.min(session.until, Date.now() + 45 * 60000);
    if (until < Date.now() + 60000) return reply(401);
    const auth = await assume(context, migratedRoot(salt), 3600);
    await store(client, "migration/" + salt, { id, until }, true);
    return reply(200, { salt, auth });
  }
  if (typeof input.salt !== "string" || !tokenPattern.test(input.salt) ||
      typeof input.proof !== "string" || !hashPattern.test(input.proof)) return reply(400);
  const ticket = await read(client, "migration/" + input.salt);
  if (ticket?.id !== id || !(ticket.until > Date.now())) return reply(403);
  const verifier = await passwordVerifier(input.proof, input.salt);
  const current = await read(client, "sessions/" + digest(input.token));
  if (!(current?.until > Date.now()) || !(ticket.until > Date.now())) return reply(401);
  if (await read(client, "owner-v3")) return reply(409);
  await store(client, "owner-v3", { salt: input.salt, verifier: verifier.toString("hex") }, true);
  return reply(200, { migrated: true });
}

async function sessionAction(client, context, input, migrated) {
  if (typeof input.token !== "string" || !tokenPattern.test(input.token)) return reply(401);
  const name = "sessions/" + digest(input.token);
  const session = await read(client, name);
  const remaining = session?.until - Date.now();
  const generation = migrated ? 3 : 2;
  if (!(remaining > 0) || (session.generation ?? 2) !== generation) return reply(401);
  if (skillActions.includes(input.action)) {
    if (input.generation !== generation) return reply(401);
    return skillReply(client, input, true);
  }
  // The mail function and tool login verify unscoped tokens. A Skill-only
  // session must never grant access to those services, migration or STS.
  if (session.scope === "skills" && input.action !== "logout" &&
      !(input.action === "verify" && input.scope === "skills")) return reply(401);
  if (gameActions.includes(input.action)) {
    if (session.scope !== undefined || input.generation !== generation) return reply(401);
    return gameReply(client, input, true);
  }
  if (input.action === "stage" || input.action === "activate") {
    if (migrated) return reply(409);
    return migrate(client, context, input, session);
  }
  if (input.action === "logout") {
    await store(client, name, { until: 0 });
    return reply(200);
  }
  if (input.action === "storage") {
    // STS enforces a 15-minute minimum. The UI and the mail API enforce the exact deadline.
    const seconds = Math.min(3600, Math.max(900, Math.floor(remaining / 1000)));
    if (migrated && input.generation !== generation) return reply(409);
    return reply(200, await assume(context, migrated ? migratedRoot(migrated.salt) : dataRoot, seconds));
  }
  return reply(200, { until: session.until, generation, scope: session.scope });
}

function passwordVerifier(proof, salt) {
  return derive(proof, salt, 32, { N: 65536, r: 8, p: 2, maxmem: 96 * 1024 * 1024 });
}

async function authenticate(client, input, ip, migrated) {
  const owner = migrated || await read(client, "owner");
  if (input.scope !== undefined && input.scope !== "skills") return reply(400);
  if (input.scope === "skills" && (!owner || input.action === "approve")) return reply(403);
  if (input.action === "approve") {
    if (owner) return reply(409);
    if (!hashPattern.test(input.device) || !tokenPattern.test(input.setup) ||
        !timingSafeEqual(setupHash, Buffer.from(digest(input.setup), "hex"))) return reply(403);
    await store(client, "first-device", { id: input.device, salt: random(), until: Date.now() + 86400000 });
    return reply(200, { approved: true });
  }
  const enrollment = owner ? null : await read(client, "first-device");
  if (!owner && (!enrollment || enrollment.until <= Date.now() ||
      !tokenPattern.test(input.device) || digest(input.device) !== enrollment.id)) {
    return reply(403, { error: "setup_pending" });
  }
  const salt = owner?.salt || enrollment.salt;
  if (input.action === "start") return reply(200, { salt, initial: !owner, generation: migrated ? 3 : 2 });
  if (migrated && input.generation !== 3) return reply(409);
  if (input.salt !== salt || !hashPattern.test(input.proof)) return reply(400);

  // Bound failed login attempts per source across function instances.
  const source = "attempts/" + digest(ip);
  const attempts = await read(client, source);
  const recent = attempts && attempts.until > Date.now();
  if (recent && attempts.count >= 6) return reply(429);
  const verifier = await passwordVerifier(input.proof, salt);
  if (!owner) {
    await store(client, "owner", { salt, verifier: verifier.toString("hex") }, true);
  } else if (!timingSafeEqual(verifier, Buffer.from(owner.verifier, "hex"))) {
    await store(client, source, { count: recent ? attempts.count + 1 : 1, until: recent ? attempts.until : Date.now() + 60000 });
    return reply(401);
  }
  if (recent) await store(client, source, { count: 0, until: 0 });
  return issue(client, migrated ? 3 : 2, input.scope);
}

exports.handler = async function (event, context) {
  let input, http;
  try {
    const request = JSON.parse(event);
    http = request.requestContext.http;
    const headers = request.headers || {};
    if ((headers.origin || headers.Origin) !== origin) return reply(403);
    if (http.method === "OPTIONS") return reply(204);
    if (http.method !== "POST" || typeof request.body !== "string") return reply(400);
    // Maximum 3 MiB raw bundle + Base64 + UTF-8 paths and metadata. The
    // HTTP trigger may additionally Base64-encode the whole request body.
    const requestLimit = (request.isBase64Encoded ? 6 : 4.5) * 1024 * 1024;
    if (Buffer.byteLength(request.body) > requestLimit) return reply(413);
    input = JSON.parse(request.isBase64Encoded ? Buffer.from(request.body, "base64").toString() : request.body);
    const smallLimit = ["games-start", "games-publish"].includes(input?.action) ? 8192 : 2048;
    if (!["skills-save", "games-part"].includes(input?.action) && request.body.length > smallLimit) return reply(400);
    if (!["start", "login", "approve", ...sessionActions].includes(input?.action)) return reply(400);
  } catch {
    return reply(400);
  }
  try {
    const client = await authStorage(context);
    if (gameActions.includes(input.action) && input.token === undefined) return await gameReply(client, input, false);
    if (skillActions.includes(input.action) && input.token === undefined) return await skillReply(client, input, false);
    const migrated = await read(client, "owner-v3");
    if (sessionActions.includes(input.action)) {
      return await sessionAction(client, context, input, migrated);
    }
    return await authenticate(client, input, http.sourceIp || "unknown", migrated);
  } catch (error) {
    if (error.status === 409) return reply(409);
    return reply(503, { error: "service_unavailable" });
  }
};
