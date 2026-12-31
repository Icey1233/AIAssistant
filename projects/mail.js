"use strict";

const mailEndpoint = "https://aiassisant-mail-ghiitftzee.cn-hongkong.fcapp.run/";
const mailInterval = 10 * 60 * 1000;
const mailProviders = {
  qq: ["QQ 邮箱", "IMAP 授权码", "https://mail.qq.com/"],
  gmail: ["Gmail", "16 位应用专用密码（需开启两步验证）", "https://myaccount.google.com/apppasswords"],
  feishu: ["飞书邮箱", "第三方邮箱客户端专用密码", "https://www.feishu.cn/hc/zh-CN/articles/902478147400"],
};
const mailNames = Object.keys(mailProviders);
const mailRoot = session => cloudRoot(session) + "mail/";
const mailboxes = new Map();
const mailBusy = new Set();
const mailBlocked = new Set();
const mailErrors = new Map();
let mailTimer;
let mailNext = 0;
let mailTab = "all";
let mailFilter = "";
let mailQuery = "";
let mailLimit = 50;

function checkMailSession(session) {
  if (!activeLogin(session)) throw new Error("请重新登录。");
}

async function mailRequest(session, account, params) {
  checkMailSession(session);
  const response = await fetch(mailEndpoint, {
    method: "POST", credentials: "omit", cache: "no-store", redirect: "error",
    signal: AbortSignal.timeout(55000),
    body: JSON.stringify({ ...params, token: session.token, provider: account.provider, address: account.address, password: account.password }),
  });
  checkMailSession(session);
  if (response.status === 401) {
    await expireLogin();
    throw new Error("登录已过期。");
  }
  const data = await response.json();
  if (!response.ok) {
    if (params.action === "sync" && response.status === 422 && data.error?.startsWith("登录失败") &&
        mailboxes.get(account.provider)?.account === account) mailBlocked.add(account.provider);
    throw new Error(data.error || "邮箱请求失败");
  }
  return data;
}

// Separate the encrypted login, lightweight sync timestamp and compressed headers.
// The regular project snapshot, backups and AI search never include mail.
async function mailGet(session, name, compressed = false) {
  const path = mailRoot(session) + name;
  const client = await cloudClient(session);
  try {
    const { content } = await client.get(path);
    const bytes = await cloudDecrypt(session.key, path, content);
    checkMailSession(session);
    if (!compressed) return JSON.parse(new TextDecoder().decode(bytes));
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
    return await new Response(stream).json();
  } catch (error) {
    if (error.code === "NoSuchKey" && !compressed) return null;
    throw error;
  }
}

async function mailPut(session, name, value, compressed = false) {
  const path = mailRoot(session) + name;
  const json = JSON.stringify(value);
  const bytes = compressed
    ? await new Response(new Blob([json]).stream().pipeThrough(new CompressionStream("gzip"))).arrayBuffer()
    : encoder.encode(json);
  const body = await cloudEncrypt(session.key, path, bytes);
  const client = await cloudClient(session);
  checkMailSession(session);
  await client.put(path, body);
}

function mergeMailbox(state, data) {
  const folders = {};
  let more = false;
  for (const [name, change] of Object.entries(data.changes)) {
    const previous = state.folders[name];
    const current = new Set(change.ids);
    const unread = new Set(change.unread);
    const items = new Map();
    if (previous?.validity === change.validity) {
      for (const message of previous.messages) {
        if (current.has(message.uid)) items.set(message.uid, message);
      }
    }
    for (const message of change.messages) items.set(message.uid, message);
    const messages = Array.from(items.values(), (item) => ({ ...item, unread: unread.has(item.uid) }));
    folders[name] = { validity: change.validity, messages };
    more ||= change.more;
  }
  return { ...state, folders, warning: data.warning, more, time: Date.now() };
}

async function saveMailbox(session, state, linking = false) {
  const { id } = state.account;
  const version = await cloudDigest(encoder.encode(JSON.stringify(state.folders)));
  if (version !== state.version) await mailPut(session, id + "/headers", state.folders, true);
  const { time, warning, more } = state;
  await mailPut(session, id + "/status", { version, time, warning, more });
  if (linking) await mailPut(session, state.account.provider, state.account);
  checkMailSession(session);
  mailboxes.set(state.account.provider, { ...state, version });
}

async function syncProvider(session, provider, force) {
  const account = await mailGet(session, provider);
  checkMailSession(session);
  const cached = mailboxes.get(provider);
  if (cached?.account.id !== account?.id) mailBlocked.delete(provider);
  if (mailBlocked.has(provider)) throw new Error("登录失败，请更新专用密码");
  if (!account) {
    mailboxes.delete(provider);
    return;
  }
  const { id } = account;
  const status = await mailGet(session, id + "/status");
  let folders = {};
  if (status) {
    folders = cached?.account.id === id && cached.version === status.version
      ? cached.folders : await mailGet(session, id + "/headers", true);
  }
  checkMailSession(session);
  const state = { ...status, account, folders };
  mailboxes.set(provider, state);
  if (!force && !state.more && state.time > Date.now() - mailInterval) return;
  if (document.hidden || !navigator.onLine) return;

  // Devices reading the same checkpoint compete for one short-lived sync slot.
  const client = await cloudClient(session);
  const slot = mailRoot(session) + id + "/checks/" + (state.time || 0) + "-" + Math.floor(Date.now() / 60000);
  try {
    await client.put(slot, new Blob(["1"]), { headers: { "x-oss-forbid-overwrite": "true" } });
  } catch (error) {
    if (error.status !== 409) throw error;
    throw new Error("另一台设备正在同步");
  }
  if (document.hidden || !navigator.onLine) return;
  const known = {};
  for (const [name, folder] of Object.entries(folders)) {
    known[name] = { validity: folder.validity, ids: folder.messages.map((item) => item.uid) };
  }
  const data = await mailRequest(session, account, { action: "sync", known });
  await saveMailbox(session, mergeMailbox(state, data));
}

function mailError(error) {
  if (error instanceof TypeError || error.name === "TimeoutError" || error.code || error.status) {
    return "无法连接邮件服务或云存储，请检查网络";
  }
  return error.message;
}

async function runMailbox(provider, action) {
  const session = cloudSession;
  if (!session || mailBusy.has(provider)) return;
  mailBusy.add(provider);
  mailErrors.delete(provider);
  paintMail();
  try {
    const execute = () => {
      checkMailSession(session);
      return action(session);
    };
    if (navigator.locks) await navigator.locks.request(mailRoot(session) + provider, execute);
    else await execute();
  } catch (error) {
    if (session === cloudSession) mailErrors.set(provider, mailError(error));
  } finally {
    mailBusy.delete(provider);
    planMail();
    paintMail();
  }
}

function checkMail(force = false, providers = mailNames) {
  if (localPreview || migrationBusy || demo || !cloudSession || document.hidden || !navigator.onLine) return;
  clearTimeout(mailTimer);
  if (force) {
    for (const provider of providers) mailBlocked.delete(provider);
  }
  mailNext = 0;
  return Promise.all(providers.map((provider) =>
    runMailbox(provider, (session) => syncProvider(session, provider, force))));
}

function planMail() {
  clearTimeout(mailTimer);
  if (localPreview || migrationBusy || demo || !cloudSession || document.hidden || !navigator.onLine || mailBusy.size) return;
  const now = Date.now();
  let due = mailNext || now + mailInterval;
  for (const [provider, state] of mailboxes) {
    if (!mailErrors.has(provider)) due = Math.min(due, state.more ? now + 1000 : state.time + mailInterval);
  }
  if ([...mailErrors.keys()].some((provider) => !mailBlocked.has(provider))) {
    const occupied = [...mailErrors.values()].includes("另一台设备正在同步");
    due = Math.min(due, now + (occupied ? 6000 : 60000));
  }
  mailNext = due;
  mailTimer = setTimeout(() => checkMail(), Math.max(0, due - now));
}

function resetMail() {
  mailboxes.clear();
  mailBlocked.clear();
  mailErrors.clear();
  mailNext = Date.now();
  mailQuery = mailFilter = "";
  mailTab = "all";
  if ($("#mail-detail")) drawer.close();
  planMail();
  paintMail();
}

document.addEventListener("visibilitychange", planMail);
window.addEventListener("online", () => {
  mailNext = Date.now();
  planMail();
  paintMail();
});
window.addEventListener("offline", () => { planMail(); paintMail(); });
window.addEventListener("pagehide", () => clearTimeout(mailTimer));
window.addEventListener("pageshow", planMail);

function linkMailbox(provider) {
  const [label, passwordLabel, url] = mailProviders[provider];
  const current = mailboxes.get(provider)?.account;
  beginDialog("连接" + label, "验证并同步", async (data) => {
    if (mailBusy.has(provider)) throw new Error("同步中，请稍后再试");
    const address = data.address.trim();
    const account = { provider, address, id: crypto.randomUUID(),
      password: provider === "gmail" ? data.password.replace(/\s/g, "") : data.password.trim() };
    const session = cloudSession;
    if (!session) throw new Error("请先登录");
    const response = await mailRequest(session, account, { action: "sync" });
    if (!recordDialog.open || !recordFields.contains(password)) return false;
    const updated = mergeMailbox({ account, folders: {} }, response);
    await saveMailbox(session, updated, true);
    mailBlocked.delete(provider);
    mailErrors.delete(provider);
    mailTab = "all";
    mailFilter = "";
    planMail();
    paintMail();
  });
  field("address", "邮箱地址", "email", current?.address, true, true);
  const password = field("password", passwordLabel, "password", "", true, true);
  password.autocomplete = "new-password";
  const help = el("a", "link-button full", "获取" + passwordLabel);
  help.href = url;
  help.target = "_blank";
  help.rel = "noopener noreferrer";
  recordFields.append(help, el("p", "full", "用邮箱专用凭证只读连接。凭证和邮件列表加密保存在北京私有 OSS，登录后可使用。香港函数按需连接邮箱获取正文和附件。"));
  recordDialog.showModal();
}

async function unlinkMailbox(provider) {
  if (!confirm("断开" + mailProviders[provider][0] + "？所有设备将停止同步此邮箱。")) return;
  await runMailbox(provider, async (session) => {
    await mailPut(session, provider, null);
    mailBlocked.delete(provider);
    mailboxes.delete(provider);
    mailFilter = "";
  });
}

async function openMail(item) {
  const { provider, folder, uid, validity } = item;
  const { account } = mailboxes.get(provider);
  const session = cloudSession;
  const request = { action: "detail", folder, uid, validity };
  const panel = el("div", "stack");
  panel.id = "mail-detail";
  const body = el("p", "mail-body", "正在读取正文…");
  const actions = el("div", "row-tools");
  panel.append(el("small", "", mailProviders[provider][0] + " · " + new Date(item.date).toLocaleString()),
    el("span", "", "发件人　" + item.from), el("span", "", "收件人　" + item.to), actions, body);
  showDrawer(item.title, panel);
  try {
    const data = await mailRequest(session, account, request);
    if (!panel.isConnected || !drawer.open) return;
    body.textContent = data.text || "（无文字正文）";
    const seed = { title: item.title, text: data.text, files: [] };
    actions.append(button("转待办", () => { drawer.close(); editTodo(null, seed); }, "link-button"));
    for (const [kind, label] of [["logs", "转日志"], ["feedback", "转反馈"]]) {
      actions.append(button(label, () => { drawer.close(); openEntry(kind, null, seed); }, "link-button"));
    }
    for (const file of data.files) {
      const status = el("small");
      const download = button("下载 " + file.name, async () => {
        download.disabled = true;
        status.textContent = "正在下载…";
        try {
          const result = await mailRequest(session, account, { ...request, part: file.part });
          const bytes = Uint8Array.from(atob(result.content), (char) => char.charCodeAt(0));
          const link = el("a");
          link.download = file.name;
          link.href = URL.createObjectURL(new Blob([bytes], { type: "application/octet-stream" }));
          link.click();
          setTimeout(() => URL.revokeObjectURL(link.href), 30000);
          status.textContent = "";
        } catch (error) {
          status.textContent = mailError(error);
        } finally {
          download.disabled = false;
        }
      }, "link-button");
      panel.append(download, status);
    }
  } catch (error) {
    body.textContent = mailError(error);
  }
}

function mailTime(time) {
  return new Date(time).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" });
}

function paintMail() {
  const link = $(".modules a[href='#inbox']");
  let badge = link?.querySelector(".mail-badge");
  if (link && !badge) {
    badge = el("span", "mail-badge");
    link.append(badge);
  }
  let unread = 0;
  for (const state of mailboxes.values()) {
    unread += state.folders.inbox?.messages.filter((item) => item.unread).length || 0;
  }
  if (badge) {
    badge.hidden = !unread;
    badge.textContent = unread > 99 ? "99+" : String(unread);
    badge.title = unread + " 封未读邮件";
  }
  const accounts = $("#mail-accounts");
  if (!accounts || section !== "inbox") return;
  accounts.replaceChildren();
  const sync = $("#mail-sync");
  sync.disabled = !mailboxes.size || mailBusy.size > 0 || !navigator.onLine;
  sync.textContent = mailBusy.size ? "同步中…" : "立即同步";
  const status = $("#mail-status");
  if (localPreview || !cloudSession) {
    status.textContent = "登录在线版后可添加邮箱";
    if (location.protocol === "https:") {
      accounts.append(button("登录", restoreLogin, "link-button"));
    } else {
      const link = el("a", "link-button", "打开在线收件箱");
      link.href = "https://icey1233.github.io/AIAssistant/projects/#inbox";
      accounts.append(link);
    }
  } else {
    if (!navigator.onLine) status.textContent = "已离线，联网后自动检查";
    else if (mailBusy.size) status.textContent = "正在检查邮箱";
    else if (mailboxes.size && mailNext) status.textContent = "下次检查 " + mailTime(mailNext);
    else status.textContent = "选择要连接的邮箱";
    for (const provider of mailNames) {
      const state = mailboxes.get(provider);
      const row = el("div", "mail-account");
      const label = mailProviders[provider][0];
      const info = el("div", "mail-info");
      const error = mailErrors.get(provider);
      let text = state?.time ? mailTime(state.time) + " 已同步" : "未连接";
      if (state?.more) text = "正在补齐历史邮件";
      if (mailBusy.has(provider)) text = "正在检查…";
      const description = el("small", error || state?.warning ? "mail-error" : "", error || state?.warning || text);
      info.append(el("strong", "", label), description);
      row.append(info);
      if (state) {
        const settings = button(state.account.address, () => linkMailbox(provider), "mail-address");
        settings.title = "更新授权";
        info.append(settings);
        const remove = button("断开", () => unlinkMailbox(provider));
        remove.disabled = mailBusy.has(provider);
        const refresh = button("同步", () => checkMail(true, [provider]), "link-button");
        refresh.disabled = mailBusy.has(provider) || !navigator.onLine;
        row.append(refresh, remove);
      } else {
        const connect = button("连接", () => linkMailbox(provider), "link-button");
        connect.disabled = mailBusy.has(provider) || !navigator.onLine;
        row.append(connect);
      }
      accounts.append(row);
    }
  }
  if (!mailboxes.has(mailFilter)) mailFilter = "";
  options($("#mail-filter"), [["", "全部邮箱"], ...[...mailboxes.keys()].map((id) => [id, mailProviders[id][0]])], mailFilter);
  $("#mail-filter").hidden = mailboxes.size < 2;
  for (const tab of all(".mail-tabs button")) tab.setAttribute("aria-pressed", String(tab.dataset.tab === mailTab));
  $("#mail-tools").hidden = $("#mail-list").hidden = mailTab === "notes";
  $("#mail-notes").hidden = mailTab !== "notes";
  if (mailTab !== "notes") paintMessages();
}

function paintMessages() {
  const list = $("#mail-list");
  const rows = [];
  const query = mailQuery.trim().toLowerCase();
  for (const [provider, state] of mailboxes) {
    if (mailFilter && provider !== mailFilter) continue;
    for (const [folder, data] of Object.entries(state.folders)) {
      if (mailTab === "sent" && folder !== "sent") continue;
      for (const item of data.messages) {
        if (mailTab === "unread" && (folder !== "inbox" || !item.unread)) continue;
        if (query && ![item.title, item.from, item.to].join(" ").toLowerCase().includes(query)) continue;
        rows.push({ ...item, provider, folder, validity: data.validity });
      }
    }
  }
  rows.sort((a, b) => b.date - a.date);
  list.replaceChildren();
  for (const item of rows.slice(0, mailLimit)) {
    const sent = item.folder === "sent";
    const row = button("", () => openMail(item), "mail-row");
    const date = new Date(item.date);
    row.classList.toggle("unread", !sent && item.unread);
    row.append(el("small", "", mailProviders[item.provider][0] + (sent ? " · 已发送" : "")),
      el("span", "", sent ? "致 " + item.to : item.from), el("strong", "", item.title),
      el("small", "", date.toDateString() === new Date().toDateString() ? mailTime(item.date) : date.toLocaleDateString()));
    list.append(row);
  }
  if (rows.length > mailLimit) list.append(button("显示更多", () => { mailLimit += 50; paintMessages(); }, "link-button"));
  if (!rows.length) list.append(el("p", "mail-empty", query ? "没有匹配的邮件" : "暂无邮件"));
}

function renderInbox() {
  collection("inbox");
  if (demo) return;
  const notes = el("div", "stack");
  notes.id = "mail-notes";
  notes.append(...results.children);
  const summary = el("section", "stack paper");
  const top = el("div", "row-tools");
  const sync = button("立即同步", () => checkMail(true), "primary");
  sync.id = "mail-sync";
  const status = el("small");
  status.id = "mail-status";
  status.setAttribute("role", "status");
  top.append(el("strong", "", "网页可见时每 10 分钟同步"), status, sync);
  const accounts = el("div");
  accounts.id = "mail-accounts";
  summary.append(top, accounts);
  const tabs = el("div", "row-tools mail-tabs");
  for (const [id, label] of [["all", "全部邮件"], ["unread", "未读"], ["sent", "已发送"], ["notes", "随手记"]]) {
    const tab = button(label, () => { mailTab = id; mailLimit = 50; paintMail(); });
    tab.dataset.tab = id;
    tabs.append(tab);
  }
  const tools = el("div", "row-tools");
  tools.id = "mail-tools";
  const input = el("input");
  input.type = "search";
  input.placeholder = "搜索主题、发件人或收件人";
  input.value = mailQuery;
  input.oninput = () => { mailQuery = input.value; mailLimit = 50; paintMessages(); };
  const filter = selectBox("筛选邮箱", [], "", (id) => { mailFilter = id; mailLimit = 50; paintMessages(); });
  filter.id = "mail-filter";
  tools.append(input, filter);
  const list = el("div", "paper");
  list.id = "mail-list";
  results.append(summary, tabs, tools, list, notes);
  paintMail();
}
