"use strict";

const catEvents = ["体重", "饮食", "就诊", "疫苗", "驱虫", "异常", "支出", "维护", "其他"];
let selectedCat = "";
let catFilter = "";

function resetCats() {
  selectedCat = "";
  catFilter = "";
}

function validateCat(item) {
  if (item.group !== "personal" || !validDay(item.day) || !["档案", "用品", ...catEvents].includes(item.type) ||
      typeof item.title !== "string" || !item.title.trim()) throw new Error("请检查猫咪记录的名称、日期和类型。");
  for (const key of ["parent", "sex", "breed", "diet", "note", "text", "unit", "photo", "birthday", "due"]) {
    if (item[key] !== undefined && typeof item[key] !== "string") throw new Error("猫咪资料格式错误。");
  }
  if (item.photo && !/^data:image\/(webp|png|jpeg);base64,[\w+/]+=*$/.test(item.photo)) {
    throw new Error("请选择 PNG、JPEG 或 WebP 图片。");
  }
  if ((item.birthday && !validDay(item.birthday)) || (item.due && !validDay(item.due)) ||
      (item.done !== undefined && typeof item.done !== "boolean")) throw new Error("请检查生日或提醒日期。");
  if (item.type === "体重" && (!item.parent || !Number.isFinite(item.weight) || item.weight <= 0)) {
    throw new Error("请选择猫咪，填写大于 0 的体重。");
  }
  if (item.cost !== undefined && (!Number.isFinite(item.cost) || item.cost < 0)) throw new Error("请检查金额。");
  if (item.type === "用品" && (![item.quantity, item.threshold].every(n => Number.isFinite(n) && n >= 0) ||
      !item.unit?.trim())) throw new Error("请检查余量、单位和补货线。");
}

function catRecords() {
  return records.filter(item => item.kind === "cat" && item.group === "personal");
}

function catProfiles() {
  return catRecords().filter(item => item.type === "档案").sort((a,b) => a.title.localeCompare(b.title, "zh-CN"));
}

function newCatRecord(values) {
  return { id: crypto.randomUUID(), kind: "cat", group: "personal", day: today, updated: Date.now(), files: [], ...values };
}

async function saveCat(item, changes) {
  requireLifeSpace();
  if (item && catRecords().find(r => r.id === item.id)?.updated !== item.updated) {
    throw new Error("这条记录已变动，请重新打开。");
  }
  const next = item ? { ...item, ...changes, updated: Date.now() } : newCatRecord(changes);
  if (next.parent && !catProfiles().some(cat => cat.id === next.parent)) throw new Error("请重新选择猫咪。");
  validateCat(next);
  await persist([next]);
  if (group !== "personal") return;
  if (next.type === "档案") selectedCat = next.id;
  else if (next.type !== "用品") {
    if (selectedCat && next.parent !== selectedCat) selectedCat = next.parent;
    catFilter = "";
  }
  refreshView();
}

function catRemove(item) {
  if (!item) return;
  recordFields.append(button("移入回收站", async () => {
    await trash(item);
    if (!records.some(r => r.id === item.id)) recordDialog.close();
  }, "danger-link"));
}

function catPortrait(item) {
  const portrait = el("span", "cat-portrait");
  if (item.photo) {
    const image = el("img");
    image.alt = "";
    image.src = item.photo;
    portrait.append(image);
  } else {
    const symbol = el("span", "cat");
    symbol.setAttribute("aria-hidden", "true");
    portrait.append(symbol);
  }
  return portrait;
}

function editCat(item) {
  requireLifeSpace();
  let photo = item?.photo || "";
  beginDialog(item ? "编辑猫咪档案" : "添加猫咪", "保存", async data => {
    await saveCat(item, { ...data, type: "档案", title: data.title.trim(), photo });
  });
  const photoRow = el("div", "full cat-photo-row");
  const pick = el("input");
  pick.type = "file";
  pick.accept = "image/jpeg,image/png,image/webp";
  pick.hidden = true;
  const choose = button("", () => pick.click());
  choose.setAttribute("aria-label", "更换照片");
  const submit = recordForm.querySelector('[type=submit]');
  let version = 0;
  function setPhoto(value) {
    version++;
    photo = value;
    choose.replaceChildren(catPortrait({ photo }), value ? "更换照片" : "上传或粘贴照片");
    clear.hidden = !value;
    submit.disabled = false;
    message(editorError);
  }
  async function readPhoto(file) {
    const current = ++version;
    submit.disabled = true;
    try {
      const value = await iconFromFile(file);
      if (current === version && pick.isConnected) setPhoto(value);
    } catch {
      if (current !== version || !pick.isConnected) return;
      submit.disabled = false;
      message(editorError, "无法读取照片，请选择 PNG、JPEG 或 WebP 图片。");
    }
  }
  const clear = button("移除", () => setPhoto(""), "life-link");
  setPhoto(photo);
  pick.onchange = () => {
    if (pick.files.length) readPhoto(pick.files[0]);
    pick.value = "";
  };
  recordDialog.onpaste = event => {
    const file = Array.from(event.clipboardData.files).find(f => f.type.startsWith("image/"));
    if (!file) return;
    event.preventDefault();
    readPhoto(file);
  };
  photoRow.append(pick, choose, clear);
  recordFields.append(photoRow);
  field("title", "名字", "text", item?.title, true, true);
  field("birthday", "生日", "date", item?.birthday).max = today;
  field("sex", "性别", ["未知", "公", "母"], item?.sex);
  field("breed", "品种 / 花色", "text", item?.breed, false, true);
  field("diet", "饮食偏好与忌口", "textarea", item?.diet, false, true).rows = 2;
  field("note", "照顾时要留意", "textarea", item?.note, false, true).rows = 2;
  catRemove(item);
  recordDialog.showModal();
}

function addCatNames() {
  requireLifeSpace();
  beginDialog("一起建档", "添加", async data => {
    requireLifeSpace();
    const names = data.names.split(/[，、,\n]/).map(name => name.trim()).filter(Boolean);
    if (!names.length) throw new Error("请填写猫咪名字。");
    const existing = new Set(catProfiles().map(cat => cat.title));
    const batch = names.map(title => {
      if (existing.has(title)) throw new Error("「" + title + "」已存在。重名时请单独添加。");
      existing.add(title);
      return newCatRecord({ type: "档案", title });
    });
    await persist(batch);
    refreshView();
  });
  field("names", "猫咪名字，每行一只", "textarea", "", true, true);
  recordDialog.showModal();
}

function editCatEvent(item, preset = "饮食") {
  requireLifeSpace();
  const cats = catProfiles();
  beginDialog(item ? "编辑记录" : "记一笔", "保存", async data => {
    const changes = {
      type: data.type, parent: data.parent, day: data.day,
      title: data.title?.trim() || data.type, weight: Number(data.weight || 0),
      cost: Number(data.cost), text: data.text.trim(), files: pendingFiles,
      due: data.due, done: Boolean(data.due && handled.checked),
    };
    await saveCat(item, changes);
  });
  const choices = cats.map(cat => [cat.id, cat.title]);
  choices.push(["", "共同记录"]);
  const parent = field("parent", "归属", choices, item?.parent ?? selectedCat);
  const type = field("type", "类型", cats.length ? catEvents : catEvents.filter(name => name !== "体重"), item?.type || preset);
  field("day", "记录日期", "date", item?.day || today, true);
  const cost = field("cost", "支出（元）", "number", item?.cost || "");
  cost.min = "0";
  cost.step = "0.01";
  const weight = field("weight", "体重（kg）", "number", item?.weight || "", true, true);
  weight.min = "0.001";
  weight.step = "0.001";
  const title = field("title", "事项", "text", item?.title, false, true);
  title.placeholder = "例如清洗饮水机、更换猫粮";
  function setFields() {
    const weighing = type.value === "体重";
    weight.parentElement.hidden = weight.disabled = !weighing;
    title.parentElement.hidden = title.disabled = weighing;
    parent.lastElementChild.disabled = weighing;
    if (weighing && !parent.value) parent.value = cats[0].id;
    cost.required = type.value === "支出";
  }
  type.onchange = setFields;
  setFields();
  field("text", "详情", "textarea", item?.text, false, true).rows = 2;
  const due = field("due", "下次提醒", "date", item?.due);
  const handled = field("done", "提醒已处理", "checkbox", item?.done);
  due.onchange = () => {
    handled.parentElement.hidden = !due.value;
    handled.checked = Boolean(item?.done && item.due === due.value);
  };
  due.onchange();
  attachments(item?.files, { hint: "拖入或粘贴照片、检查单、收据", thumbnails: true });
  catRemove(item);
  recordDialog.showModal();
}

function editCatSupply(item) {
  requireLifeSpace();
  beginDialog(item ? "更新猫咪用品" : "添加猫咪用品", "保存", async data => {
    await saveCat(item, {
      type: "用品", title: data.title.trim(), quantity: Number(data.quantity), unit: data.unit.trim(),
      threshold: Number(data.threshold), note: data.note.trim(),
    });
  });
  field("title", "用品名称", "text", item?.title, true, true).placeholder = "例如猫砂、猫粮或饮水机滤芯";
  const quantity = field("quantity", "剩余数量", "number", item?.quantity, true);
  const threshold = field("threshold", "剩多少时提醒补货", "number", item?.threshold ?? 1, true);
  for (const input of [quantity, threshold]) {
    input.min = "0";
    input.step = "any";
  }
  field("unit", "单位", "text", item?.unit || "袋", true);
  field("note", "规格或存放位置", "text", item?.note, false, true);
  catRemove(item);
  recordDialog.showModal();
}

function catReminders(day) {
  return catRecords().filter(r => r.due && !r.done && r.due <= addDays(day, 7))
    .sort((a,b) => a.due.localeCompare(b.due));
}

function catOwner(item) {
  return catProfiles().find(cat => cat.id === item.parent)?.title || "共同";
}

function catShopping(item) {
  return lifeItems("buy").find(r => !r.checked && (r.stockId === item.id || r.title === item.title));
}

function catSummary(day) {
  if (group !== "personal") return "";
  const reminders = catReminders(day);
  const supplies = catRecords().filter(r => r.type === "用品" && r.quantity <= r.threshold && !catShopping(r));
  const first = reminders[0];
  const count = reminders.length + supplies.length;
  if (!count) return "";
  const text = first ? [catOwner(first), first.title, shortDay(first.due)].join(" · ") : supplies[0].title + " 需要补货";
  return text + (count > 1 ? " 等 " + count + " 项" : "");
}

async function buyCatSupply(item) {
  requireLifeSpace();
  if (catShopping(item)) return openShopping();
  const stock = lifeItems("stock").find(r => r.title === item.title);
  if (stock) return lifeBuy(stock);
  const prefix = "cat:buy:" + item.id + ":";
  const ids = new Set(allRecords.map(r => r.id));
  let serial = 0;
  while (ids.has(prefix + serial)) serial++;
  const next = newLifeRecord({
    category: "buy", stockId: item.id, title: item.title, note: item.note, section: "猫咪用品", checked: false,
  }, prefix + serial);
  await persist([next]);
}

function catSupplyList() {
  const panel = el("section", "cat-supplies");
  panel.append(lifeHeading("共用物资", "＋ 添加用品", () => editCatSupply()));
  const supplies = catRecords().filter(r => r.type === "用品")
    .sort((a,b) => (a.quantity - a.threshold) - (b.quantity - b.threshold));
  if (!supplies.length) panel.append(el("p", "", "记下猫粮、猫砂的余量和补货线，快用完时会在生活手帐提醒。"));
  for (const item of supplies) {
    const row = el("div", "cat-line");
    const name = button("", () => editCatSupply(item), "life-name");
    const stock = el("small", "", "剩 " + item.quantity + " " + item.unit + " · 补货线 " + item.threshold + " " + item.unit);
    if (item.quantity <= item.threshold) stock.className = "overdue";
    name.append(el("strong", "", item.title), stock);
    const use = button("−1", () => runAction(() => saveCat(item, { quantity: item.quantity - 1 })), "cat-unit");
    use.disabled = item.quantity < 1;
    use.setAttribute("aria-label", "用掉一" + item.unit + item.title);
    const buy = button(catShopping(item) ? "已在待买" : "加入待买", () => runAction(() => buyCatSupply(item)), "life-link");
    row.append(name, use, buy);
    panel.append(row);
  }
  return panel;
}

function catEventList(active, events) {
  const panel = el("section", "cat-history");
  const heading = lifeHeading("照顾记录", "＋ 记一笔", () => editCatEvent());
  const amount = events.filter(r => monthStart(r.day) === monthStart(today))
    .reduce((sum,r) => sum + (r.cost || 0), 0);
  heading.firstChild.after(el("small", "", "本月支出 ¥" + amount.toFixed(2)));
  const categories = [...new Set(events.map(r => r.type))];
  if (!categories.includes(catFilter)) catFilter = "";
  const list = el("div");
  const filter = selectBox("按记录类型筛选", [["", "全部类型"], ...categories], catFilter, value => {
    catFilter = value;
    renderRows();
  });
  function renderRows() {
    list.replaceChildren();
    const shown = events.filter(r => !catFilter || r.type === catFilter);
    for (const event of shown) {
      const row = button("", () => editCatEvent(event), "cat-event");
      const label = el("span", "cat-event-label");
      const meta = [!active && catOwner(event), event.type, event.due && (event.done ? "已处理" : shortDay(event.due) + " 提醒"),
        event.files.length && event.files.length + " 个附件"].filter(Boolean);
      const title = event.type === "体重" ? event.weight + " kg" : event.title;
      label.append(el("small", "", meta.join(" · ")), el("strong", "", title));
      if (event.text) label.append(el("span", "cat-excerpt", event.text));
      const date = event.day.startsWith(today.slice(0,4)) ? shortDay(event.day) : event.day;
      row.append(el("time", "", date), label);
      if (event.cost) row.append(el("span", "cat-price", "¥" + event.cost.toFixed(2)));
      row.append(icon("right"));
      list.append(row);
    }
    if (!shown.length) list.append(el("p", "", "可以先记体重、换粮情况或一次支出。"));
  }
  const tools = el("div", "cat-tools");
  if (categories.length) tools.append(filter);
  if (active) tools.append(button("记体重", () => editCatEvent(null, "体重")));
  tools.append(button("记支出", () => editCatEvent(null, "支出")));
  if (!active) tools.append(button("设备维护", () => editCatEvent(null, "维护")));
  panel.append(heading, tools, list);
  renderRows();
  return panel;
}

function catChooser(profiles, events) {
  const strip = el("div", "cat-chooser");
  for (const item of profiles) {
    const card = button("", () => {
      selectedCat = item.id === selectedCat ? "" : item.id;
      catFilter = "";
      renderCats();
    }, "cat-card");
    card.setAttribute("aria-pressed", String(selectedCat === item.id));
    const weights = events.filter(r => r.type === "体重" && r.parent === item.id);
    const latest = weights[0];
    const delta = latest && weights[1] && Number((latest.weight - weights[1].weight).toFixed(3));
    const change = delta ? "  " + (delta > 0 ? "+" : "") + delta : "";
    const details = el("span", "cat-card-copy");
    const fallback = [item.breed, item.birthday].filter(Boolean).join(" · ");
    details.append(el("strong", "", item.title),
      el("small", "", latest ? latest.weight + " kg" + change : fallback || "查看档案"));
    card.append(catPortrait(item), details);
    strip.append(card);
  }
  return strip;
}

function catCare() {
  const panel = el("section");
  const chores = lifeItems("routine", "chore").filter(item => lifeDue(item, today) &&
    (item.section === "猫咪" || /喂猫|猫粮|猫咪|猫砂|铲屎|陪猫|照顾猫|猫房|三只猫/.test(item.title))).sort(byLifeTime);
  panel.append(lifeHeading("今日照顾", "＋ 添加作息", () => lifeEdit({category: "routine", section: "猫咪", title: "照顾猫咪"})));
  for (const item of chores) panel.append(lifeRow(item, today, item.time));
  if (!chores.length) panel.append(el("p", "", "可以添加喂猫、陪猫或清理猫砂的日常作息。"));
  return panel;
}

function renderCats() {
  requireLifeSpace();
  const root = el("section", "cat-space");
  const profiles = catProfiles();
  const active = profiles.find(item => item.id === selectedCat);
  if (!active) selectedCat = "";
  const events = catRecords().filter(item => catEvents.includes(item.type))
    .sort((a,b) => b.day.localeCompare(a.day) || b.updated - a.updated);
  if (profiles.length) root.append(catChooser(profiles, events));
  else {
    const empty = el("div", "cat-start");
    empty.append(catPortrait({}), el("strong", "", "先记下猫咪的名字"), button("批量建档", addCatNames, "life-link"));
    root.append(empty);
  }
  const reminders = catReminders(today);
  for (const item of reminders) {
    const row = el("div", "cat-alert");
    const when = item.due < today ? shortDay(item.due) + " 已到期" : item.due === today ? "今天" : shortDay(item.due);
    const inspect = button(when + "　" + catOwner(item) + " · " + item.title, () => editCatEvent(item));
    inspect.prepend(icon("clock"));
    row.append(inspect, button("已处理", () => runAction(() => saveCat(item, { done: true })), "life-link"));
    root.append(row);
  }
  const layout = el("div", "cat-layout");
  const aside = el("aside");
  if (active) {
    const info = el("section", "cat-bio");
    info.append(lifeHeading(active.title, "编辑档案", () => editCat(active)));
    const bio = [active.sex, active.breed, active.birthday && "生日 " + active.birthday].filter(Boolean);
    if (bio.length) info.append(el("p", "", bio.join(" · ")));
    if (active.diet) info.append(el("p", "", "饮食　" + active.diet));
    if (active.note) info.append(el("p", "", active.note));
    info.append(button("返回全部猫咪", () => { resetCats(); renderCats(); }, "life-link"));
    aside.append(info);
  }
  aside.append(catCare(), catSupplyList());
  layout.append(aside, catEventList(active, events.filter(r => !active || r.parent === active.id)));
  root.append(layout);
  results.replaceChildren(root);
}
