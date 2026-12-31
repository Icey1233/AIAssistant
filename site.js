"use strict";

// Public pages can verify or revoke the workspace login. A Skill-only tab cannot publish games.
window.SiteSession = (() => {
  const local = ["127.0.0.1", "localhost"].includes(location.hostname);
  const endpoint = "https://aiassistant-sts-velksvyxre.cn-beijing.fcapp.run/";
  const key = "cloud-login-v2";
  const revision = "AIAssistant.projects.v1.loginRevision";
  let session, pending, expiry, epoch = 0;

  async function request(action, fields = {}, signal) {
    const api = action.startsWith("games-") ? "/api/games" : "/api/account";
    const response = await fetch(local ? api : endpoint, {
      credentials: "omit", cache: "no-store", redirect: "error", method: "POST",
      body: JSON.stringify({ ...fields, action }), signal: signal || AbortSignal.timeout(45000),
    });
    if (!response.ok) throw Object.assign(new Error("请求未完成"), { status: response.status });
    return response.json();
  }

  function loginStore(removeRevision) {
    return new Promise((resolve, reject) => {
      const open = indexedDB.open("AIAssistant.directory", 1);
      open.onupgradeneeded = () => open.transaction.abort();
      open.onerror = () => reject(open.error);
      open.onblocked = () => resolve(null);
      open.onsuccess = () => {
        const db = open.result;
        try {
          const tx = db.transaction("settings", removeRevision ? "readwrite" : "readonly");
          const store = tx.objectStore("settings");
          const get = store.get(key);
          get.onsuccess = () => {
            if (removeRevision && get.result?.revision === removeRevision) store.delete(key);
          };
          tx.oncomplete = () => resolve(get.result);
          tx.onabort = () => reject(tx.error);
        } catch (error) { reject(error); }
        finally { db.close(); }
      };
    });
  }
  function update(next) {
    clearTimeout(expiry);
    session = next;
    if (session) expiry = setTimeout(reset, Math.max(0, session.until - Date.now()));
    const active = Boolean(session);
    document.documentElement.classList.toggle("signed-in", active);
    for (const link of document.querySelectorAll("[data-login-link]")) link.hidden = active;
    for (const node of document.querySelectorAll("[data-signout]")) node.hidden = !active;
    const access = document.querySelector("[data-access]");
    if (access) access.textContent = active ? "已登录" : "需要登录";
    window.dispatchEvent(new CustomEvent("site-session", { detail: active }));
  }
  function reset() {
    epoch++;
    pending = null;
    update(null);
  }
  async function verify(run) {
    let saved;
    try { saved = await loginStore(); } catch { return null; }
    if (!saved || saved.until <= Date.now() || run !== epoch) return null;
    const bytes = await saved.sealed.arrayBuffer();
    const data = await crypto.subtle.decrypt({
      name: "AES-GCM", iv: bytes.slice(0, 12), additionalData: new TextEncoder().encode(key),
    }, saved.key, bytes.slice(12));
    const token = new TextDecoder().decode(data);
    let checked;
    try { checked = await request("verify", { token }); }
    catch (error) { if (error.status === 401) return null; throw error; }
    const generation = saved.generation ?? 2;
    if (checked.scope || checked.generation !== generation || !(checked.until > Date.now()) || run !== epoch) return null;
    return { token, generation, until: checked.until, revision: saved.revision };
  }
  async function credentials() {
    if (!session || session.until <= Date.now()) {
      const run = epoch;
      pending ||= verify(run).then(value => { if (run === epoch) update(value); })
        .finally(() => { if (run === epoch) pending = null; });
      await pending;
    }
    return session && session.until > Date.now() ? { token: session.token, generation: session.generation } : null;
  }
  function refresh() {
    reset();
    credentials().catch(() => { /* Published pages remain available if login verification is offline. */ });
  }
  const logout = document.querySelector("[data-signout]");
  if (logout) logout.onclick = async () => {
    if (!session) return;
    const current = session;
    logout.disabled = true;
    try {
      try { await request("logout", { token: current.token }); }
      catch (error) { if (error.status !== 401) throw error; }
      reset();
      try { await loginStore(current.revision); }
      finally { localStorage.setItem(revision, JSON.stringify(crypto.randomUUID())); }
      credentials().catch(() => {});
    } catch { window.alert("暂时无法退出，请检查网络后重试。"); }
    finally { logout.disabled = false; }
  };
  window.addEventListener("storage", e => { if (!e.key || e.key === revision) refresh(); });
  window.addEventListener("pageshow", e => { if (e.persisted) refresh(); });
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && session && session.until <= Date.now()) refresh();
  });
  credentials().catch(() => {});
  return Object.freeze({ credentials, request, get active() { return Boolean(session && session.until > Date.now()); } });
})();
