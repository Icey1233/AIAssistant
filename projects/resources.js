"use strict";

const encoder = new TextEncoder();

function validateResource(item) {
  if (!["网址与账号", "常用文档"].includes(item.type) || typeof item.title !== "string" || !item.title.trim() ||
      typeof item.url !== "string" || (!item.url && !item.files.length) ||
      (item.plainPassword !== undefined && typeof item.plainPassword !== "string")) {
    throw new Error("常用资源格式错误");
  }
  if (!item.secret) return;
  const { salt, iv, data } = item.secret;
  const bytes = (list) => Array.isArray(list) && list.every((n) => Number.isInteger(n) && n >= 0 && n <= 255);
  if (item.plainPassword || !bytes(salt) || salt.length !== 16 || !bytes(iv) || iv.length !== 12 || !bytes(data) || data.length <= 16) {
    throw new Error("加密密码格式错误");
  }
}

async function passwordKey(phrase, salt) {
  const base = await crypto.subtle.importKey("raw", encoder.encode(phrase), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt, iterations: 600000, hash: "SHA-256" },
    base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"],
  );
}

async function sealPassword(id, password, phrase) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await passwordKey(phrase, salt);
  const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: encoder.encode(id) }, key, encoder.encode(password));
  return { salt: [...salt], iv: [...iv], data: [...new Uint8Array(encrypted)] };
}

async function unlockPassword(item, phrase) {
  try {
    const key = await passwordKey(phrase, new Uint8Array(item.secret.salt));
    const bytes = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: new Uint8Array(item.secret.iv), additionalData: encoder.encode(item.id) },
      key, new Uint8Array(item.secret.data),
    );
    return new TextDecoder().decode(bytes);
  } catch {
    throw new Error("无法解锁，请检查口令和备份文件。");
  }
}

function showPassword(item, value) {
  beginDialog(item.title, "复制密码", () => copyText(value));
  const password = field("display", "密码", "password", value, false, true);
  password.readOnly = true;
  password.autocomplete = "off";
  const toggle = button("显示密码", () => {
    const show = password.type === "password";
    password.type = show ? "text" : "password";
    toggle.textContent = show ? "隐藏密码" : "显示密码";
  }, "link-button");
  recordFields.append(toggle);
  recordDialog.showModal();
}

function revealPassword(item) {
  if (!item.secret) return showPassword(item, item.plainPassword);
  beginDialog("解锁 · " + item.title, "查看密码", async ({ phrase }) => {
    const value = await unlockPassword(item, phrase);
    if (recordDialog.open && recordFields.contains(input)) showPassword(item, value);
    return false;
  });
  const input = field("phrase", "此条记录的解锁口令", "password", "", true, true);
  input.autocomplete = "off";
  recordDialog.showModal();
  input.focus();
}

function editResource(original, type = $("#kind-filter").value) {
  const id = original?.id || crypto.randomUUID();
  const hasPassword = Boolean(original?.secret || original?.plainPassword);
  beginDialog(original ? "编辑资源" : "添加资源", "保存资源", async (data) => {
    if (data.url && !/^https?:\/\//i.test(data.url)) throw new Error("请使用 http 或 https 网址。");
    const files = pendingFiles;
    if (!data.url && !files.length) throw new Error("请填写网址或添加文件。");
    const entry = {
      id, kind: "resource", group: scope.value, day: today, updated: Date.now(), files,
      category: data.category.trim(), tags: data.tags, title: data.title.trim(), url: data.url, type: data.type, account: data.account, text: data.text,
    };
    if (data.password && data.encrypt) {
      if (!data.phrase || data.phrase !== data.repeat) throw new Error("请两次输入相同的解锁口令。");
      entry.secret = await sealPassword(id, data.password, data.phrase);
    } else if (data.password) {
      entry.plainPassword = data.password;
    } else if (hasPassword && !data.clearPassword) {
      if (original.secret) entry.secret = original.secret;
      else entry.plainPassword = original.plainPassword;
    }
    await persist([entry]);
    resetFilters();
    renderResources();
  });
  recordForm.autocomplete = "off";
  field("type", "类型", ["网址与账号", "常用文档"], original?.type || type, true);
  field("title", "名称", "text", original?.title, true);
  field("url", "网址或文档链接", "url", original?.url, false, true).placeholder = "https://…";
  field("account", "账号（选填）", "text", original?.account).autocomplete = "off";
  const password = field("password", "密码（选填）", "password");
  password.autocomplete = "new-password";
  let clear;
  if (hasPassword) {
    password.placeholder = "留空保留原密码";
    clear = field("clearPassword", "清除已保存的密码", "checkbox", false, false, true);
    clear.onchange = () => { password.disabled = clear.checked; };
  }
  const encrypt = field("encrypt", "为这条密码设置解锁口令", "checkbox", Boolean(original?.secret), false, true);
  const phrase = field("phrase", "设置解锁口令", "password");
  const repeat = field("repeat", "再次输入解锁口令", "password");
  phrase.autocomplete = repeat.autocomplete = "new-password";
  const hint = el("p", "full");
  recordFields.append(hint);
  password.oninput = encrypt.onchange = () => {
    if (clear) clear.parentElement.hidden = Boolean(password.value);
    encrypt.parentElement.hidden = hint.hidden = !password.value;
    const protectedPassword = password.value && encrypt.checked;
    phrase.parentElement.hidden = repeat.parentElement.hidden = !protectedPassword;
    if (!protectedPassword) phrase.value = repeat.value = "";
    hint.textContent = protectedPassword ? "请记住解锁口令，遗忘后无法找回密码。" : "密码将以明文保存在当前浏览器和导出的备份中。";
  };
  password.oninput();
  field("category", "自定义分类", "text", original?.category).placeholder = "例如 渠道后台";
  tagField(original);
  field("text", "备注", "text", original?.text, false, true);
  attachments(original?.files);
  recordDialog.showModal();
}

function copyButton(label, value) {
  const control = button(label, async () => {
    try {
      await copyText(value);
      control.textContent = "已复制";
      setTimeout(() => { control.textContent = label; }, 1500);
    } catch (error) {
      message($("#notice"), error.message);
    }
  });
  return control;
}

function renderResources() {
  for (const url of attachmentUrls) URL.revokeObjectURL(url);
  attachmentUrls = [];
  const query = $("#record-search").value.toLowerCase().trim();
  const kind = $("#kind-filter").value;
  const items = records.filter((r) => r.kind === "resource" && r.group === scope.value && (!kind || kind === r.type) && !r.removed)
    .filter((r) => [r.title, r.text, r.url, r.account, r.tags, r.category, ...r.files.map((f) => f.name)].join(" ").toLowerCase().includes(query))
    .sort((a, b) => b.updated - a.updated);
  const grid = el("div", "resource-grid");
  const categories = [...new Set(items.map((r) => r.category).filter(Boolean))];
  const chooser = selectBox("资源分类", [["", "所有分类"], ...categories], "", (category) => {
    for (const card of grid.children) card.hidden = Boolean(category && category !== card.dataset.category);
  });
  results.replaceChildren(chooser, grid);
  if (!items.length) {
    const empty = el("div", "paper no-records");
    if (query || kind) {
      empty.append(el("h2", "", "暂无匹配的资源"), button("重置筛选", () => $("#clear-filters").click(), "link-button"));
    } else {
      empty.append(el("h2", "", "添加常用网址或文档"));
      const shortcuts = el("div", "report-buttons resource-shortcuts");
      const website = button("保存网址与账号", () => editResource(null, "网址与账号"));
      website.prepend(icon("globe"));
      const doc = button("添加常用文档", () => editResource(null, "常用文档"));
      doc.prepend(icon("document"));
      shortcuts.append(website, doc);
      empty.append(shortcuts);
    }
    results.replaceChildren(empty);
    return;
  }
  for (const item of items) {
    const card = el("article", "paper entry resource");
    const isDoc = item.type === "常用文档";
    const category = el("span", isDoc ? "resource-type doc" : "resource-type", item.type);
    card.dataset.category = item.category || "";
    if (item.category) category.append(" · " + item.category);
    category.prepend(icon(isDoc ? "document" : "globe"));
    card.append(category, el("h2", "", item.title));
    if (/^https?:\/\//i.test(item.url)) {
      const link = el("a", "resource-url", item.url);
      link.href = item.url;
      link.title = item.url;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      card.append(link);
    }
    if (item.account || item.secret || item.plainPassword) {
      const credentials = el("div", "credentials");
      if (item.account) {
        const account = el("div");
        account.append(el("span", "", item.account), copyButton("复制账号", item.account));
        credentials.append(account);
      }
      if (item.secret || item.plainPassword) {
        const row = el("div");
        row.append(el("span", "", item.secret ? "密码已加密" : "••••••••"));
        row.append(button(item.secret ? "解锁密码" : "查看密码", () => revealPassword(item)));
        if (!item.secret) row.append(copyButton("复制密码", item.plainPassword));
        credentials.append(row);
      }
      card.append(credentials);
    }
    if (item.text) card.append(el("p", "body-text", item.text));
    addAttachments(card, item.files);
    const actions = el("div", "entry-actions");
    actions.append(el("small", "", item.day + " 更新"));
    recordActions(actions, item);
    actions.append(button("编辑", () => editResource(item)), button("移除", async () => {
      if (!await ask("移除常用资源？", "将移除「" + item.title + "」和其中的附件。", "确认移除", true)) return;
      try {
        await persist([{ id: item.id, kind: "resource", removed: true, group: item.group, day: today, updated: Date.now(), files: [] }]);
        renderResources();
      } catch (error) { message($("#notice"), error.message); }
    }));
    card.append(actions);
    grid.append(card);
  }
}
