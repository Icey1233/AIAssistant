"use strict";

const { randomUUID } = require("node:crypto");
const { existsSync } = require("node:fs");
const { inspectBundle } = require("./skill-bundle.js");
const root = "aiassistant/auth-v2/skills/";
const releases = root + "releases/";
const initial = "999999999999";
const maxBytes = 1024 * 1024;
const access = ["public", "private"];
const slug = value => typeof value === "string" && /^[a-z0-9][a-z0-9_-]{0,79}$/.test(value);
const field = (value, max) => typeof value === "string" && value.length <= max && !/[\x00-\x1f\x7f]/.test(value);
const result = (statusCode, data = {}) => ({ statusCode, data });

function loadSeed() {
  // FC deployment zip and the development checkout use different roots.
  return require(existsSync(__dirname + "/seed.json") ? "./seed.json" : "../skills/seed.json");
}

// Newer releases sort first. A single create-only PutObject publishes the
// complete new catalog after the immutable Markdown or bundle has been written.
async function latest(client, seed) {
  const page = await client.list({ prefix: releases, "max-keys": 1 });
  const key = page.objects?.[0]?.name;
  if (!key) {
    const { categories, skills } = seed || loadSeed();
    return {
      revision: initial, categories: categories.map(item => ({ ...item })),
      skills: skills.map(item => ({ ...item, available: Boolean(item.content) })),
    };
  }
  const catalog = JSON.parse((await client.get(key)).content.toString("utf8"));
  if (!/^\d{12}$/.test(catalog.revision) || releases + catalog.revision !== key) throw new Error("bad_release");
  return catalog;
}

function visible(catalog, authorized) {
  const open = new Set(catalog.categories.filter(item => item.visibility === "public").map(item => item.id));
  const categories = catalog.categories.filter(item => authorized || open.has(item.id));
  const skills = [];
  for (const item of catalog.skills) {
    const { id, title, summary, version, visibility, status, updatedAt, available } = item;
    const inPublicCategory = open.has(item.category);
    if (!authorized && visibility !== "public" && !(visibility === "inherit" && inPublicCategory)) continue;
    const category = authorized || inPublicCategory ? item.category : "";
    const entry = { id, title, summary, version, category, visibility, status, updatedAt, available };
    if (item.bundleInfo) {
      const { name, count, size } = item.bundleInfo;
      entry.bundleInfo = { name, count, size };
    }
    skills.push(entry);
  }
  return { bundleVersion: 1, revision: authorized ? catalog.revision : "public", categories, skills };
}

async function create(client, name, bytes) {
  return client.put(name, bytes, { headers: { "x-oss-forbid-overwrite": "true" } });
}

// OSS ignores the overwrite guard on versioned buckets. Detect that before
// publishing, including when editing metadata without uploading a new body.
async function prepare(client, body, bytes) {
  let out;
  if (bytes) out = await create(client, root + "bodies/" + body, bytes);
  else {
    try { out = await create(client, root + "check", Buffer.from("1")); }
    catch (error) {
      if (error.status === 409) return; // Expected conflict for an existing check object.
      throw error;
    }
  }
  if (out?.res?.headers?.["x-oss-version-id"] !== undefined) throw new Error("versioned_bucket");
}

async function save(client, catalog, { revision, kind, item }) {
  if (revision !== catalog.revision) return result(409, { error: "revision_conflict" });
  if (!slug(item?.id)) return result(400);
  const { id, visibility } = item;
  const list = kind === "category" ? catalog.categories : catalog.skills;
  const index = list.findIndex(entry => entry.id === id);
  let next, bytes;
  if (kind === "category") {
    if (item.content !== undefined || item.bundle !== undefined ||
        !field(item.name, 40) || !item.name.trim() || !access.includes(visibility)) return result(400);
    next = { id, name: item.name.trim(), visibility };
  } else if (kind === "skill" || kind === "bundle") {
    const { title, summary = "", version = "", category, status, content, bundle } = item;
    if (!field(title, 80) || !title.trim() || !field(summary, 240) || !field(version, 30) ||
        ![...access, "inherit"].includes(visibility) || !["maintenance", "unuploaded", "stopped"].includes(status) ||
        !catalog.categories.some(entry => entry.id === category)) return result(400);
    const previous = list[index];
    // A separate kind keeps older deployments from silently dropping the
    // package. A legacy editor may change metadata but cannot strip files.
    if (kind === "bundle" && (content !== undefined || (bundle === undefined && !previous?.bundleInfo))) return result(400);
    if (kind === "skill" && bundle !== undefined) return result(400);
    if (content !== undefined && previous?.bundleInfo && item.replaceBundle !== true) {
      return result(400, { error: "replace_bundle_required" });
    }
    const available = content !== undefined || bundle !== undefined || Boolean(previous?.available);
    if ((status === "maintenance" && !available) || (status === "unuploaded" && available)) return result(400);
    const updatedAt = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
    next = { id, title: title.trim(), summary: summary.trim(), version: version.trim(), category, visibility, status, updatedAt, available };
    if (bundle !== undefined) {
      const checked = inspectBundle(bundle);
      if (!checked.info) return result(checked.statusCode, { error: "invalid_bundle" });
      bytes = Buffer.from(JSON.stringify(bundle));
      next.bundleInfo = checked.info;
      next.body = randomUUID();
    } else if (content !== undefined) {
      if (typeof content !== "string" || !content.trim() || content.includes("\0")) return result(400);
      bytes = Buffer.from(content, "utf8");
      if (bytes.length > maxBytes) return result(413);
      if (bytes.toString("utf8") !== content) return result(400);
      next.body = randomUUID();
    } else if (previous?.body) {
      next.body = previous.body;
      if (previous.bundleInfo) next.bundleInfo = previous.bundleInfo;
    } else if (previous?.content) next.content = previous.content;
  } else return result(400);

  if (index < 0) list.unshift(next);
  else list[index] = next;
  catalog.revision = String(Number(revision) - 1).padStart(initial.length, "0");
  const snapshot = Buffer.from(JSON.stringify(catalog));
  if (snapshot.length > 2 * maxBytes) return result(413, { error: "catalog_too_large" });
  try {
    await prepare(client, next.body, bytes);
    await create(client, releases + catalog.revision, snapshot);
  } catch (error) {
    if (error.status === 409) return result(409, { error: "revision_conflict" });
    throw error;
  }
  return result(200, visible(catalog, true));
}

async function skillsAction(client, input, authorized, seed) {
  const { action, id } = input;
  if (action === "skills-save" && !authorized) return result(401);
  if (action === "skills-read" && !slug(id)) return result(404);
  const catalog = await latest(client, seed);
  if (action === "skills-save") return save(client, catalog, input);
  const listing = visible(catalog, authorized);
  if (action === "skills-list") return result(200, listing);
  if (action !== "skills-read" || !listing.skills.some(item => item.id === id && item.available)) return result(404);
  const item = catalog.skills.find(entry => entry.id === id);
  const content = item.body ? (await client.get(root + "bodies/" + item.body)).content.toString("utf8") : item.content;
  if (item.bundleInfo) {
    const bundle = JSON.parse(content);
    const { info } = inspectBundle(bundle);
    if (!info || info.name !== item.bundleInfo.name || info.count !== item.bundleInfo.count ||
        info.size !== item.bundleInfo.size) throw new Error("invalid_stored_bundle");
    return result(200, { bundle });
  }
  if (!content || Buffer.byteLength(content) > maxBytes) throw new Error("invalid_content");
  return result(200, { content });
}

module.exports = { skillsAction };
