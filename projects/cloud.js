"use strict";

// Only the encrypted snapshots and content-addressed attachments live in OSS.
// Keep the signing endpoint and browser credentials out of local/remote backups.
let migrationBusy = false;
function cloudRoot(session) {
  if (session.generation === 3 && /^[a-zA-Z0-9_-]{43}$/.test(session.salt)) {
    return "aiassistant/v3/" + session.salt + "/";
  }
  if ((session.generation ?? 2) !== 2) throw new Error("请重新登录。");
  return "aiassistant/v2/";
}
const cloudEndpoint = localPreview ? "/api/account" : "https://aiassistant-sts-velksvyxre.cn-beijing.fcapp.run/";
let cloudSession;
let cloudTimer;
let cloudStatus = "尚未登录";
let cloudBusy = false;
let cloudPending = false;

function setCloudStatus(text) {
  cloudStatus = text;
  if ($("#cloud-status")) $("#cloud-status").textContent = text;
  document.querySelectorAll(".supply-sync").forEach(updateSupplySync);
}

function updateSupplySync(node) {
  const paused = cloudStatus.startsWith("同步暂停");
  node.hidden = !cloudSession || localPreview || demo || !(paused || cloudStatus === "有更新待合并");
  node.replaceChildren();
  if (!node.hidden) {
    node.append(el("span", "", paused ? "设备同步暂停，当前显示本机记录。" : "当前显示本机记录，还有更新待合并。"),
      button("立即同步", syncCloud, "life-link"));
  }
}

function supplySyncNotice() {
  const notice = el("div", "supply-sync");
  notice.setAttribute("role", "status");
  updateSupplySync(notice);
  return notice;
}

async function loadCloudSdk() {
  if (window.OSS) return;
  await new Promise((resolve, reject) => {
    const script = el("script");
    script.src = "https://cdn.jsdelivr.net/npm/ali-oss@6.23.0/dist/aliyun-oss-sdk.min.js";
    script.integrity = "sha384-wkcXnNQLFkOtrDi6JOFLswEPpuqr+znte252ydJZTaSay9CxGZtK3fMAoMgyeKcO";
    script.crossOrigin = "anonymous";
    script.onload = resolve;
    script.onerror = () => {
      script.remove();
      reject(Object.assign(new Error("同步组件未加载，请检查网络连接。"), { transient: true }));
    };
    document.head.append(script);
  });
}

async function cloudClient(session) {
  if (!activeLogin(session)) throw new Error("请重新登录。");
  if (session.client && session.expires > Date.now() + 60000) return session.client;
  if (!session.connecting) {
    session.connecting = requestCloudClient(session).finally(() => { session.connecting = null; });
  }
  return session.connecting;
}

async function requestCloudClient(session) {
  await loadCloudSdk();
  let auth;
  try {
    auth = await authRequest("storage", { token: session.token, generation: session.generation ?? 2 });
  } catch (error) {
    if (session === cloudSession && error.status === 401) await expireLogin();
    throw error;
  }
  if (!activeLogin(session)) throw new Error("登录已过期。");
  session.expires = Date.parse(auth.Expiration);
  session.client = makeCloudClient(auth);
  return session.client;
}

function makeCloudClient(auth) {
  if (!auth.SecurityToken || !auth.AccessKeyId || !auth.AccessKeySecret || !Date.parse(auth.Expiration)) {
    throw new Error("签发服务返回的临时凭证不完整。");
  }
  return new window.OSS({
    region: "oss-cn-beijing", bucket: "super-auto", secure: true, authorizationV4: true,
    accessKeyId: auth.AccessKeyId, accessKeySecret: auth.AccessKeySecret, stsToken: auth.SecurityToken,
  });
}

async function cloudEncrypt(key, path, data) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const sealed = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: encoder.encode(path) }, key, data);
  return new Blob([iv, sealed], { type: "application/octet-stream" });
}

async function cloudDecrypt(key, path, bytes) {
  try {
    return await crypto.subtle.decrypt({
      name: "AES-GCM", iv: bytes.slice(0, 12), additionalData: encoder.encode(path),
    }, key, bytes.slice(12));
  } catch {
    throw new Error("无法读取加密资料，请检查云端文件是否完整。");
  }
}

async function cloudDigest(data) {
  const hash = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(hash), (n) => n.toString(16).padStart(2, "0")).join("");
}

async function cloudSnapshots(session) {
  const client = await cloudClient(session);
  const query = { prefix: cloudRoot(session) + "devices/" };
  const snapshots = [];
  do {
    const page = await client.list(query);
    for (const object of page.objects || []) {
      if (!object.name.endsWith(".bin")) continue;
      let cached = session.cache.get(object.name);
      if (!cached || !object.etag || cached.etag !== object.etag) {
        const bytes = (await client.get(object.name)).content;
        const data = await cloudDecrypt(session.key, object.name, bytes);
        const snapshot = JSON.parse(new TextDecoder().decode(data));
        if (snapshot.format !== storageKey) throw new Error("云端快照版本不兼容。");
        validate(snapshot.projects);
        cached = { etag: object.etag, snapshot };
        session.cache.set(object.name, cached);
      }
      snapshots.push(cached.snapshot);
    }
    query.marker = page.isTruncated ? page.nextMarker : null;
  } while (query.marker);
  return snapshots;
}

async function localSnapshot(files) {
  const items = [];
  for (const entry of await readRecords()) {
    const attachments = [];
    for (const file of entry.files || []) {
      const digest = await cloudDigest(await file.arrayBuffer());
      files.set(digest, file);
      attachments.push({ digest, name: file.name, type: file.type, lastModified: file.lastModified });
    }
    items.push({ ...entry, files: attachments });
  }
  return { format: storageKey, projects: readProjects(), records: items };
}

async function cloudFiles(session, entries, files) {
  // Validate with the same rules and attachment counts used for backup imports.
  const decoded = decodeRecords(entries.map((entry) => ({
    ...entry, files: entry.files.map((file) => ({ ...file, data: "data:;base64," })),
  })));
  for (const [index, entry] of entries.entries()) {
    const restored = [];
    for (const file of entry.files) {
      if (!/^[a-f0-9]{64}$/.test(file.digest)) throw new Error("附件标识错误。");
      if (!files.has(file.digest)) {
        const path = cloudRoot(session) + "files/" + file.digest;
        const bytes = (await (await cloudClient(session)).get(path)).content;
        const data = await cloudDecrypt(session.key, path, bytes);
        if (await cloudDigest(data) !== file.digest) throw new Error("附件校验失败。");
        files.set(file.digest, new Blob([data]));
      }
      restored.push(new File([files.get(file.digest)], file.name, { type: file.type, lastModified: file.lastModified }));
    }
    decoded[index].files = restored;
  }
  return decoded;
}


// Resolve an offline fork by timestamp. Preserve an unrecorded losing version as history.
async function mergeSnapshots(snapshots) {
  const projects = new Map();
  const records = new Map();
  const prior = [];
  const revisions = new Set();
  for (const snapshot of snapshots) {
    for (const item of [...snapshot.projects, ...snapshot.records]) {
      const map = item.kind ? records : projects;
      if (item.kind === "revision") revisions.add(item.revisionOf + ":" + item.snapshot.updated);
      const current = map.get(item.id);
      if (!current) {
        map.set(item.id, item);
        continue;
      }
      if (JSON.stringify(current) === JSON.stringify(item)) continue;
      const tie = current.updated === item.updated;
      let [winner, other] = (tie ? JSON.stringify(current) > JSON.stringify(item) : current.updated > item.updated)
        ? [current, item] : [item, current];
      if (tie) winner = { ...winner, updated: winner.updated + 1 };
      if (!item.kind) {
        const history = [...(winner.history || [])];
        const { history: previous = [], ...version } = other;
        for (const entry of [...previous, version]) {
          if (!history.some((r) => r.updated === entry.updated)) history.push(entry);
        }
        if (history.length !== (winner.history || []).length) winner = { ...winner, history, updated: winner.updated + 1 };
      } else if (item.kind !== "revision") prior.push(other);
      map.set(item.id, winner);
    }
  }
  for (const item of prior) {
    const key = item.id + ":" + item.updated;
    if (revisions.has(key)) continue;
    const { files, plainPassword, secret, ...snapshot } = item;
    const id = "cloud-history:" + await cloudDigest(encoder.encode(JSON.stringify(item)));
    records.set(id, { id, kind: "revision", revisionOf: item.id, group: item.group, day: item.day,
      updated: item.updated, projectId: item.projectId, snapshot, files });
    revisions.add(key);
  }
  return { format: storageKey, projects: validate([...projects.values()]), records: [...records.values()] };
}

function cloudEditing() {
  return Boolean($("dialog[open]") || reportDirty || document.activeElement?.matches("input, textarea, select, [contenteditable=true]"));
}

async function syncSnapshots(session) {
  const remote = await cloudSnapshots(session);
  const files = new Map();
  const local = await localSnapshot(files);
  const merged = await mergeSnapshots([local, ...remote]);
  const current = new Map(local.records.map((item) => [item.id, item.updated]));
  const changed = merged.records.filter((r) => current.get(r.id) !== r.updated);
  const projectsChanged = JSON.stringify(local.projects) !== JSON.stringify(merged.projects);
  if (session !== cloudSession) return;
  if (changed.length || projectsChanged) {
    if (cloudEditing()) {
      cloudPending = true;
      return;
    }
    const entries = await cloudFiles(session, changed, files);
    if (session !== cloudSession) return;
    if (cloudEditing()) {
      cloudPending = true;
      return;
    }
    const existing = JSON.stringify(local.projects);
    if (projectsChanged && !await save((list) => {
      if (JSON.stringify(list) !== existing) throw new Error("同步期间项目已修改，请重试。");
      return merged.projects;
    }, $("#cloud-status") || $("#notice"))) throw new Error("项目有新修改或空间不足，请重试。");
    await mergeRecords(entries);
    reportKey = "";
    showSection();
  }
  const uploaded = new Set(remote.flatMap((snapshot) =>
    snapshot.records.flatMap((item) => item.files.map((file) => file.digest))));
  const serialized = encoder.encode(JSON.stringify(merged));
  const digest = await cloudDigest(serialized);
  if (session.last === digest) return;
  for (const [hash, file] of files) {
    if (uploaded.has(hash)) continue;
    const path = cloudRoot(session) + "files/" + hash;
    const data = await cloudEncrypt(session.key, path, await file.arrayBuffer());
    if (session !== cloudSession) return;
    await (await cloudClient(session)).put(path, data);
  }
  const path = cloudRoot(session) + "devices/" + session.id + ".bin";
  const sealed = await cloudEncrypt(session.key, path, serialized);
  if (session !== cloudSession) return;
  await (await cloudClient(session)).put(path, sealed);
  session.last = digest;
}

async function syncCloud() {
  if (migrationBusy || demo || localPreview || !cloudSession || !ready) return;
  if (cloudBusy) {
    cloudPending = true;
    return;
  }
  clearTimeout(cloudTimer);
  cloudBusy = true;
  cloudPending = false;
  const session = cloudSession;
  setCloudStatus("正在同步…");
  try {
    const sync = async () => {
      await syncSnapshots(session);
      if (typeof packRequest !== "undefined" && packRequest && !cloudPending && activeLogin(session)) {
        if (await applyPackRequest(session) && activeLogin(session)) await syncSnapshots(session);
      }
    };
    if (navigator.locks) await navigator.locks.request(storageKey + ".cloud", sync);
    else await sync();
    if (session === cloudSession) {
      session.syncFailures = 0;
      setCloudStatus(cloudPending ? "有更新待合并" : "已同步 · " + new Date().toLocaleTimeString());
    }
  } catch (error) {
    if (session === cloudSession) {
      session.client = null;
      const retry = transientSyncError(error);
      setCloudStatus("同步暂停 · " + cloudError(error) + (retry ? " 页面保持打开时会自动重试。" : ""));
      // Reconnect even if the network never sent an "online" event. Do not
      // repeat authentication, validation or permissions failures.
      if (retry && !cloudPending) {
        session.syncFailures = Math.min((session.syncFailures || 0) + 1, 6);
        clearTimeout(cloudTimer);
        cloudTimer = setTimeout(() => {
          if (!document.hidden && activeLogin(session)) syncCloud();
        }, Math.min(300000, 10000 * 2 ** (session.syncFailures - 1)));
      }
      if (typeof packRequest !== "undefined" && packRequest && group === "personal" && section === "packing") renderPacking();
    }
  } finally {
    cloudBusy = false;
    if (cloudPending) scheduleCloudSync();
  }
}

function transientSyncError(error) {
  if (error.status && error.status > 0) return [408, 429, 500, 502, 503, 504].includes(error.status);
  return Boolean(error.transient || error.name === "TimeoutError" || error.code === "RequestTimeout" ||
    error.status === 0 || error.status === -1 || (error instanceof TypeError && /fetch|network|load failed/i.test(error.message)));
}

function cloudError(error) {
  if (error.transient) return error.message;
  if (transientSyncError(error)) return error.status > 0 ? "同步服务暂不可用。" : "暂时无法连接同步服务。";
  if (error.code === "PublicEndpointForbidden") return "当前账号需要绑定 OSS 自定义域名。";
  if (error.code || error.status || error instanceof TypeError || error instanceof SyntaxError || error.name === "TimeoutError") {
    return "请检查网络、签发地址、跨域和目录权限，再点立即同步。";
  }
  return error.message;
}

function scheduleCloudSync() {
  if (!cloudSession || demo) return;
  clearTimeout(cloudTimer);
  cloudTimer = setTimeout(() => {
    if (cloudPending && cloudEditing()) scheduleCloudSync();
    else syncCloud();
  }, 2500);
}

function cloudPanel() {
  if (localPreview && cloudSession) return box("本机体验", el("p", "", "数据只保存在当前浏览器，不同步到云端。"),
    button("退出登录", signOut, "link-button"));
  if (location.protocol !== "https:") {
    const link = el("a", "link-button", "打开在线版");
    link.href = "https://icey1233.github.io/AIAssistant/projects/#settings";
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    return box("设备同步", el("p", "", "请在在线版登录并同步资料。"), link);
  }
  const status = el("p", "", cloudStatus);
  status.id = "cloud-status";
  status.setAttribute("role", "status");
  const panel = box("设备同步", status);
  if (cloudSession) {
    panel.append(el("small", "", "登录有效至 " + new Date(cloudSession.until).toLocaleString("zh-CN")),
      button("立即同步", syncCloud, "link-button"), button("退出登录", signOut));
    if ((cloudSession.generation ?? 2) === 2) panel.append(button("保留数据并重设密码", openMigration));
  }
  return panel;
}
