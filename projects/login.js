"use strict";

const loginDialog = $("#account-login");
const loginForm = $("#account-login form");
const loginButton = $("#account-login button[type=submit]");
const loginPassword = $("#login-password");
const loginError = $("#login-error");
const sessionSlot = "cloud-login-v2";
const loginRevision = "loginRevision";
let loginDeadline;
let setupTimer;
let loginEpoch = 0;

async function authRequest(action, payload = {}) {
  const response = await fetch(cloudEndpoint, {
    method: "POST", credentials: "omit", redirect: "error", cache: "no-store",
    body: JSON.stringify({ action, ...payload }), signal: AbortSignal.timeout(22000),
  });
  if (response.ok) return response.json();
  const reason = {
    401: "密码不正确，请重新输入。",
    403: "请先在已确认的浏览器设置密码。",
    409: "密码已经设置，请直接登录。",
    429: "尝试次数过多，稍等一分钟再试。",
  };
  const error = new Error(reason[response.status] || "登录服务暂时不可用，请稍后重试。");
  error.status = response.status;
  throw error;
}

function activeLogin(session) {
  return Boolean(session && session === cloudSession && Date.now() < session.until);
}

function lockAccount() {
  loginEpoch++;
  clearTimeout(loginDeadline);
  clearTimeout(setupTimer);
  clearTimeout(cloudTimer);
  cloudSession = null;
  resetWallet();
  setCloudStatus("尚未登录");
  resetMail();
  document.documentElement.classList.add("login-required");
  if (!loginDialog.open) loginDialog.showModal();
  loginPassword.value = "";
  loginPassword.disabled = loginButton.disabled = true;
  $("#login-wait").hidden = true;
  $("#login-retry").hidden = true;
  message(loginError);
}

function useLogin(session) {
  if (!(session.until > Date.now())) throw new Error("登录已过期，请重新登录。");
  clearTimeout(setupTimer);
  clearTimeout(loginDeadline);
  cloudSession = { ...session, cache: new Map() };
  loginDeadline = setTimeout(expireLogin, session.until - Date.now());
  loginPassword.value = "";
  loginDialog.close();
  document.documentElement.classList.remove("login-required");
  if (section === "settings") preferences();
  if (section === "wallet") renderWallet();
  if (section === "today" && group === "personal") renderLife();
  resetMail();
  syncCloud();
}

async function expireLogin() {
  const session = cloudSession;
  if (!session) return;
  lockAccount();
  // A different tab may already have replaced the expired session.
  const saved = await directoryHandle(undefined, sessionSlot);
  if (saved?.revision === session.revision) await directoryHandle(null, sessionSlot);
  await restoreLogin();
}

async function signOut() {
  const session = cloudSession;
  if (!session) return;
  try {
    await authRequest("logout", { token: session.token });
  } catch (error) {
    if (error.status !== 401) {
      setCloudStatus("暂时无法退出，请检查网络后重试。");
      return;
    }
  }
  if (session !== cloudSession) return;
  await directoryHandle(null, sessionSlot);
  remember(loginRevision, crypto.randomUUID());
  await restoreLogin();
}

// The one-time device approval is bound to a random secret in this browser.
// Only its public fingerprint is displayed during initial setup.
async function firstDevice() {
  const slot = "initial-browser-v2";
  const existing = await directoryHandle(undefined, slot);
  if (existing) return existing;
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const device = btoa(String.fromCharCode(...bytes)).replaceAll("/", "_").replaceAll("+", "-").replace(/=+$/, "");
  await directoryHandle(device, slot);
  return device;
}

async function loginKeys(password, salt) {
  // Independent derivations keep the data encryption key in the browser.
  const base = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({
    name: "PBKDF2", salt: encoder.encode("login:" + salt), iterations: 600000, hash: "SHA-256",
  }, base, 256);
  const proof = await cloudDigest(bits);
  const key = await passwordKey(password, encoder.encode("data:" + salt));
  return { proof, key };
}

async function showLogin(epoch) {
  const device = await firstDevice();
  let start;
  try {
    start = await authRequest("start", { device });
  } catch (error) {
    if (epoch !== loginEpoch) return;
    if (error.status !== 403) throw error;
    $("#login-wait").hidden = false;
    $("#login-fingerprint").textContent = await cloudDigest(encoder.encode(device));
    $("#login-title").textContent = "等待首次设置";
    $("#login-fields").hidden = true;
    setupTimer = setTimeout(() => {
      if (!document.hidden && epoch === loginEpoch) restoreLogin();
    }, 15000);
    return;
  }
  if (epoch !== loginEpoch) return;
  $("#login-wait").hidden = true;
  $("#login-fields").hidden = false;
  $("#login-title").textContent = start.initial ? "设置小助手密码" : "登录小助手";
  loginPassword.autocomplete = start.initial ? "new-password" : "current-password";
  loginPassword.placeholder = start.initial ? "设置一个密码，至少 10 位" : "请输入密码";
  loginButton.textContent = start.initial ? "设置并登录" : "登录";
  loginPassword.disabled = loginButton.disabled = false;
  loginPassword.focus();
  loginForm.onsubmit = async (event) => {
    event.preventDefault();
    if (loginButton.disabled || loginEpoch !== epoch) return;
    loginButton.disabled = true;
    message(loginError);
    try {
      const { proof, key } = await loginKeys(loginPassword.value, start.salt);
      const generation = start.generation ?? 2;
      if (epoch !== loginEpoch) return;
      const { token, until } = await authRequest("login", { device, salt: start.salt, proof, generation });
      if (epoch !== loginEpoch) return;
      const id = preference("cloudDevice", crypto.randomUUID());
      const revision = crypto.randomUUID();
      const sealed = await cloudEncrypt(key, sessionSlot, encoder.encode(token));
      await directoryHandle({ id, key, until, sealed, revision, generation, salt: start.salt }, sessionSlot);
      remember("cloudDevice", id);
      remember(loginRevision, revision);
      useLogin({ id, key, token, until, revision, generation, salt: start.salt });
    } catch (error) {
      if (epoch !== loginEpoch) return;
      message(loginError, error.status ? error.message : "登录未完成，请检查网络和浏览器存储权限。");
      loginPassword.select();
    } finally {
      if (epoch === loginEpoch) loginButton.disabled = false;
    }
  };
}

async function restoreLogin() {
  lockAccount();
  const epoch = loginEpoch;
  try {
    const saved = await directoryHandle(undefined, sessionSlot);
    if (epoch !== loginEpoch) return;
    if (saved && saved.until > Date.now()) {
      const bytes = await cloudDecrypt(saved.key, sessionSlot, await saved.sealed.arrayBuffer());
      const token = new TextDecoder().decode(bytes);
      try {
        const { until, generation = 2 } = await authRequest("verify", { token });
        if (generation !== (saved.generation ?? 2)) throw new Error("登录版本不一致。");
        if (epoch === loginEpoch) useLogin({ ...saved, token, until });
        return;
      } catch (error) {
        if (error.status !== 401) throw error;
      }
    }
    if (epoch !== loginEpoch) return;
    if (saved) await directoryHandle(null, sessionSlot);
    await showLogin(epoch);
  } catch {
    if (epoch !== loginEpoch) return;
    $("#login-retry").hidden = false;
    message(loginError, "暂时无法登录，请检查网络和浏览器存储权限。");
  }
}

function initCloudSync() {
  if (demo || location.protocol !== "https:") return;
  loginDialog.oncancel = (event) => event.preventDefault();
  $("#login-retry").onclick = restoreLogin;
  const resume = () => {
    if (document.hidden) return;
    if (cloudSession && !activeLogin(cloudSession)) expireLogin();
    else if (cloudSession) scheduleCloudSync();
    else if (!$("#login-wait").hidden || !$("#login-retry").hidden) restoreLogin();
  };
  document.addEventListener("visibilitychange", resume);
  window.addEventListener("pageshow", resume);
  window.addEventListener("online", resume);
  window.addEventListener("storage", (event) => {
    if (event.key === storageKey + "." + loginRevision) restoreLogin();
  });
  restoreLogin();
}
