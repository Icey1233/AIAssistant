"use strict";

// zip.js 2.29.0 (vendor/zip-native.LICENSE). Never render or execute attachments.
(() => {
  const MiB = 1024 * 1024;
  const encoder = new TextEncoder();
  const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
  class BundleError extends Error {}
  function fail(message) { throw new BundleError(message); }
  const ignored = part => part === "__MACOSX" || part === ".DS_Store";

  function checkPart(part) {
    if (!part || /[<>:"/\\|?*\x00-\x1f\x7f-\x9f\ud800-\udfff]|[. ]$/u.test(part) ||
        /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part) ||
        part !== part.normalize("NFC") || encoder.encode(part).length > 255 || ignored(part)) {
      fail("文件名或文件夹名无效，请移除特殊字符、保留名和不安全的路径。");
    }
  }

  // Check both explicit entries and implicit parent directories, in either order.
  function register(paths, path, directory = false) {
    const parts = path.split("/");
    if (path.length > 240 || parts.length > 16) fail("相对路径最多 240 个字符，目录和文件合计最多 16 层。");
    let prefix = "";
    for (const [i, part] of parts.entries()) {
      checkPart(part);
      prefix += (i ? "/" : "") + part;
      const key = prefix.toLowerCase().normalize("NFC");
      const folder = directory || i < parts.length - 1;
      const previous = paths.get(key);
      if (previous && (previous.prefix !== prefix || !previous.folder || !folder)) {
        fail("文件重名、大小写不一致或与目录冲突，请检查 " + path);
      }
      paths.set(key, { prefix, folder });
    }
  }

  function encode(bytes) {
    let text = "";
    for (let i = 0; i < bytes.length; i += 16384) {
      text += String.fromCharCode(...bytes.subarray(i, i + 16384));
    }
    return btoa(text);
  }

  function decode(data) {
    if (typeof data !== "string" || data.length > 4 * MiB) fail("文件内容格式错误或超过 3 MiB。");
    let text;
    try { text = atob(data); } catch { fail("文件内容编码错误，请重新选择。"); }
    if (btoa(text) !== data) fail("文件内容编码错误，请重新选择。");
    const bytes = new Uint8Array(text.length);
    for (let i = 0; i < bytes.length; i++) bytes[i] = text.charCodeAt(i);
    return bytes;
  }

  function checkMain(bytes) {
    if (bytes.length > MiB) fail("SKILL.md 不能超过 1 MiB。");
    let text;
    try { text = decoder.decode(bytes); } catch { fail("请将 SKILL.md 保存为 UTF-8 文本。"); }
    if (!text.trim() || text.includes("\0")) fail("SKILL.md 应为非空文本，不能包含空字符。");
  }

  function validate(bundle) {
    if (typeof bundle?.name !== "string" || bundle.name.length > 100) fail("包名最多 100 个字符。");
    checkPart(bundle.name);
    if (Object.keys(bundle).some(key => key !== "name" && key !== "files")) fail("Skill 包含有未知字段。");
    if (!Array.isArray(bundle.files) || !bundle.files.length || bundle.files.length > 256) {
      fail("一个 Skill 包应包含 1 至 256 个文件。");
    }
    const paths = new Map();
    let size = 0, main = false;
    for (const file of bundle.files) {
      if (typeof file?.path !== "string" || (file.executable !== undefined && typeof file.executable !== "boolean") ||
          Object.keys(file).some(key => !["path", "data", "executable"].includes(key))) {
        fail("文件路径或执行权限格式错误。");
      }
      register(paths, file.path);
      const bytes = decode(file.data);
      size += bytes.length;
      if (size > 3 * MiB) fail("所有文件合计不能超过 3 MiB。");
      if (file.path === "SKILL.md") {
        checkMain(bytes);
        main = true;
      }
    }
    if (!main) fail("请在 Skill 包的根目录放置 SKILL.md。");
    return bundle;
  }

  async function collect(entries, archiveName) {
    const paths = new Map(), files = [];
    const first = entries.find(item => !item.directory);
    if (!first) fail("请选择包含 SKILL.md 的文件夹或 ZIP。");
    const flat = archiveName !== undefined && entries.some(item => !item.directory && item.path === "SKILL.md");
    const name = flat ? archiveName : first.path.split("/")[0];
    checkPart(name);
    if (name.length > 100) fail("包名最多 100 个字符。");
    let size = 0;
    // Preflight all metadata before reading a single attachment.
    for (const entry of entries) {
      if (!flat && entry.directory && entry.path === name) continue;
      if (!flat && !entry.path.startsWith(name + "/")) fail("所有文件必须在同一个 Skill 根目录下。");
      const path = flat ? entry.path : entry.path.slice(name.length + 1);
      register(paths, path, entry.directory);
      if (entry.directory) continue;
      if (files.length >= 256) fail("一个 Skill 包最多 256 个文件。");
      if (!Number.isSafeInteger(entry.size) || entry.size < 0 || (size += entry.size) > 3 * MiB) {
        fail("所有文件合计不能超过 3 MiB。");
      }
      if (path === "SKILL.md" && entry.size > MiB) fail("SKILL.md 不能超过 1 MiB。");
      files.push({ path, entry });
    }
    if (!files.some(file => file.path === "SKILL.md")) fail("请在 Skill 包的根目录放置 SKILL.md。");
    const bundle = { name, files: [] };
    for (const { path, entry } of files) {
      const bytes = await entry.read();
      if (bytes.length !== entry.size) fail("文件大小发生变化，请重新选择。");
      bundle.files.push({ path, data: encode(bytes), ...(entry.executable ? { executable: true } : {}) });
    }
    return validate(bundle);
  }

  async function fromFolder(files) {
    const entries = [];
    for (const { file, path, executable } of files) {
      if (typeof path !== "string" || !file) fail("文件夹路径不完整，请重新选择。");
      if (path.split("/").some(ignored)) continue;
      entries.push({
        path: path.normalize("NFC"), size: file.size, executable,
        async read() {
          try { return new Uint8Array(await file.arrayBuffer()); }
          catch { fail("无法读取 " + path + "，请重新选择文件夹。"); }
        },
      });
      if (entries.length > 256) fail("一个 Skill 包最多 256 个文件。");
    }
    return collect(entries);
  }

  async function fromZip(file) {
    if (!file?.size || file.size > 5 * MiB) fail("请选择非空且不超过 5 MiB 的 ZIP。");
    const zip = window.zip;
    if (!zip) fail("ZIP 组件未加载，请刷新页面。");
    const reader = new zip.ZipReader(new zip.BlobReader(file), {
      useWebWorkers: false, strictness: "strict", checkOverlappingEntry: true, checkCrc32: true,
    });
    try {
      const entries = [];
      let count = 0;
      for await (const record of reader.getEntriesGenerator()) {
        // Bound central-directory work including empty folders and skipped metadata.
        if (++count > 4608) fail("ZIP 目录项过多，请删除空文件夹和系统文件。");
        if (record.encrypted || ![0, 8].includes(record.compressionMethod)) fail("仅支持未加密的普通 ZIP 文件。");
        const expected = record.directory ? 0o040000 : 0o100000;
        if (record.symlink || [record.unixMode, record.unixExternalUpper].some(mode =>
          (mode & 0o170000) && (mode & 0o170000) !== expected)) fail("ZIP 中不能包含符号链接或特殊文件。");
        const raw = decoder.decode(record.rawFilename);
        if (raw !== record.filename) fail("ZIP 文件名编码不一致，请使用 UTF-8 重新压缩。");
        if (raw.split("/").some(ignored)) continue;
        if (record.directory && record.uncompressedSize !== 0) fail("ZIP 中存在无效的目录项。");
        const path = raw.replace(/\/$/, "").normalize("NFC");
        entries.push({
          path, size: record.uncompressedSize, directory: record.directory, executable: record.executable,
          // zip.js stops its output stream once the declared size is exceeded.
          read: () => record.getData(new zip.Uint8ArrayWriter()),
        });
      }
      return await collect(entries, (file.name || "skill.zip").replace(/\.zip$/i, "").normalize("NFC"));
    } catch (error) {
      if (error instanceof BundleError) throw error;
      fail("ZIP 校验失败，请检查文件完整性、UTF-8 文件名、路径和重名文件。");
    } finally {
      await reader.close();
    }
  }

  async function toZip(bundle) {
    validate(bundle);
    const zip = window.zip;
    if (!zip) fail("ZIP 组件未加载，请刷新页面。");
    try {
      const writer = new zip.ZipWriter(new zip.BlobWriter("application/zip"), { useWebWorkers: false });
      for (const file of bundle.files) {
        await writer.add(bundle.name + "/" + file.path, new zip.Uint8ArrayReader(decode(file.data)),
          { unixMode: file.executable ? 0o100755 : 0o100644 });
      }
      return await writer.close();
    } catch {
      fail("无法生成 ZIP 文件，请刷新后重试。");
    }
  }

  window.SkillBundle = { fromZip, fromFolder, toZip, validate };
})();
