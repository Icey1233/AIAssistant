"use strict";

const { createHash, randomBytes, timingSafeEqual, scrypt } = require("node:crypto");
const { promisify } = require("node:util");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const OSS = require("ali-oss");
const RPCClient = require("@alicloud/pop-core");
const policy = require("./storage-policy.json");

const origin = "https://icey1233.github.io";
const setupHash = readFileSync(join(__dirname, "setup.sha256"));
const privateRoot = "aiassistant/auth-v2/";
const dataRoot = "aiassistant/v2/";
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

let skillStorage;
async function privateSkillStorage(context, seconds = 900) {
  if (skillStorage?.expires > Date.now() + 60000) return skillStorage.client;
  const auth = await assume(context, dataRoot, seconds);
  const client = new OSS({
    region: "oss-cn-beijing", bucket: "super-auto", secure: true, authorizationV4: true,
    accessKeyId: auth.AccessKeyId, accessKeySecret: auth.AccessKeySecret, stsToken: auth.SecurityToken,
    timeout: 6000,
  });
  skillStorage = { client, expires: Date.parse(auth.Expiration) };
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

async function issue(client) {
  const token = random();
  const until = Date.now() + week;
  await store(client, "sessions/" + digest(token), { until }, true);
  return reply(200, { token, until });
}

async function sessionAction(client, context, input) {
  if (!tokenPattern.test(input.token)) return reply(401);
  const name = "sessions/" + digest(input.token);
  const session = await read(client, name);
  const remaining = session?.until - Date.now();
  if (!(remaining > 0)) return reply(401);
  if (input.action === "logout") {
    await store(client, name, { until: 0 });
    return reply(200);
  }
  if (input.action === "storage") {
    // STS enforces a 15-minute minimum. The UI and the mail API enforce the exact deadline.
    const seconds = Math.min(3600, Math.max(900, Math.floor(remaining / 1000)));
    return reply(200, await assume(context, dataRoot, seconds));
  }
  if (input.action === "skill") {
    if (typeof input.id !== "string" || !/^[a-z0-9][a-z0-9_-]{1,80}$/.test(input.id)) return reply(400);
    const skillClient = await privateSkillStorage(context, Math.min(3600, Math.max(900, Math.floor(remaining / 1000))));
    try {
      const result = await skillClient.get(dataRoot + "skills/" + input.id);
      const content = Buffer.isBuffer(result.content) ? result.content : Buffer.from(result.content);
      if (input.format === "download") {
        return reply(200, { name: input.name || input.id, type: input.type || "application/octet-stream", data: content.toString("base64") });
      }
      return reply(200, { type: result.res?.headers?.["content-type"] || "text/markdown; charset=utf-8", content: content.toString("utf8") });
    } catch (error) {
      if (error.code === "NoSuchKey") return reply(404, { error: "skill_missing" });
      throw error;
    }
  }
  return reply(200, { until: session.until });
}

async function authenticate(client, input, ip) {
  const owner = await read(client, "owner");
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
  if (input.action === "start") return reply(200, { salt, initial: !owner });
  if (input.salt !== salt || !hashPattern.test(input.proof)) return reply(400);

  // Bound failed login attempts per source across function instances.
  const source = "attempts/" + digest(ip);
  const attempts = await read(client, source);
  const recent = attempts && attempts.until > Date.now();
  if (recent && attempts.count >= 6) return reply(429);
  const verifier = await derive(input.proof, salt, 32, { N: 65536, r: 8, p: 2, maxmem: 96 * 1024 * 1024 });
  if (!owner) {
    await store(client, "owner", { salt, verifier: verifier.toString("hex") }, true);
  } else if (!timingSafeEqual(verifier, Buffer.from(owner.verifier, "hex"))) {
    await store(client, source, { count: recent ? attempts.count + 1 : 1, until: recent ? attempts.until : Date.now() + 60000 });
    return reply(401);
  }
  if (recent) await store(client, source, { count: 0, until: 0 });
  return issue(client);
}

exports.handler = async function (event, context) {
  let input, http;
  try {
    const request = JSON.parse(event);
    http = request.requestContext.http;
    const headers = request.headers || {};
    if ((headers.origin || headers.Origin) !== origin) return reply(403);
    if (http.method === "OPTIONS") return reply(204);
    if (http.method !== "POST" || typeof request.body !== "string" || request.body.length > 2048) return reply(400);
    input = JSON.parse(request.isBase64Encoded ? Buffer.from(request.body, "base64").toString() : request.body);
    if (!["start", "login", "approve", "storage", "skill", "verify", "logout"].includes(input?.action)) return reply(400);
  } catch {
    return reply(400);
  }
  try {
    const client = await authStorage(context);
    if (["storage", "skill", "verify", "logout"].includes(input.action)) return await sessionAction(client, context, input);
    return await authenticate(client, input, http.sourceIp || "unknown");
  } catch (error) {
    if (error.status === 409) return reply(409);
    return reply(503, { error: "service_unavailable" });
  }
};
