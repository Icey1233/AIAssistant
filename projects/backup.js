"use strict";

const backupError = backups.querySelector('[role="alert"]');
const backupInfo = el("p");
const passLabel = el("label", "stack", "备份口令（导出时留空为明文，导入加密文件时填写）");
const passphrase = el("input");
passphrase.type = "password";
passphrase.autocomplete = "new-password";
passLabel.append(passphrase);
backupError.before(backupInfo, passLabel);
let folder;
let autoTimer;
let autoPhrase = "";
let secureBackup = false;
let profile = "";
const resume = button("恢复自动备份", async () => {
  if (secureBackup && !passphrase.value) return message(backupError, "请先输入自动备份口令。");
  try {
    if (await folder.requestPermission({ mode: "readwrite" }) !== "granted") throw new Error("请允许浏览器写入所选目录。");
    autoPhrase = secureBackup ? passphrase.value : "";
    await autoBackup();
    message(backupError, autoStatus);
  } catch (error) { message(backupError, error.message); }
}, "link-button");
backupInfo.after(resume);
let backupBusy = false;
let autoStatus = "";

function downloadFile(file, name) {
  const link = el("a");
  link.href = URL.createObjectURL(file);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 5000);
}
function lastBackup() {
  const last = preference("lastBackup", 0);
  return last ? new Date(last).toLocaleString() : "暂无备份";
}
function showBackupStatus() {
  const bytes = allRecords.reduce((sum, r) => sum + (r.files || []).reduce((n, file) => n + file.size, 0), 0);
  resume.hidden = !folder || !autoStatus;
  $("#backup-settings").textContent = folder ? "更换或关闭" : "自动备份";
  const auto = folder ? (secureBackup ? "加密目录 " : "明文目录 ") + folder.name + " · " + (autoStatus || "已开启") : "目录自动备份未开启";
  backupInfo.textContent = "附件含历史 " + fileSize(bytes) + "　最近备份 " + lastBackup() + "　" + auto;
  const note = $("#backup-note");
  const stale = Date.now() - preference("lastBackup", 0) > 7 * dayMs;
  note.hidden = demo || (!autoStatus && (!stale || !projectStore.length && !allRecords.length));
  note.replaceChildren(button(autoStatus || "上次备份已超过 7 天或尚未备份 · 设置备份", () => $("#backup").click()));
}
async function directoryHandle(value, name = "folder") {
  const request = indexedDB.open("AIAssistant.directory", 1);
  request.onupgradeneeded = () => request.result.createObjectStore("settings");
  const db = await requestResult(request);
  try {
    const tx = db.transaction("settings", "readwrite");
    const store = tx.objectStore("settings");
    if (value === undefined) return await requestResult(store.get(name));
    if (value) store.put(value, name);
    else store.delete(name);
    await new Promise((resolve, reject) => {
      tx.oncomplete = resolve;
      tx.onabort = () => reject(tx.error);
    });
  } finally { db.close(); }
}
async function initBackup() {
  try {
    const config = await directoryHandle();
    if (config) {
      ({ folder, secureBackup, profile } = config);
      if (secureBackup) autoStatus = "恢复加密自动备份 · 请输入口令";
      else if ((await folder.queryPermission({ mode: "readwrite" })) !== "granted") autoStatus = "自动备份需要重新授权";
      else if (projectStore.length || allRecords.length) scheduleBackup();
    }
  } catch { autoStatus = "无法读取自动备份目录，请重新选择。"; }
  showBackupStatus();
}
function scheduleBackup() {
  if (demo) return;
  scheduleCloudSync();
  showBackupStatus();
  if (!folder) return;
  clearTimeout(autoTimer);
  autoTimer = setTimeout(autoBackup, 1800);
}
async function backupBlob(phrase) {
  const json = JSON.stringify({ format: storageKey, projects: readProjects(), records: await exportRecords() });
  if (!phrase) return new Blob([json], { type: "application/json" });
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await passwordKey(phrase, salt);
  const cipher = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, encoder.encode(json));
  return new Blob([JSON.stringify({ format: "cat-encrypted-v1", salt: [...salt], iv: [...iv],
    cipher: await asDataUrl(new Blob([cipher])) })], { type: "application/json" });
}
async function readBackup(file) {
  let data = JSON.parse(await file.text());
  if (data.format === "cat-encrypted-v1") {
    if (!passphrase.value) throw new Error("请先填写备份口令，再选择此文件。");
    const key = await passwordKey(passphrase.value, new Uint8Array(data.salt));
    const cipher = Uint8Array.from(atob(data.cipher.split(",")[1]), (s) => s.charCodeAt(0));
    const json = await crypto.subtle.decrypt({ name: "AES-GCM", iv: new Uint8Array(data.iv) }, key, cipher);
    data = JSON.parse(new TextDecoder().decode(json));
  }
  if (data.format !== storageKey) throw new Error("备份格式不兼容。");
  return { incoming: validate(data.projects), items: decodeRecords(data.records || []) };
}
async function autoBackup() {
  if (!folder || demo) return;
  if (backupBusy) return scheduleBackup();
  backupBusy = true;
  const directory = folder;
  try {
    if (secureBackup && !autoPhrase) throw new Error("本次打开需输入口令，继续加密自动备份");
    if (await directory.queryPermission({ mode: "readwrite" }) !== "granted") throw new Error("请重新授权备份目录");
    const blob = await backupBlob(autoPhrase);
    if (folder !== directory) return;
    const config = await directoryHandle();
    if (profile !== config?.profile || secureBackup !== config.secureBackup || !await directory.isSameEntry(config.folder)) {
      throw new Error("目录设置已在其他窗口修改，请刷新页面");
    }
    const filename = "猫死机-自动备份-" + profile + "-" + localDay() + ".json";
    const handle = await directory.getFileHandle(filename, { create: true });
    const stream = await handle.createWritable();
    await stream.write(blob);
    await stream.close();
    remember("lastBackup", Date.now());
    autoStatus = "";
  } catch (error) { autoStatus = "自动备份暂停 · " + error.message; }
  finally {
    backupBusy = false;
    showBackupStatus();
  }
}
$("#backup").onclick = async () => {
  message(backupError);
  showBackupStatus();
  backups.showModal();
  if (navigator.storage?.estimate) {
    const { usage, quota } = await navigator.storage.estimate();
    backupInfo.textContent += "　站点已用 " + fileSize(usage) + " / " + fileSize(quota);
  }
};
backups.onclose = () => { passphrase.value = ""; };
$("#backup-settings").onclick = async () => {
  if (!window.showDirectoryPicker) return message(backupError, "当前浏览器缺少目录写入功能，请用桌面 Chrome 或 Edge 打开，或手动导出。");
  const phrase = passphrase.value;
  if (folder && await ask("已启用目录备份", "当前目录为「" + folder.name + "」。可以关闭，或点取消后重新选择并授权。", "关闭自动备份")) {
    await directoryHandle(null);
    folder = null;
    autoStatus = autoPhrase = "";
    showBackupStatus();
    return;
  }
  if (!await ask("设置自动备份", "网页打开期间，保存后更新当天的 JSON 文件，每天保留一份。" +
    (phrase ? "启用整份加密。每次重开页面需再次填写口令并授权。" : "未填写口令，将以明文备份，包括普通密码与历史。"), "选择备份目录")) return;
  try {
    const handle = await window.showDirectoryPicker({ mode: "readwrite" });
    const id = crypto.randomUUID().slice(0, 8);
    await directoryHandle({ folder: handle, secureBackup: Boolean(phrase), profile: id });
    secureBackup = Boolean(phrase);
    profile = id;
    autoPhrase = phrase;
    folder = handle;
    await autoBackup();
    message(backupError, autoStatus);
  } catch (error) {
    if (error.name !== "AbortError") message(backupError, error.message);
  }
};
$("#export").onclick = async () => {
  try {
    const file = await backupBlob(passphrase.value);
    downloadFile(file, "猫死机-项目备份-" + today + ".json");
    message(backupError);
    if (!folder) remember("lastBackup", Date.now());
    showBackupStatus();
    backups.close();
  } catch (error) { message(backupError, error.message); }
};
$("#import").onclick = () => $("#file").click();
$("#file").onchange = async (event) => {
  const file = event.target.files[0];
  event.target.value = "";
  if (!file) return;
  try {
    const { incoming, items } = await readBackup(file);
    if (!await ask("导入备份？", "包含 " + incoming.length + " 个项目和 " + items.length + " 条记录（含历史）。同一条保留最近版本。", "确认导入")) return;
    function mergeProjects(list) {
      const merged = new Map(list.map((p) => [p.id, p]));
      for (const p of incoming) if (!merged.has(p.id) || merged.get(p.id).updated < p.updated) merged.set(p.id, p);
      return [...merged.values()];
    }
    validate(mergeProjects(readProjects()));
    await mergeRecords(items);
    if (!await save(mergeProjects, backupError)) {
      message(backupError, "记录已合并。请检查项目存储空间后重新导入。");
      return;
    }
    backups.close();
    reset();
    showSection();
  } catch (error) { message(backupError, "请检查文件与备份口令。" + error.message); }
};
