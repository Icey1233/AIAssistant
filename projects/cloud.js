"use strict";

// Only the encrypted snapshots and content-addressed attachments live in OSS.
// Keep the signing endpoint and browser credentials out of local/remote backups.
const cloudRoot = "aiassistant/v1/";
const cloudEndpoint = "https://aiassistant-sts-velksvyxre.cn-beijing.fcapp.run/";
const cloudSessionKey = "oss-connection";
const cloudDeviceEvent = storageKey + ".connectionChanged";
let cloudSession;
let cloudTimer;
let cloudStatus = "尚未连接";
let cloudBusy = false;
let cloudPending = false;

function setCloudStatus(text) {
  cloudStatus = text;
  if ($("#cloud-status")) $("#cloud-status").textContent = text;
}

async function loadCloudSdk() {
  if (window.OSS) return;
  await new Promise((resolve, reject) => {
    const script = el("script");
    script.src = "https://cdn.jsdelivr.net/npm/ali-oss@6.23.0/dist/aliyun-oss-sdk.min.js";
    script.integrity = "sha384-wkcXnNQLFkOtrDi6JOFLswEPpuqr+znte252ydJZTaSay9CxGZtK3fMAoMgyeKcO";
    script.crossOrigin = "anonymous";
    script.onload = resolve;
    script.onerror = () => reject(new Error("阿里云 SDK 加载失败，请检查网络后重试。"));
    document.head.append(script);
  });
}

async function cloudClient(session) {
  if (session.client && session.expires > Date.now() + 60000) return session.client;
  if (!session.connecting) {
    session.connecting = requestCloudClient(session).finally(() => { session.connecting = null; });
  }
  return session.connecting;
}

async function requestCloudClient(session) {
  await loadCloudSdk();
  const response = await fetch(session.endpoint, {
    method: "POST", credentials: "omit", redirect: "error", cache: "no-store",
    body: session.token, signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) throw new Error("签发失败（" + response.status + "），请检查地址与配对密钥。");
  const auth = await response.json();
  if (!auth.SecurityToken || !auth.AccessKeyId || !auth.AccessKeySecret || !Date.parse(auth.Expiration)) {
    throw new Error("签发服务返回的临时凭证不完整。");
  }
  session.expires = Date.parse(auth.Expiration);
  session.client = new window.OSS({
    region: "oss-cn-beijing", bucket: "super-auto", secure: true, authorizationV4: true,
    accessKeyId: auth.AccessKeyId, accessKeySecret: auth.AccessKeySecret, stsToken: auth.SecurityToken,
  });
  return session.client;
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
    throw new Error("无法解锁云端资料，请检查原来的同步口令或云端文件。");
  }
}

async function unlockCloud(session, phrase) {
  const client = await cloudClient(session);
  const name = cloudRoot + "vault";
  let bytes;
  try {
    bytes = (await client.get(name)).content;
  } catch (error) {
    if (error.code !== "NoSuchKey") throw error;
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const key = await passwordKey(phrase, salt);
    const marker = await cloudEncrypt(key, name, encoder.encode(storageKey));
    try {
      await client.put(name, new Blob([salt, marker], { type: "application/octet-stream" }),
        { headers: { "x-oss-forbid-overwrite": "true" } });
      return key;
    } catch (conflict) {
      if (conflict.status !== 409) throw conflict;
      bytes = (await client.get(name)).content;
    }
  }
  const key = await passwordKey(phrase, bytes.slice(0, 16));
  const marker = await cloudDecrypt(key, name, bytes.slice(16));
  if (new TextDecoder().decode(marker) !== storageKey) throw new Error("同步目录版本不兼容。");
  return key;
}

async function cloudDigest(data) {
  const hash = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(hash), (n) => n.toString(16).padStart(2, "0")).join("");
}

async function cloudSnapshots(session) {
  const client = await cloudClient(session);
  const query = { prefix: cloudRoot + "devices/" };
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
        const path = cloudRoot + "files/" + file.digest;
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
    const path = cloudRoot + "files/" + hash;
    const data = await cloudEncrypt(session.key, path, await file.arrayBuffer());
    if (session !== cloudSession) return;
    await (await cloudClient(session)).put(path, data);
  }
  const path = cloudRoot + "devices/" + session.id + ".bin";
  const sealed = await cloudEncrypt(session.key, path, serialized);
  if (session !== cloudSession) return;
  await (await cloudClient(session)).put(path, sealed);
  session.last = digest;
}

async function syncCloud() {
  if (demo || !cloudSession || !ready) return;
  if (cloudBusy) {
    cloudPending = true;
    return;
  }
  cloudBusy = true;
  cloudPending = false;
  const session = cloudSession;
  setCloudStatus("正在同步…");
  try {
    if (navigator.locks) await navigator.locks.request(storageKey + ".cloud", () => syncSnapshots(session));
    else await syncSnapshots(session);
    if (session === cloudSession) setCloudStatus(cloudPending ? "有更新待合并" : "已同步 · " + new Date().toLocaleTimeString());
  } catch (error) {
    if (session === cloudSession) {
      session.client = null;
      setCloudStatus("同步暂停 · " + cloudError(error));
    }
  } finally {
    cloudBusy = false;
    if (cloudPending) scheduleCloudSync();
  }
}

function cloudError(error) {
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

async function restoreCloudDevice() {
  const revision = preference("connectionChanged", "");
  try {
    const saved = await directoryHandle(undefined, cloudSessionKey);
    if (!saved || cloudSession) return;
    const bytes = await cloudDecrypt(saved.key, saved.endpoint, await saved.sealed.arrayBuffer());
    if (cloudSession || revision !== preference("connectionChanged", "")) return;
    cloudSession = { ...saved, trusted: true, token: new TextDecoder().decode(bytes), cache: new Map() };
    if (recordDialog.open && $("#pairing-file")) recordDialog.close();
    resetMail();
    if (section === "settings") preferences();
    await syncCloud();
  } catch {
    setCloudStatus("请重新连接此设备。");
  }
}

function initCloudSync() {
  if (demo || location.protocol !== "https:") return;
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) scheduleCloudSync();
  });
  window.addEventListener("online", scheduleCloudSync);
  window.addEventListener("storage", (event) => {
    if (event.key !== cloudDeviceEvent) return;
    clearCloudDevice();
    restoreCloudDevice();
  });
  return restoreCloudDevice();
}

function clearCloudDevice() {
  cloudSession = null;
  clearTimeout(cloudTimer);
  resetMail();
  setCloudStatus("尚未连接");
  if (section === "settings") preferences();
}

async function rememberCloudDevice(session) {
  const { endpoint, id, key, token } = session;
  const sealed = await cloudEncrypt(key, endpoint, encoder.encode(token));
  await directoryHandle({ endpoint, id, key, sealed }, cloudSessionKey);
  session.trusted = true;
  remember("connectionChanged", crypto.randomUUID());
}

function configureCloud() {
  const rememberLabel = "连接并记住此设备";
  beginDialog("连接我的小助手", rememberLabel, async (data) => {
    if (cloudSession) return;
    const url = new URL(data.endpoint);
    if (url.protocol !== "https:" || url.username || url.password || url.hash || url.search) throw new Error("填写有效的 HTTPS 函数地址。");
    let token = data.token?.trim();
    if (!file.disabled) {
      const selected = file.files[0];
      if (!selected || selected.size > 128) throw new Error("请选择小助手的「配对密钥.txt」。");
      token = (await selected.text()).trim();
    }
    if (!/^[A-Za-z0-9_-]{43}$/.test(token)) throw new Error("请检查小助手的配对文件或密钥。");
    const session = { id: preference("cloudDevice", crypto.randomUUID()), endpoint: url.href, token, cache: new Map() };
    try {
      session.key = await unlockCloud(session, data.phrase);
      if (!recordDialog.open || !recordFields.contains(phrase)) return false;
      if (!data.temporary) await rememberCloudDevice(session);
    } catch (error) {
      throw new Error(cloudError(error));
    }
    remember("cloudDevice", session.id);
    cloudSession = session;
    setCloudStatus("已连接，正在准备同步");
    resetMail();
    if (section === "settings") preferences();
    scheduleCloudSync();
  });
  const file = field("pairing", "选择或拖入「配对密钥.txt」", "file", "", true, true);
  file.id = "pairing-file";
  file.accept = ".txt";
  const token = field("token", "粘贴小助手配对密钥", "password", "", false, true);
  token.autocomplete = "off";
  token.disabled = token.parentElement.hidden = true;
  const mode = button("改用粘贴", () => {
    file.disabled = file.parentElement.hidden = !file.disabled;
    token.disabled = token.parentElement.hidden = !file.disabled;
    token.required = file.disabled;
    mode.textContent = file.disabled ? "改用文件" : "改用粘贴";
    (file.disabled ? token : file).focus();
  }, "link-button full");
  recordFields.append(mode);
  const phrase = field("phrase", "小助手同步口令", "password", "", true, true);
  phrase.placeholder = "已有资料请填原口令，首次使用请设至少 10 位";
  phrase.autocomplete = "off";
  phrase.minLength = 10;
  recordFields.append(el("small", "full", "记住后，使用此浏览器的人可以打开工作和生活资料、保存的密码及邮箱。"));
  const temporary = field("temporary", "公共电脑，仅本次连接", "checkbox", false, false, true);
  temporary.onchange = () => {
    recordForm.querySelector('[type="submit"]').textContent = temporary.checked ? "仅本次连接" : rememberLabel;
  };
  const advanced = el("details", "full");
  const endpoint = field("endpoint", "签发函数 HTTPS 地址", "url", cloudEndpoint, true, true);
  advanced.append(el("summary", "", "高级设置"), endpoint.parentElement);
  recordFields.append(advanced);
  recordDialog.showModal();
}

function cloudPanel() {
  const status = el("p", "", cloudStatus);
  status.id = "cloud-status";
  status.setAttribute("role", "status");
  const panel = box("设备同步", status);
  if (location.protocol !== "https:") {
    const link = el("a", "link-button", "打开在线版");
    link.href = "https://icey1233.github.io/AIAssistant/projects/#settings";
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    panel.append(el("p", "", "请在在线版连接。首次迁移可在这里导出加密备份，再到在线版导入。"), link);
  } else if (!cloudSession) panel.append(button("连接设备", configureCloud, "link-button"));
  else {
    if (!cloudSession.trusted) panel.append(button("记住这台私人设备", async () => {
      try {
        await rememberCloudDevice(cloudSession);
        if (section === "settings") preferences();
      } catch { setCloudStatus("无法记住设备，请检查浏览器存储权限。"); }
    }, "link-button"));
    panel.append(button("立即同步", syncCloud, "link-button"), button("断开此设备", async () => {
      try {
        if (cloudSession.trusted) {
          await directoryHandle(null, cloudSessionKey);
          remember("connectionChanged", crypto.randomUUID());
        }
        clearCloudDevice();
      } catch { setCloudStatus("无法清除连接，请检查浏览器存储权限。"); }
    }));
  }
  return panel;
}
