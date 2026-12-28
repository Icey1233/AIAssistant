"use strict";

window.SkillAuth = (() => {
  const local = ["127.0.0.1", "localhost"].includes(location.hostname);
  const endpoint = local ? "/api/skills" : "https://aiassistant-sts-velksvyxre.cn-beijing.fcapp.run/";
  const toolSlot = "cloud-login-v2";
  const revisionKey = "AIAssistant.projects.v1.loginRevision";
  const tabSlot = "AIAssistant.skills.session";
  const encoder = new TextEncoder();
  let session, timer, pending;
  let epoch = 0;

  const fail = (status, message) => Object.assign(new Error(message), { status });
  const live = value => Boolean(value && Number.isFinite(value.until) && value.until > Date.now());
  const credentials = ({ token, generation }) => ({ token, generation });
  const emit = name => window.dispatchEvent(new Event(name));

  async function post(action, fields = {}) {
    let response;
    try {
      response = await fetch(endpoint, {
        method: "POST", credentials: "omit", redirect: "error", cache: "no-store",
        body: JSON.stringify({ ...fields, action }), signal: AbortSignal.timeout(22000),
      });
      if (response.ok) return await response.json();
    } catch {
      throw fail(0, "无法连接 Skill 服务，请检查网络后重试。");
    }
    const messages = {
      400: action === "skills-save" ? "请检查名称、分类、版本和正文是否完整。" : "当前服务无法处理 Skill 请求。",
      401: action === "login" ? "密码不正确，请重新输入。" : "登录已失效，请重新登录。",
      403: "无访问权限，请确认已设置共享密码。",
      404: "该 Skill 不存在或需要登录后查看。",
      409: action === "skills-save" ? "目录已更新，请刷新后重新编辑。" : "登录版本已变更，请重新登录。",
      413: "文件过大。单个 Markdown 最大 1 MiB，完整包解压后最大 3 MiB。",
      429: "尝试次数过多，请稍后再试。",
    };
    throw fail(response.status, messages[response.status] || "Skill 服务暂时不可用，请稍后重试。");
  }

  // Direct Skill sign-ins never write a tool token or key.
  function readToolLogin() {
    return new Promise((resolve, reject) => {
      const open = indexedDB.open("AIAssistant.directory", 1);
      open.onupgradeneeded = () => open.transaction.abort(); // The tool initializes its own database.
      open.onerror = () => reject(open.error);
      open.onblocked = () => resolve(null);
      open.onsuccess = () => {
        const db = open.result;
        try {
          const read = db.transaction("settings", "readonly").objectStore("settings").get(toolSlot);
          read.onsuccess = () => resolve(read.result);
          read.onerror = () => reject(read.error);
        } catch (error) { reject(error); }
        finally { db.close(); }
      };
    });
  }

  async function savedSession() {
    // A revoked tool login can still be in IndexedDB until the tool reopens.
    // Prefer an explicit Skill login made afterwards in this tab.
    try {
      const tab = JSON.parse(sessionStorage.getItem(tabSlot));
      if (live(tab)) return { ...credentials(tab), shared: false };
    } catch { /* Guest access works with browser storage disabled. */ }
    if (!local) {
      try {
        const saved = await readToolLogin();
        if (live(saved)) {
          const bytes = saved.sealed instanceof Blob ? await saved.sealed.arrayBuffer() : saved.sealed;
          const data = await crypto.subtle.decrypt({
            name: "AES-GCM", iv: bytes.slice(0, 12), additionalData: encoder.encode(toolSlot),
          }, saved.key, bytes.slice(12));
          return { token: new TextDecoder().decode(data), generation: saved.generation ?? 2, shared: true };
        }
      } catch { /* A visitor may have no tool database or browser storage. */ }
    }
    return null;
  }

  function clear(notify, forget = true) {
    epoch++;
    clearTimeout(timer);
    pending = session = null;
    if (forget) {
      try { sessionStorage.removeItem(tabSlot); } catch { /* Memory-only session. */ }
    }
    if (notify) emit("skill-lock");
  }

  function accept(next) {
    if (!live(next) || !next.token) throw fail(401, "登录已过期，请重新登录。");
    clear(false);
    session = next;
    if (!next.shared) {
      try { sessionStorage.setItem(tabSlot, JSON.stringify(next)); } catch { /* Keep only in memory. */ }
    }
    timer = setTimeout(() => clear(true), next.until - Date.now());
  }

  async function verifySaved(run) {
    const saved = await savedSession();
    if (!saved || run !== epoch) return false;
    try {
      const checked = await post("verify", { ...credentials(saved), scope: "skills" });
      if (run !== epoch) return false;
      if ((checked.generation ?? 2) !== saved.generation || (!saved.shared && checked.scope !== "skills")) {
        throw fail(401, "请重新登录。");
      }
      accept({ ...saved, until: checked.until });
      return true;
    } catch (error) {
      if (run !== epoch) return false;
      if (error.status !== 401) throw error;
      clear(false);
      return false;
    }
  }

  function restore() {
    if (live(session)) return Promise.resolve(true);
    if (!pending) {
      const run = epoch;
      pending = verifySaved(run).finally(() => { if (run === epoch) pending = null; });
    }
    return pending;
  }

  async function login(password) {
    if (live(session)) return;
    if (session) clear(true);
    if (local && password !== "demo-skills-2026") throw fail(401, "本地预览仅支持演示密码，请勿使用真实密码。");
    const run = ++epoch;
    pending = null;
    const { salt, generation = 2, initial } = await post("start", { scope: "skills" });
    if (initial || !salt) throw fail(403, "请先完成共享密码设置。");
    const base = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
    const bits = await crypto.subtle.deriveBits({
      name: "PBKDF2", salt: encoder.encode("login:" + salt), iterations: 600000, hash: "SHA-256",
    }, base, 256);
    const digest = await crypto.subtle.digest("SHA-256", bits);
    const proof = Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, "0")).join("");
    if (run !== epoch) throw fail(401, "登录状态已变更。");
    const result = await post("login", { scope: "skills", salt, proof, generation });
    if (run !== epoch || result.scope !== "skills" || (result.generation ?? 2) !== generation) {
      if (result.token) await post("logout", credentials(result));
      throw fail(401, "登录状态或服务版本已变更，请刷新页面。");
    }
    accept({ token: result.token, generation, until: result.until, shared: false });
  }

  async function logout() {
    const current = session;
    if (current) {
      try { await post("logout", credentials(current)); }
      catch (error) { if (error.status !== 401) throw error; }
    }
    if (current !== session) return;
    clear(false);
    if (current?.shared) {
      // Let the tool verify and remove its own revoked session on the other tabs.
      try { localStorage.setItem(revisionKey, JSON.stringify(crypto.randomUUID())); } catch { /* Already revoked. */ }
    }
  }

  async function request(action, payload = {}) {
    if (!["skills-list", "skills-read", "skills-save"].includes(action)) throw fail(400, "不支持的 Skill 操作。");
    if (session && !live(session)) clear(true);
    const run = epoch;
    const fields = { ...payload };
    delete fields.token;
    delete fields.generation;
    if (session) Object.assign(fields, credentials(session));
    try {
      const result = await post(action, fields);
      if (run !== epoch || (session && !live(session))) throw fail(401, "登录状态已变更。");
      return result;
    } catch (error) {
      if (run === epoch && session && error.status === 401) clear(true);
      throw error;
    }
  }

  async function sync() {
    try { if (await restore()) emit("skill-refresh"); }
    catch { /* Remain signed out when verification is unavailable. */ }
  }
  window.addEventListener("storage", event => {
    if (!local && (event.key === revisionKey || event.key === null)) {
      clear(true);
      sync();
    }
  });
  window.addEventListener("pagehide", event => {
    if (event.persisted) clear(true, false);
  });
  window.addEventListener("pageshow", event => { if (event.persisted) sync(); });
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && session && !live(session)) clear(true);
  });
  return Object.freeze({
    restore, login, logout, request,
    get active() { return live(session); },
    get shared() { return live(session) && session.shared; },
  });
})();
