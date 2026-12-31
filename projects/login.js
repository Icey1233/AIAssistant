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
const loginTarget = new URLSearchParams(location.search).get("next");
// Only named, same-site destinations are accepted. Never forward a login token.
const loginRoutes = new Map([["games", "../games/"], ["upload", "../games/?upload=1"], ["home", "../"]]);
function loginDestination() {
  if (loginTarget === "upload") return "登录后继续上传游戏";
  if (loginTarget === "games") return "登录后返回游戏专区";
  if (loginTarget === "home") return "登录后返回首页";
  return group === "personal" || lifePages.includes(location.hash.slice(1)) ? "生活空间" : "工作空间";
}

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
  document.title = "登录 · 猫死机";
  $("#login-title").textContent = "正在验证登录状态…";
  $("#login-destination").textContent = loginDestination();
  document.documentElement.dataset.destination = loginDestination() === "生活空间" ? "personal" : "company";
  if (loginTarget === "games" || loginTarget === "upload") {
    const back = $(".login-return");
    back.href = "../games/";
    back.lastChild.textContent = "返回游戏专区";
  }
  $("#login-fields").hidden = true;
  $("#try-login").hidden = true;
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
  if (loginRoutes.has(loginTarget)) {
    location.replace(loginRoutes.get(loginTarget));
    return;
  }
  loginDialog.close();
  document.documentElement.classList.remove("login-required");
  if (!ready) {
    startWorkspace();
    return;
  }
  updateNavigation();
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
  if (!session || (reportDirty && !await saveReport())) return;
  try {
    await authRequest("logout", { token: session.token });
  } catch (error) {
    if (error.status !== 401) {
      message($("#notice"), "暂时无法退出，请检查网络后重试。");
      return;
    }
  }
  if (session !== cloudSession) return;
  await directoryHandle(null, sessionSlot);
  localStorage.setItem(storageKey + "." + loginRevision, JSON.stringify(crypto.randomUUID()));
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
  $("#login-title").textContent = start.initial ? "设置小助手密码" : "登录猫死机";
  if (localPreview && start.preview) {
    $("#login-destination").textContent += " · 仅供本机体验，请勿输入真实密码";
    $("#try-login").hidden = false;
    $("#try-login").onclick = () => {
      loginPassword.value = "demo-skills-2026";
      loginForm.requestSubmit(loginButton);
    };
  }
  loginPassword.autocomplete = start.initial ? "new-password" : "current-password";
  loginPassword.placeholder = start.initial ? "设置一个密码，至少 10 位" : "请输入密码";
  loginButton.textContent = start.initial ? "设置并登录" : "登录";
  loginPassword.disabled = loginButton.disabled = $("#try-login").disabled = false;
  ($("#try-login").hidden ? loginPassword : $("#try-login")).focus();
  loginForm.onsubmit = async (event) => {
    event.preventDefault();
    if (loginButton.disabled || loginEpoch !== epoch) return;
    if (localPreview && loginPassword.value !== "demo-skills-2026") {
      message(loginError, "请使用演示账号。");
      return;
    }
    loginButton.disabled = $("#try-login").disabled = true;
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
      localStorage.setItem(storageKey + "." + loginRevision, JSON.stringify(revision));
      useLogin({ id, key, token, until, revision, generation, salt: start.salt });
    } catch (error) {
      if (epoch !== loginEpoch) return;
      message(loginError, error.status ? error.message : "登录未完成，请检查网络和浏览器存储权限。");
      loginPassword.select();
    } finally {
      if (epoch === loginEpoch) loginButton.disabled = $("#try-login").disabled = false;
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
        const { until, generation = 2, scope } = await authRequest("verify", { token });
        if (scope) throw new Error("此会话仅可访问指定服务。");
        if (generation !== (saved.generation ?? 2)) throw new Error("登录版本不一致。");
        if (epoch === loginEpoch) useLogin({ ...saved, token, until });
        return;
      } catch (error) {
        if (error.status !== 401) throw error;
      }
    }
    if (epoch !== loginEpoch) return;
    if (saved) await directoryHandle(null, sessionSlot);
    if (epoch !== loginEpoch) return;
    if (ready) {
      // A confirmed logout ends the document, including open editors, attachment
      // URLs and in-memory private records. Preserve the user's saved browser data.
      location.reload();
      return;
    }
    await showLogin(epoch);
  } catch {
    if (epoch !== loginEpoch) return;
    $("#login-title").textContent = "登录服务暂时不可用";
    $("#login-retry").hidden = false;
    message(loginError, "暂时无法登录，请检查网络和浏览器存储权限。");
  }
}

function initCloudSync() {
  if (!protectedWorkspace) return;
  loginDialog.oncancel = (event) => event.preventDefault();
  if (!localPreview && location.protocol !== "https:") {
    lockAccount();
    $("#login-title").textContent = "请通过 HTTPS 访问";
    return;
  }
  $("#login-retry").onclick = restoreLogin;
  const resume = () => {
    if (document.hidden) return;
    if (cloudSession && !activeLogin(cloudSession)) expireLogin();
    else if (cloudSession) scheduleCloudSync();
    else if (!$("#login-wait").hidden || !$("#login-retry").hidden) restoreLogin();
  };
  document.addEventListener("visibilitychange", resume);
  window.addEventListener("pagehide", event => { if (event.persisted) lockAccount(); });
  window.addEventListener("pageshow", event => event.persisted ? restoreLogin() : resume());
  window.addEventListener("online", resume);
  window.addEventListener("storage", (event) => {
    if (!event.key || event.key === storageKey + "." + loginRevision) restoreLogin();
  });
  restoreLogin();
}
