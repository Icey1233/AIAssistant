"use strict";

const walletPresets = new Map([["food", "美食卡"], ["shop", "购物卡"], ["identity", "身份证件"]]);
const walletSides = { front: "正面", back: "反面" };
const walletImageType = /^image\/(jpeg|png|webp|avif|hei[cf])$/;
const walletPhotoLimit = 15 * 1024 * 1024;
let walletDemoKey;
let walletFilter = "";
let walletQuery = "";
let walletDialog;
let walletRenderId = 0;

function resetWallet() {
  walletRenderId++;
  document.querySelector(".home-wallet-notices")?.replaceChildren();
  walletFilter = walletQuery = "";
  walletDialog?.close();
  if (recordDialog.dataset.wallet) recordDialog.close();
  if (section === "wallet") results.replaceChildren();
}

async function walletKey() {
  requireLifeSpace();
  if (demo) {
    walletDemoKey ||= crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
    return walletDemoKey;
  }
  if (!activeLogin(cloudSession)) throw new Error("请在在线版登录后使用卡包。");
  return cloudSession.key;
}

function checkWalletKey(key) {
  requireLifeSpace();
  if (section !== "wallet" || (!demo && (!activeLogin(cloudSession) || cloudSession.key !== key))) {
    throw new Error("请重新打开卡包。");
  }
}

function validateWallet(item) {
  const sealed = value => typeof value === "string" && value.length >= 40 &&
    value.length <= 8192 && /^[A-Za-z0-9+/]+={0,2}$/.test(value);
  if (item.group !== "personal" || !["card", "category"].includes(item.subtype) ||
      !sealed(item.payload) || (item.number !== "" && !sealed(item.number)) ||
      (item.subtype === "category" && (item.number || item.files.length)) ||
      new Set(item.files.map(file => file.name)).size !== item.files.length ||
      !item.files.every(file => ["front.bin", "back.bin"].includes(file.name) && file.type === "application/octet-stream")) {
    throw new Error("卡包记录格式有误。");
  }
}

async function walletSeal(key, id, field, text) {
  const encrypted = await cloudEncrypt(key, "wallet/" + id + "/" + field, encoder.encode(text));
  return btoa(String.fromCharCode(...new Uint8Array(await encrypted.arrayBuffer())));
}

async function walletRead(key, id, field, value) {
  const bytes = Uint8Array.from(atob(value), char => char.charCodeAt(0));
  return new TextDecoder().decode(await cloudDecrypt(key, "wallet/" + id + "/" + field, bytes));
}

async function walletEntry(key, id, subtype, data, number = "", files = []) {
  const payload = await walletSeal(key, id, subtype, JSON.stringify(data));
  const entry = {
    id, kind: "wallet", group: "personal", day: today, updated: Date.now(), subtype,
    title: subtype === "category" ? "卡包分类" : "卡包中的卡片", payload, number, files,
  };
  validateWallet(entry);
  return entry;
}

async function walletMetadata(key, entry) {
  const data = JSON.parse(await walletRead(key, entry.id, entry.subtype, entry.payload));
  if (typeof data.name !== "string" || !data.name.trim()) throw new Error("卡包资料不完整。");
  if (entry.subtype === "category") return data;
  const { name, category, expiry, remindDays = 30 } = data;
  if (typeof category !== "string" || (expiry && !validDay(expiry)) ||
      (remindDays !== null && (!Number.isSafeInteger(remindDays) || remindDays < 0))) {
    throw new Error("请检查卡片有效期和提醒天数。");
  }
  return { name, category, expiry, remindDays, entry };
}

function walletReminder(card, day) {
  if (!card.expiry || card.remindDays === null) return null;
  const left = (Date.parse(card.expiry) - Date.parse(day)) / dayMs;
  return left >= 0 && left <= card.remindDays ? left : null;
}

async function walletHomeNotices(host, day) {
  const current = () => group === "personal" && section === "today" && day === today &&
    (demo || activeLogin(cloudSession));
  if (!current()) return;
  const entries = records.filter(r => r.kind === "wallet" && r.subtype === "card" && r.group === "personal");
  if (!entries.length) return;
  const run = walletRenderId;
  const key = await walletKey();
  const rows = await Promise.allSettled(entries.map(entry => walletMetadata(key, entry)));
  if (!host.isConnected || !current() || run !== walletRenderId || (!demo && cloudSession.key !== key)) return;
  const cards = rows.filter(row => row.status === "fulfilled").map(row => row.value)
    .filter(card => walletReminder(card, day) !== null).sort((a, b) => a.expiry.localeCompare(b.expiry));
  for (const card of cards) {
    const left = walletReminder(card, day);
    const when = left ? "还有 " + left + " 天到期 · " + shortDay(card.expiry) : "今天到期";
    host.append(homeNotice("wallet", card.name, when, () => {
      walletFilter = "";
      walletQuery = card.name;
      location.hash = "wallet";
    }));
  }
  if (rows.some(row => row.status === "rejected")) {
    host.append(homeNotice("wallet", "部分卡片提醒读取失败", "查看卡包", () => { location.hash = "wallet"; }));
  }
}

async function walletData(key) {
  const categories = new Map(walletPresets);
  const cards = [];
  const originals = new Map();
  const entries = records.filter(r => r.kind === "wallet");
  await Promise.all(entries.map(async entry => {
    const data = await walletMetadata(key, entry);
    if (entry.subtype === "category") {
      categories.set(entry.id, data.name);
      originals.set(entry.id, entry);
    } else {
      cards.push(data);
    }
  }));
  checkWalletKey(key);
  return { categories, originals, cards };
}

function walletAssertCurrent(entry) {
  if (entry && records.find(r => r.id === entry.id)?.updated !== entry.updated) {
    throw new Error("资料已更新，请重新打开后再编辑。");
  }
}

function walletForm() {
  recordDialog.dataset.wallet = "true";
  recordForm.autocomplete = "off";
  recordDialog.addEventListener("close", () => {
    delete recordDialog.dataset.wallet;
    recordForm.removeAttribute("autocomplete");
  }, { once: true });
  recordDialog.showModal();
}

function walletCategory(data, original) {
  const name = data.trim();
  if (!name || name.length > 24) throw new Error("分类名称请填写 1 至 24 个字。");
  if (Array.from(original.categories).some(([id, title]) => id !== original.editing && title.toLowerCase() === name.toLowerCase())) {
    throw new Error("已经有这个分类了。");
  }
  return name;
}

function editWalletCategory(key, data, id = "") {
  checkWalletKey(key);
  const original = data.originals.get(id);
  beginDialog(original ? "编辑分类" : "添加分类", "保存分类", async values => {
    const name = walletCategory(values.name, { ...data, editing: id });
    const row = await walletEntry(key, id || crypto.randomUUID(), "category", { name });
    checkWalletKey(key);
    walletAssertCurrent(original);
    await persist([row]);
    walletFilter = row.id;
    walletQuery = "";
    if (section === "wallet") renderWallet();
  });
  field("name", "分类名称", "text", data.categories.get(id) || "", true, true).maxLength = 24;
  if (original && !data.cards.some(card => card.category === id)) {
    recordFields.append(button("移除空分类", async () => {
      await trash(original);
      if (!records.some(r => r.id === id)) recordDialog.close();
    }, "danger-link"));
  }
  walletForm();
}

async function walletPhoto(key, id, side, file) {
  if (!walletImageType.test(file.type) || file.size > walletPhotoLimit) throw new Error("照片格式或大小不合适。");
  const raw = new Blob([file.type, "\n", file]);
  const body = await cloudEncrypt(key, "wallet/" + id + "/" + side, await raw.arrayBuffer());
  return new File([body], side + ".bin", { type: "application/octet-stream" });
}

async function walletPhotoUrl(key, entry, side) {
  const file = entry.files.find(f => f.name === side + ".bin");
  const bytes = await cloudDecrypt(key, "wallet/" + entry.id + "/" + side, await file.arrayBuffer());
  checkWalletKey(key);
  const data = new Uint8Array(bytes);
  const split = data.indexOf(10);
  const type = new TextDecoder().decode(data.subarray(0, split));
  if (split < 1 || !walletImageType.test(type)) throw new Error("卡片照片格式不符。");
  return URL.createObjectURL(new Blob([data.subarray(split + 1)], { type }));
}

function walletPhotoEditor(entry, side, changes) {
  const label = walletSides[side];
  const container = el("div", "wallet-photo-slot");
  const input = el("input");
  input.type = "file";
  input.accept = "image/jpeg,image/png,image/webp,image/avif,image/heic,image/heif";
  input.hidden = true;
  const upload = button("", () => input.click());
  const remove = button("移除", () => {
    changes.set(side, null);
    paint();
  }, "life-link");
  const hint = el("small");
  function paint() {
    const changed = changes.has(side);
    const attached = changed ? changes.get(side) : entry?.files.some(f => f.name === side + ".bin");
    upload.replaceChildren(icon(attached ? "pencil" : "plus"), (attached ? "更换" : "上传") + label);
    remove.hidden = !attached;
    remove.setAttribute("aria-label", "移除" + label);
    hint.textContent = attached ? (changed ? "已选择" : "已保存") : "未添加";
  }
  async function chooseFile(file) {
    if (!file) return;
    const save = recordForm.querySelector('[type="submit"]');
    save.disabled = true;
    const previous = changes.get(side);
    changes.set(side, "reading");
    upload.disabled = remove.disabled = true;
    const url = URL.createObjectURL(file);
    try {
      if (file.size > walletPhotoLimit) throw new Error("单张照片请控制在 15 MB 以内。");
      if (!walletImageType.test(file.type)) throw new Error("请选择手机照片或常用图片格式。");
      const picture = new Image();
      picture.src = url;
      await picture.decode();
      if (!input.isConnected) return;
      changes.set(side, file);
      message(editorError);
    } catch (error) {
      if (previous === undefined) changes.delete(side);
      else changes.set(side, previous);
      if (input.isConnected) message(editorError, error.name === "EncodingError" ? "无法预览这张图片，请换用 JPG 或 PNG。" : error.message);
    } finally {
      URL.revokeObjectURL(url);
      if (input.isConnected) {
        upload.disabled = remove.disabled = false;
        save.disabled = [...changes.values()].includes("reading");
        paint();
      }
    }
  }
  input.onchange = () => {
    const file = input.files[0];
    input.value = "";
    chooseFile(file);
  };
  container.ondragover = event => event.preventDefault();
  container.ondrop = event => {
    event.preventDefault();
    if (!upload.disabled) chooseFile(event.dataTransfer.files[0]);
  };
  paint();
  container.append(input, upload, hint, remove);
  return container;
}

async function editWalletCard(card) {
  try {
    const key = await walletKey();
    const data = await walletData(key);
    walletAssertCurrent(card?.entry);
    const original = card?.entry;
    const id = original?.id || crypto.randomUUID();
    const changes = new Map();
    beginDialog(original ? "编辑卡片" : "添加卡片", "保存卡片", async values => {
      const name = values.name.trim();
      if (!name || name.length > 64) throw new Error("请给卡片起个名字。");
      if (values.expiry && !validDay(values.expiry)) throw new Error("请检查到期日期。");
      const batch = [];
      let category = values.category;
      if (category === "new") {
        category = crypto.randomUUID();
        batch.push(await walletEntry(key, category, "category", { name: walletCategory(values.custom, data) }));
      }
      const text = values.cardNumber.trim();
      const number = values.clearNumber ? "" : text ? await walletSeal(key, id, "number", text) : original?.number || "";
      const files = [];
      for (const side of Object.keys(walletSides)) {
        const file = changes.get(side);
        if (file === "reading") throw new Error("请等照片读取完成。");
        if (file) files.push(await walletPhoto(key, id, side, file));
        else if (!changes.has(side)) {
          const kept = original?.files.find(f => f.name === side + ".bin");
          if (kept) files.push(kept);
        }
      }
      const remindDays = values.remindDays === "" ? null : Number(values.remindDays);
      if (remindDays !== null && (!Number.isSafeInteger(remindDays) || remindDays < 0)) throw new Error("请填写非负整数天数。");
      batch.push(await walletEntry(key, id, "card", { name, category, expiry: values.expiry, remindDays }, number, files));
      checkWalletKey(key);
      walletAssertCurrent(original);
      if (!recordDialog.open || !categoryInput.isConnected) return;
      await persist(batch);
      if (walletFilter) walletFilter = category;
      walletQuery = "";
      if (section === "wallet") renderWallet();
    });
    field("name", "卡片名称", "text", card?.name, true, true).maxLength = 64;
    const choices = [...data.categories, ["new", "＋ 新建分类"]];
    const categoryInput = field("category", "分类", choices, card?.category || walletFilter || "food", true);
    const date = field("expiry", "到期日期（可留空）", "date", card?.expiry);
    date.min = "0001-01-01";
    const custom = field("custom", "新分类名称", "text", "", false, true);
    custom.maxLength = 24;
    categoryInput.onchange = () => {
      custom.parentElement.hidden = categoryInput.value !== "new";
      custom.required = !custom.parentElement.hidden;
    };
    categoryInput.onchange();
    const reminder = field("remindDays", "到期前几天在首页提醒", "number", card ? card.remindDays ?? "" : 30, false, true);
    reminder.min = 0;
    reminder.step = 1;
    reminder.inputMode = "numeric";
    reminder.placeholder = "不提醒";
    recordFields.append(el("small", "full wallet-hint", "填写到期日期后生效。填 0 只在到期当天提醒，留空关闭。"));
    const number = field("cardNumber", "卡号或证件号码（选填）", "text", "", false, true);
    number.maxLength = 128;
    number.autocomplete = "off";
    number.spellcheck = false;
    number.placeholder = original?.number ? "已保存，留空保留原号码" : "可包含字母和前导零";
    if (original?.number) {
      const clear = field("clearNumber", "清除已保存的号码", "checkbox", false, false, true);
      clear.onchange = () => { number.disabled = clear.checked; };
    }
    const sides = el("div", "full wallet-sides");
    for (const side of Object.keys(walletSides)) sides.append(walletPhotoEditor(original, side, changes));
    recordFields.append(sides, el("small", "full wallet-hint", "可分别选择或拖入正反面照片，每张最多 15 MB。请勿填写密码、验证码或安全码。"));
    if (original) recordFields.append(button("移入回收站", async () => {
      await trash(original);
      if (!records.some(r => r.id === id)) recordDialog.close();
    }, "danger-link"));
    walletForm();
  } catch (error) { message($("#notice"), error.message); }
}

function walletExpiry(expiry, remindDays = 30) {
  if (!expiry) return "未设到期日";
  const suffix = expiry < today ? "已过期" : expiry === today ? "今天到期" :
    walletReminder({ expiry, remindDays }, today) !== null ? "即将到期" : "到期";
  return expiry.replaceAll("-", ".") + "  " + suffix;
}

function openWalletCard(key, card, category) {
  checkWalletKey(key);
  const { entry } = card;
  const dialog = el("dialog", "wallet-detail");
  walletDialog = dialog;
  dialog.setAttribute("aria-label", "卡片详情");
  const heading = el("header", "dialog-heading");
  heading.append(el("h2", "", card.name), button("关闭", () => dialog.close(), "life-link"));
  const reminder = card.remindDays === null ? "不提醒" : card.remindDays ? "提前 " + card.remindDays + " 天提醒" : "到期当天提醒";
  const sub = el("p", "wallet-hint", category + " · " + walletExpiry(card.expiry, card.remindDays) +
    (card.expiry ? " · " + reminder : ""));
  const code = el("code");
  const photo = el("img", "wallet-preview");
  const error = el("p", "wallet-error");
  error.setAttribute("role", "alert");
  const tabs = el("div", "wallet-sides");
  const numbers = el("div", "wallet-code");
  let pictureUrl = "";
  let pictureSide = "";
  let revision = 0;
  let hideTimer;
  function conceal() {
    revision++;
    clearTimeout(hideTimer);
    code.textContent = entry.number ? "••••  ••••" : "未填写号码";
    reveal.textContent = "查看号码";
    photo.hidden = true;
    photo.removeAttribute("src");
    if (pictureUrl) URL.revokeObjectURL(pictureUrl);
    pictureUrl = pictureSide = "";
    for (const btn of tabs.children) btn.setAttribute("aria-pressed", "false");
    message(error);
  }
  function hideOnBlur() { if (document.hidden) conceal(); }
  const reveal = button("查看号码", async () => {
    const wasVisible = reveal.textContent === "隐藏号码";
    conceal();
    if (wasVisible) return;
    const version = revision;
    try {
      const text = await walletRead(key, entry.id, "number", entry.number);
      checkWalletKey(key);
      if (!dialog.open || version !== revision || document.hidden) return;
      code.textContent = text;
      reveal.textContent = "隐藏号码";
      hideTimer = setTimeout(conceal, 30000);
    } catch { message(error, "本次无法读取号码，请确认登录状态。"); }
  }, "life-link");
  reveal.hidden = !entry.number;
  numbers.append(code, reveal);
  for (const [side, label] of Object.entries(walletSides)) {
    const available = entry.files.some(file => file.name === side + ".bin");
    const tab = button(available ? "查看" + label : label + "未添加", async () => {
      const wasVisible = pictureSide === side;
      conceal();
      if (wasVisible) return;
      const version = revision;
      try {
        const url = await walletPhotoUrl(key, entry, side);
        if (!dialog.open || version !== revision || document.hidden) {
          URL.revokeObjectURL(url);
          return;
        }
        pictureSide = side;
        pictureUrl = url;
        tab.setAttribute("aria-pressed", "true");
        photo.alt = label + "照片";
        photo.src = url;
        photo.hidden = false;
        hideTimer = setTimeout(conceal, 30000);
      } catch { message(error, "无法读取照片，请确认登录和同步状态。"); }
    });
    tab.disabled = !available;
    tabs.append(tab);
  }
  photo.onerror = () => { if (pictureUrl) { conceal(); message(error, "此设备无法显示这张照片。"); } };
  const edit = button("编辑卡片", () => { dialog.close(); editWalletCard(card); }, "primary");
  dialog.append(heading, sub, numbers, tabs, photo, error,
    el("small", "wallet-hint", "号码或照片会在 30 秒后自动隐藏。"), edit);
  document.addEventListener("visibilitychange", hideOnBlur);
  window.addEventListener("pagehide", conceal);
  dialog.onclose = () => {
    conceal();
    document.removeEventListener("visibilitychange", hideOnBlur);
    window.removeEventListener("pagehide", conceal);
    if (walletDialog === dialog) walletDialog = null;
    dialog.remove();
  };
  conceal();
  document.body.append(dialog);
  dialog.showModal();
}

function renderWallet() {
  const run = ++walletRenderId;
  const root = el("section", "wallet-space");
  results.replaceChildren(root);
  const display = async () => {
    const key = await walletKey();
    const data = await walletData(key);
    if (run !== walletRenderId || !root.isConnected) return;
    const { categories, cards } = data;
    if (!categories.has(walletFilter)) walletFilter = "";
    const toolbar = el("div", "wallet-tools");
    const search = el("input");
    search.type = "search";
    search.autocomplete = "off";
    search.placeholder = "搜索卡名或分类";
    search.setAttribute("aria-label", search.placeholder);
    search.value = walletQuery;
    const newGroup = button("新建分类", () => editWalletCategory(key, data), "life-link");
    newGroup.prepend(icon("plus"));
    const editGroup = button("编辑分类", () => editWalletCategory(key, data, walletFilter), "life-link");
    toolbar.append(search, newGroup, editGroup);
    const filters = el("div", "wallet-filters");
    const grid = el("div", "wallet-grid");
    const categoryLabel = card => categories.get(card.category) || "未分类";
    const badges = { food: "meals", shop: "bag", identity: "person" };
    function update() {
      for (const tab of filters.children) tab.setAttribute("aria-pressed", String(tab.dataset.category === walletFilter));
      editGroup.hidden = !data.originals.has(walletFilter);
      grid.replaceChildren();
      const query = walletQuery.trim().toLowerCase();
      const visible = cards.filter(card => (!walletFilter || walletFilter === card.category) &&
        (card.name + " " + categoryLabel(card)).toLowerCase().includes(query));
      visible.sort((a, b) => (a.expiry || "9999-12-31").localeCompare(b.expiry || "9999-12-31") || b.entry.updated - a.entry.updated);
      for (const card of visible) {
        const face = button("", () => openWalletCard(key, card, categoryLabel(card)), "wallet-card");
        face.dataset.palette = walletPresets.has(card.category) ? card.category : "custom";
        const tag = el("span", "wallet-tag", categoryLabel(card));
        tag.prepend(icon(badges[card.category] || "wallet"));
        const foot = el("span", "wallet-foot");
        const expiry = el("span", "", walletExpiry(card.expiry, card.remindDays));
        if (card.expiry && (card.expiry <= today || walletReminder(card, today) !== null)) expiry.className = "wallet-soon";
        foot.append(expiry, icon("right"));
        const info = el("span", "wallet-info");
        if (card.entry.number) info.append(el("span", "wallet-mask", "••••  ••••"));
        if (card.entry.files.length) {
          const side = card.entry.files.length === 2 ? "正反面" : card.entry.files[0].name === "front.bin" ? "正面" : "反面";
          info.append(el("small", "", side + "照片"));
        }
        face.append(tag, el("strong", "", card.name), info, foot);
        grid.append(face);
      }
      if (!visible.length) {
        const empty = el("div", "wallet-empty");
        const deck = el("div", "wallet-deck");
        deck.append(icon("wallet"));
        empty.append(deck, el("h2", "", query ? "没有匹配的卡片" : cards.length ? "这个分类还没有卡片" : "把常用的卡放在一起"),
          el("p", "", query ? "试试其他卡名或分类。" : "可以先记卡号，以后再补照片。"));
        if (!query) empty.append(button("添加卡片", () => editWalletCard(), "primary"));
        grid.append(empty);
      }
    }
    for (const [id, name] of [["", "全部"], ...categories]) {
      const tab = button(name, () => { walletFilter = id; update(); });
      tab.dataset.category = id;
      filters.append(tab);
    }
    search.oninput = () => { walletQuery = search.value; update(); };
    root.append(toolbar, filters, grid,
      el("small", "wallet-hint", "卡号和照片默认隐藏，点开卡片后查看。卡包不参与全局搜索和 AI 问答。"));
    update();
  };
  display().catch(error => {
    if (run === walletRenderId && root.isConnected) root.replaceChildren(el("p", "paper", error.message));
  });
}
