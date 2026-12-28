"use strict";

// The archive stays a single JSON object in private storage. No file paths
// from an upload are passed to the local filesystem or to the OSS client.
const MiB = 1024 * 1024;
const bad = { statusCode: 400 };
const tooLarge = { statusCode: 413 };

function segment(name) {
  return typeof name === "string" && name.length > 0 && name === name.normalize("NFC") &&
    !/[\uD800-\uDFFF]/u.test(name) && Buffer.byteLength(name) <= 255 &&
    !/[\x00-\x1f\x7f-\x9f/\\:<>"|?*]|[. ]$/.test(name) &&
    !/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name) &&
    name !== ".DS_Store" && name !== "__MACOSX";
}

// Reject both duplicate files and paths that would extract differently on a
// case-insensitive filesystem, including when a parent is itself a file.
function addPath(paths, path) {
  if (typeof path !== "string" || path.length > 240) return false;
  const parts = path.split("/");
  if (parts.length > 16 || !parts.every(segment)) return false;
  let prefix = "";
  for (let i = 0; i < parts.length; i++) {
    prefix = i ? prefix + "/" + parts[i] : parts[i];
    const key = prefix.toLowerCase().normalize("NFC");
    const file = i === parts.length - 1;
    if (paths.has(key) && (file || paths.get(key) !== prefix)) return false;
    paths.set(key, file ? null : prefix);
  }
  return true;
}

function inspectBundle(bundle) {
  if (!segment(bundle?.name) || bundle.name.length > 100 || !Array.isArray(bundle.files) ||
      !bundle.files.length || Object.keys(bundle).some(k => k !== "name" && k !== "files")) return bad;
  if (bundle.files.length > 256) return tooLarge;
  const paths = new Map();
  let size = 0, hasEntry = false;
  for (const file of bundle.files) {
    if (!addPath(paths, file?.path) || typeof file.data !== "string" ||
        (file.executable !== undefined && typeof file.executable !== "boolean") ||
        Object.keys(file).some(k => !["path", "data", "executable"].includes(k))) return bad;
    // Buffer.from by itself also accepts whitespace, base64url and partial data.
    const bytes = Buffer.from(file.data, "base64");
    size += bytes.length;
    if (size > 3 * MiB) return tooLarge;
    if (bytes.toString("base64") !== file.data) return bad;
    if (file.path === "SKILL.md") {
      if (bytes.length > MiB) return tooLarge;
      const text = bytes.toString("utf8");
      if (!text.trim() || text.includes("\0") || !Buffer.from(text).equals(bytes)) return bad;
      hasEntry = true;
    }
  }
  if (!hasEntry) return bad;
  return { info: { name: bundle.name, count: bundle.files.length, size } };
}

module.exports = { inspectBundle };
