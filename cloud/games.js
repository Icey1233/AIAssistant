"use strict";

const { randomUUID } = require("node:crypto");
const root = "aiassistant/auth-v2/games/";
const releases = root + "releases/";
const chunkSize = 2 * 1024 * 1024;
const initial = "999999999999";
const actions = ["games-list", "games-file", "games-start", "games-part", "games-publish", "games-remove"];
const types = {
  html: "text/html", htm: "text/html", zip: "application/zip", apk: "application/vnd.android.package-archive",
  exe: "application/octet-stream", dmg: "application/x-apple-diskimage", msi: "application/octet-stream",
  "7z": "application/x-7z-compressed", rar: "application/vnd.rar", "tar.gz": "application/gzip",
};
const covers = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp" };
const result = (statusCode, data = {}) => ({ statusCode, data });
const conflict = () => result(409, { error: "revision_conflict" });
const validId = id => typeof id === "string" && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(id);
const field = (text, max) => typeof text === "string" && text.length <= max && !/[\x00-\x1f\x7f]/.test(text);
const manifest = id => root + "uploads/" + id;
const prefix = id => root + "parts/" + id + "/";
const key = (id, kind, index) => prefix(id) + kind + "/" + index;

function descriptor(item, formats) {
  if (!field(item?.name, 180) || /[\\/:*?"<>|\u202a-\u202e\u2066-\u2069]/.test(item.name) ||
      !Number.isSafeInteger(item.size) || item.size < 1) return null;
  const name = item.name.trim();
  const ext = Object.keys(formats).find(s => name.length > s.length + 1 && name.toLowerCase().endsWith("." + s));
  return ext ? { name, size: item.size, type: formats[ext] } : null;
}

function matchesImage(type, data) {
  if (type === "image/png") return data.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"));
  if (type === "image/jpeg") return data[0] === 255 && data[1] === 216 && data[2] === 255;
  return type === "image/webp" && data.toString("latin1", 0, 4) === "RIFF" && data.toString("latin1", 8, 12) === "WEBP";
}

async function create(client, name, bytes) {
  const out = await client.put(name, bytes, {
    headers: { "x-oss-forbid-overwrite": "true", "Content-Type": "application/octet-stream" },
  });
  if (out?.res?.headers?.["x-oss-version-id"] !== undefined) throw new Error("versioned_bucket");
}

async function latest(client) {
  const listing = await client.list({ prefix: releases, "max-keys": 1 });
  const name = listing.objects?.[0]?.name;
  if (!name) return { revision: initial, games: [] };
  const catalog = JSON.parse((await client.get(name)).content.toString());
  if (!/^\d{12}$/.test(catalog.revision) || releases + catalog.revision !== name) throw new Error("bad_release");
  return catalog;
}

async function start(client, input) {
  const file = descriptor(input.file, types);
  const cover = input.cover == null ? undefined : descriptor(input.cover, covers);
  if (!file || cover === null) return result(400);
  if (file.size > 128 * 1024 * 1024 || cover?.size > chunkSize) return result(413);
  const id = randomUUID();
  await create(client, manifest(id), Buffer.from(JSON.stringify({ file, cover, until: Date.now() + 86400000 })));
  return result(200, { id, chunkSize });
}

function length(item, kind, index) {
  if ((kind !== "file" && kind !== "cover") || !item[kind] || !Number.isSafeInteger(index) ||
      index < 0 || index >= Math.ceil(item[kind].size / chunkSize)) return 0;
  return Math.min(chunkSize, item[kind].size - index * chunkSize);
}

async function putPart(client, upload, { id, kind, index, data }) {
  const size = length(upload, kind, index);
  if (!size || typeof data !== "string" || data.length !== 4 * Math.ceil(size / 3)) return result(400);
  const bytes = Buffer.from(data, "base64");
  if (bytes.length !== size || bytes.toString("base64") !== data ||
      (kind === "cover" && !matchesImage(upload.cover.type, bytes))) return result(400);
  const name = key(id, kind, index);
  try {
    await create(client, name, bytes);
  } catch (error) {
    // Retrying after a lost response may repeat a part, but may never replace it.
    if (error.status !== 409) throw error;
    if (!(await client.get(name)).content.equals(bytes)) return result(409, { error: "part_conflict" });
  }
  return result(200, { ok: true });
}

async function complete(client, id, upload) {
  // At most 64 file parts and one cover. Recheck the actual OSS object sizes.
  const page = await client.list({ prefix: prefix(id), "max-keys": 66 });
  const sizes = new Map((page.objects || []).map(item => [item.name, item.size]));
  for (const kind of ["file", "cover"]) {
    if (!upload[kind]) continue;
    for (let i = 0; i < Math.ceil(upload[kind].size / chunkSize); i++) {
      if (sizes.get(key(id, kind, i)) !== length(upload, kind, i)) return false;
    }
  }
  return !page.isTruncated;
}

// Only a complete, create-only catalog snapshot makes the uploaded bytes public.
// Readers resolve the latest catalog again for *every* part, including the cover.
async function commit(client, catalog) {
  catalog.revision = String(Number(catalog.revision) - 1).padStart(initial.length, "0");
  const snapshot = Buffer.from(JSON.stringify(catalog));
  if (snapshot.length > chunkSize) return result(413, { error: "catalog_too_large" });
  try {
    await create(client, releases + catalog.revision, snapshot);
  } catch (error) {
    if (error.status === 409) return conflict();
    throw error;
  }
  return result(200, catalog);
}

async function gamesAction(client, input, authorized) {
  const { action, id, kind, index, name, description = "", version = "" } = input;
  if (!actions.includes(action)) return result(400);
  if (action === "games-list") return result(200, await latest(client));
  if (action === "games-file") {
    if (!validId(id)) return result(404);
    const item = (await latest(client)).games.find(entry => entry.id === id);
    const expected = item && length(item, kind, index);
    if (!expected) return result(404);
    const { content } = await client.get(key(id, kind, index));
    if (content.length !== expected) throw new Error("bad_part");
    return result(200, { data: content.toString("base64") });
  }
  if (!authorized) return result(401);
  if (action === "games-start") return start(client, input);
  if (!validId(id)) return result(404);
  if (action === "games-remove") {
    const catalog = await latest(client);
    if (input.revision !== catalog.revision) return conflict();
    const at = catalog.games.findIndex(item => item.id === id);
    if (at < 0) return result(404);
    catalog.games.splice(at, 1);
    return commit(client, catalog);
  }
  let upload;
  try {
    upload = JSON.parse((await client.get(manifest(id))).content.toString());
  } catch (error) {
    if (error.code === "NoSuchKey") return result(404);
    throw error;
  }
  if (!(upload.until > Date.now())) return result(404);
  if (action === "games-part") return putPart(client, upload, input);
  if (!field(name, 80) || !name.trim() || !field(version, 30) || typeof description !== "string" ||
      description.length > 600 || !field(description.replace(/[\r\n\t]/g, ""), 600)) return result(400);
  const catalog = await latest(client);
  if (input.revision !== catalog.revision || catalog.games.some(item => item.id === id)) return conflict();
  if (!await complete(client, id, upload)) return result(400, { error: "incomplete_upload" });
  catalog.games.unshift({
    id, name: name.trim(), description: description.trim(), version: version.trim(),
    uploadedAt: new Date().toISOString(), file: upload.file, cover: upload.cover,
  });
  return commit(client, catalog);
}

module.exports = { gamesAction, actions };
