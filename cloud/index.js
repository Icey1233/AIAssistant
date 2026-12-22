"use strict";

const { createHash, timingSafeEqual } = require("crypto");
const { readFileSync } = require("fs");
const path = require("path");
const RPCClient = require("@alicloud/pop-core");
const policy = require("./storage-policy.json");

const origin = "https://icey1233.github.io";
const expected = readFileSync(path.join(__dirname, "pairing.sha256"));
const headers = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
  "Access-Control-Allow-Origin": origin,
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Vary": "Origin",
};

function reply(statusCode, data) {
  return { statusCode, headers, isBase64Encoded: false, body: data ? JSON.stringify(data) : "" };
}

exports.handler = async function (event, context) {
  let request;
  try {
    request = JSON.parse(event);
  } catch {
    return reply(400, { error: "invalid_request" });
  }
  const method = request?.requestContext?.http?.method;
  const input = request?.headers || {};
  if ((input.origin || input.Origin) !== origin) return reply(403, { error: "origin_denied" });
  if (method === "OPTIONS") return reply(204);
  if (method !== "POST") return reply(405, { error: "post_required" });
  if (!/^text\/plain(?:;|$)/i.test(input["content-type"] || input["Content-Type"] || "")) {
    return reply(415, { error: "text_required" });
  }
  if (typeof request.body !== "string" || request.body.length > 100) {
    return reply(401, { error: "invalid_pairing" });
  }
  const token = request.isBase64Encoded ? Buffer.from(request.body, "base64").toString() : request.body;
  const digest = createHash("sha256").update(token.trim()).digest();
  if (!timingSafeEqual(expected, digest)) return reply(401, { error: "invalid_pairing" });

  // Never accept a caller-supplied role, policy, endpoint or duration.
  const { accountId, credentials } = context;
  if (!/^\d+$/.test(accountId) || !credentials?.accessKeyId || !credentials.accessKeySecret || !credentials.securityToken) {
    return reply(503, { error: "issuer_role_missing" });
  }
  try {
    const sts = new RPCClient({
      accessKeyId: credentials.accessKeyId,
      accessKeySecret: credentials.accessKeySecret,
      securityToken: credentials.securityToken,
      apiVersion: "2015-04-01",
      endpoint: "https://sts.cn-beijing.aliyuncs.com",
    });
    const result = await sts.request("AssumeRole", {
      RoleArn: "acs:ram::" + accountId + ":role/aiassistantstorage",
      RoleSessionName: "AiAssistantWeb",
      DurationSeconds: 3600,
      Policy: JSON.stringify(policy),
    }, { method: "POST", timeout: 8000 });
    const { AccessKeyId, AccessKeySecret, SecurityToken, Expiration } = result.Credentials;
    if (!AccessKeyId || !AccessKeySecret || !SecurityToken || !Expiration) {
      return reply(502, { error: "incomplete_credentials" });
    }
    return reply(200, { AccessKeyId, AccessKeySecret, SecurityToken, Expiration });
  } catch {
    return reply(502, { error: "assume_role_failed" });
  }
};
