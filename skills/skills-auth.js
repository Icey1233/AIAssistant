"use strict";

const skillAuthEndpoint = "https://aiassistant-sts-velksvyxre.cn-beijing.fcapp.run/";
const skillSessionSlot = "cloud-login-v2";
const skillSessionRevision = "loginRevision";
const skillEncoder = new TextEncoder();
const skillTextDecoder = new TextDecoder();
let skillSession = null;
let skillLoginPromise = null;
let skillRestorePromise = null;

function skillDigest(data) {
  return crypto.subtle.digest("SHA-256", data).then((hash) =>
    Array.from(new Uint8Array(hash), (n) => n.toString(16).padStart(2, "0")).join(""));
}

async function skillPasswordKey(phrase, salt) {
  const base = await crypto.subtle.importKey("raw", skillEncoder.encode(phrase), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", salt, iterations: 600000, hash: "SHA-256" }, base,
    { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

function skillDbValue(value, name) {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("AIAssistant.directory", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("settings");
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction("settings", value === undefined ? "readonly" : "readwrite");
      const store = tx.objectStore("settings");
      const result = value === undefined ? store.get(name) : value ? store.put(value, name) : store.delete(name);
      if (value === undefined) result.onsuccess = () => { resolve(result.result); db.close(); };
      else { tx.oncomplete = () => { resolve(); db.close(); }; tx.onabort = () => { reject(tx.error); db.close(); }; }
    };
  });
}

async function skillRequest(action, payload = {}) {
  const response = await fetch(skillAuthEndpoint, {
    method: "POST", credentials: "omit", redirect: "error", cache: "no-store",
    body: JSON.stringify({ action, ...payload }), signal: AbortSignal.timeout(22000),
  });
  if (response.ok) return response.json();
  const messages = { 401: "登录已过期或密码不正确，请重新登录。", 403: "请先在工具中完成首次设置。", 404: "这个 Skill 还没有上传。", 409: "登录版本已更新，请重新登录后再试。", 413: "这个 Skill 超过 1 MiB 限制，请拆分后上传。", 429: "尝试次数过多，请稍后再试。" };
  const error = new Error(messages[response.status] || "登录服务暂时不可用，请稍后重试。");
  error.status = response.status;
  throw error;
}

async function skillUseSession(saved, token, until) {
  if (!(until > Date.now())) throw new Error("登录已过期，请重新登录。");
  skillSession = { ...saved, token, until };
  document.querySelector("#access-state").textContent = "已登录 · 可访问私密 Skill";
  return skillSession;
}

async function skillRestoreSession() {
  if (skillRestorePromise) return skillRestorePromise;
  skillRestorePromise = (async () => { try {
    const saved = await skillDbValue(undefined, skillSessionSlot);
    if (!saved || !(saved.until > Date.now()) || !saved.key || !saved.sealed) return null;
    const sealed = saved.sealed instanceof Blob ? new Uint8Array(await saved.sealed.arrayBuffer()) : new Uint8Array(saved.sealed);
    const bytes = await crypto.subtle.decrypt({ name: "AES-GCM", iv: sealed.slice(0, 12),
      additionalData: skillEncoder.encode(skillSessionSlot) }, saved.key, sealed.slice(12));
    const token = skillTextDecoder.decode(bytes);
    const result = await skillRequest("verify", { token, generation: saved.generation ?? 2 });
    if ((result.generation ?? 2) !== (saved.generation ?? 2)) return null;
    return skillUseSession(saved, token, result.until);
  } catch { return null; } })();
  try { return await skillRestorePromise; } finally { skillRestorePromise = null; }
}

async function skillFirstDevice() {
  const slot = "initial-browser-v2";
  const existing = await skillDbValue(undefined, slot);
  if (existing) return existing;
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const device = btoa(String.fromCharCode(...bytes)).replaceAll("/", "_").replaceAll("+", "-").replace(/=+$/, "");
  await skillDbValue(device, slot);
  return device;
}

async function skillDoLogin(password) {
  const device = await skillFirstDevice();
  const start = await skillRequest("start", { device });
  const generation = start.generation ?? 2;
  const base = await crypto.subtle.importKey("raw", skillEncoder.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", salt: skillEncoder.encode("login:" + start.salt), iterations: 600000, hash: "SHA-256" }, base, 256);
  const proof = await skillDigest(bits);
  const key = await skillPasswordKey(password, skillEncoder.encode("data:" + start.salt));
  const result = await skillRequest("login", { device, salt: start.salt, proof, generation });
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: skillEncoder.encode(skillSessionSlot) }, key, skillEncoder.encode(result.token)));
  const stored = new Uint8Array(iv.length + cipher.length);
  stored.set(iv); stored.set(cipher, iv.length);
  const saved = { id: crypto.randomUUID(), key, until: result.until, sealed: new Blob([stored], { type: "application/octet-stream" }), revision: crypto.randomUUID(), generation, salt: start.salt };
  await skillDbValue(saved, skillSessionSlot);
  localStorage.setItem("AIAssistant.projects.v1." + skillSessionRevision, JSON.stringify(saved.revision));
  return skillUseSession(saved, result.token, result.until);
}

function skillShowLogin() {
  if (skillLoginPromise) return skillLoginPromise;
  const dialog = document.querySelector("#skill-login");
  const form = document.querySelector("#skill-login-form");
  const input = document.querySelector("#skill-login-password");
  const error = document.querySelector("#skill-login-error");
  skillLoginPromise = new Promise((resolve, reject) => {
    const finish = (callback, value) => { skillLoginPromise = null; form.onsubmit = null; dialog.oncancel = null; callback(value); };
    form.onsubmit = async (event) => {
      event.preventDefault();
      error.hidden = true;
      try { await skillDoLogin(input.value); dialog.close(); finish(resolve, skillSession); }
      catch (failure) { error.textContent = failure.message; error.hidden = false; input.select(); }
    };
    document.querySelector("#close-login").onclick = () => { dialog.close(); finish(reject, new Error("已取消登录。")); };
    dialog.oncancel = (event) => { event.preventDefault(); dialog.close(); finish(reject, new Error("已取消登录。")); };
    input.value = "";
    dialog.showModal();
    input.focus();
  });
  return skillLoginPromise;
}

async function skillEnsureLogin() {
  if (skillSession && skillSession.until > Date.now()) return skillSession;
  if (await skillRestoreSession()) return skillSession;
  return skillShowLogin();
}

async function skillPrivateRequest(id, format = "content", meta = {}) {
  let session = await skillEnsureLogin();
  try { return await skillRequest("skill", { token: session.token, generation: session.generation ?? 2, id, format, ...meta }); }
  catch (error) {
    if (error.status !== 401) throw error;
    skillSession = null;
    session = await skillShowLogin();
    return skillRequest("skill", { token: session.token, generation: session.generation ?? 2, id, format, ...meta });
  }
}

window.addEventListener("storage", (event) => {
  if (event.key !== "AIAssistant.projects.v1." + skillSessionRevision) return;
  skillSession = null;
  document.querySelector("#access-state").textContent = "请重新登录后访问私密 Skill";
});

window.SkillAuth = { restore: skillRestoreSession, privateRequest: skillPrivateRequest };
