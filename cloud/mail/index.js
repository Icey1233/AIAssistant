"use strict";

const { connect } = require("node:tls");
const { ImapFlow } = require("imapflow");
const { convert } = require("html-to-text");

const origin = "https://icey1233.github.io";
const hosts = { qq: "imap.qq.com", gmail: "imap.gmail.com", feishu: "imap.feishu.cn" };
const authEndpoint = "https://aiassistant-sts-velksvyxre.cn-beijing.fcapp.run/";
const folders = ["inbox", "sent"];

function reply(statusCode, value) {
  return {
    statusCode, isBase64Encoded: false,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
    body: JSON.stringify(value),
  };
}

class MailError extends Error {}

// Check only the three fixed TLS endpoints, before an account is linked.
function reachable(host) {
  return new Promise((resolve) => {
    const socket = connect({ host, port: 993, servername: host });
    const finish = (ok) => {
      socket.destroy();
      resolve(ok);
    };
    socket.setTimeout(6500, () => finish(false));
    socket.once("error", () => finish(false));
    socket.once("data", (data) => finish(/^\* OK/i.test(data.toString())));
  });
}

function addresses(list = []) {
  return list.map(({ name, address }) => name ? name + " <" + address + ">" : address).join(", ");
}

async function scan(client, path, previous) {
  const box = await client.mailboxOpen(path, { readOnly: true });
  const validity = String(box.uidValidity);
  const known = new Set(previous?.validity === validity ? previous.ids : []);
  const ids = box.exists ? await client.search({ all: true }, { uid: true }) : [];
  const unread = box.exists ? await client.search({ seen: false }, { uid: true }) : [];
  if (!Array.isArray(ids) || !Array.isArray(unread)) throw new MailError("无法取得邮件列表");
  const missing = ids.filter((id) => !known.has(id)).sort((a, b) => b - a);
  const batch = missing.slice(0, 200);
  const messages = [];
  if (batch.length) {
    const rows = await client.fetchAll(batch, { uid: true, envelope: true, internalDate: true }, { uid: true });
    for (const row of rows) {
      const envelope = row.envelope || {};
      messages.push({
        uid: row.uid, date: Number(envelope.date) || Number(row.internalDate) || 0,
        title: envelope.subject || "（无主题）", from: addresses(envelope.from), to: addresses(envelope.to),
      });
    }
    if (!messages.length) throw new MailError("邮件列表有变化，稍后重新检查");
  }
  return { validity, ids, unread, messages, more: missing.length > batch.length };
}

function parts(node, result = { text: [], files: [] }) {
  const name = node.dispositionParameters?.filename || node.parameters?.name;
  const part = node.part || "1";
  if (node.disposition === "attachment" || name) {
    result.files.push({ part, name: name || "附件-" + part, size: node.size });
  } else if (node.childNodes?.length) {
    for (const child of node.childNodes) parts(child, result);
  } else if (node.type === "text/plain" || node.type === "text/html") {
    result.text.push({ part, type: node.type });
  } else if (node.part) {
    result.files.push({ part, name: "附件-" + part, size: node.size });
  }
  return result;
}

async function readPart(client, uid, part, limit, decodeText) {
  const download = await client.download(String(uid), part, { uid: true, maxBytes: limit + 1, decodeText });
  if (!download.content) throw new MailError("原邮件已移动或删除");
  const chunks = [];
  for await (const chunk of download.content) chunks.push(chunk);
  const data = Buffer.concat(chunks);
  if (data.length > limit) throw new MailError("内容较大，请在原邮箱中查看");
  return data;
}

async function detail(client, path, request) {
  const { uid, validity, part } = request;
  if (!Number.isSafeInteger(uid) || uid < 1) throw new MailError("无效的邮件编号");
  const box = await client.mailboxOpen(path, { readOnly: true });
  if (String(box.uidValidity) !== validity) throw new MailError("邮箱目录已更新，请重新同步");
  const message = await client.fetchOne(String(uid), { bodyStructure: true }, { uid: true });
  if (!message?.bodyStructure) throw new MailError("原邮件已移动或删除");
  const { text, files } = parts(message.bodyStructure);
  if (part) {
    if (!files.some((file) => file.part === part)) throw new MailError("无法找到附件");
    const content = await readPart(client, uid, part, 4 * 1024 * 1024, false);
    return { content: content.toString("base64") };
  }
  const plain = text.filter((item) => item.type === "text/plain");
  const lines = [];
  for (const item of plain.length ? plain : text) {
    const data = await readPart(client, uid, item.part, 1024 * 1024, true);
    const body = data.toString("utf8");
    lines.push(item.type === "text/html" ? convert(body, {
      wordwrap: false, selectors: [{ selector: "img", format: "skip" }],
    }) : body);
  }
  return { text: lines.join("\n").trim(), files };
}

async function mailbox(request) {
  const { provider, address, password, action, folder } = request;
  if (!Object.hasOwn(hosts, provider) || !["sync", "detail"].includes(action) ||
      typeof address !== "string" || !/^[^\s@]+@[^\s@]+$/.test(address) ||
      typeof password !== "string" || !password || /[\r\n\0]/.test(password)) {
    throw new MailError("请检查邮箱和专用密码");
  }
  const client = new ImapFlow({
    host: hosts[provider], port: 993, secure: true, auth: { user: address, pass: password },
    logger: false, disableAutoIdle: true, connectionTimeout: 9000, greetingTimeout: 9000, socketTimeout: 16000,
  });
  client.on("error", () => client.close());
  const deadline = setTimeout(() => client.close(), 42000);
  try {
    await client.connect();
    const list = await client.list();
    const sent = list.find((item) => item.specialUse === "\\Sent");
    const paths = { inbox: "INBOX", sent: sent?.path };
    if (action === "detail") {
      if (!folders.includes(folder) || !paths[folder]) throw new MailError("邮箱目录不可用");
      return await detail(client, paths[folder], request);
    }
    const changes = {};
    for (const name of folders) {
      if (paths[name]) changes[name] = await scan(client, paths[name], request.known?.[name]);
    }
    return { changes, warning: sent ? "" : "邮箱未开放已发送文件夹，当前仅同步收件箱" };
  } finally {
    clearTimeout(deadline);
    client.close();
  }
}

exports.handler = async function (event) {
  let request;
  try {
    const http = JSON.parse(event);
    const headers = http.headers || {};
    if ((headers.origin || headers.Origin) !== origin) return reply(403, {});
    const method = http.requestContext?.http?.method;
    if (method === "OPTIONS") return reply(200, {});
    if (method !== "POST" || typeof http.body !== "string" || http.body.length > 8000000) return reply(400, {});
    request = JSON.parse(http.isBase64Encoded ? Buffer.from(http.body, "base64").toString() : http.body);
    if (!/^[A-Za-z0-9_-]{43}$/.test(request.token)) return reply(401, {});
  } catch {
    return reply(400, {});
  }
  try {
    const verified = await fetch(authEndpoint, {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(11000),
      headers: { Origin: origin, "Content-Type": "text/plain" },
      body: JSON.stringify({ action: "verify", token: request.token }),
    });
    if (verified.status === 401) return reply(401, {});
    if (!verified.ok || !((await verified.json()).until > Date.now())) {
      return reply(503, { error: "暂时无法确认登录状态" });
    }
    if (request.action === "probe") {
      const checks = await Promise.all(Object.entries(hosts).map(async ([key, host]) => [key, await reachable(host)]));
      return reply(200, Object.fromEntries(checks));
    }
    return reply(200, await mailbox(request));
  } catch (error) {
    if (error instanceof MailError) return reply(422, { error: error.message });
    if (error.authenticationFailed) return reply(422, { error: "登录失败，请检查 IMAP 权限和专用密码" });
    return reply(502, { error: "邮箱连接中断，请检查服务是否可用" });
  }
};
