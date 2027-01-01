"use strict";

// Room names remain compatible with the original free-text area. Merely viewing
// a legacy area never writes a room, a purchase or a check-in to storage.
let roomFocus = null;
let cleaningFocus = null;
function roomCatalog() {
  const map = new Map(lifeItems("room").map(r => [r.title, r]));
  for (const item of lifeItems("stock", "chore")) {
    for (const name of item.areas ?? [item.area]) {
      if (name?.trim() && !map.has(name.trim())) map.set(name.trim(), { title: name.trim(), category: "room", order: item.order ?? item.updated });
    }
  }
  return [...map.values()].sort((a,b) => (a.order ?? a.updated) - (b.order ?? b.updated));
}

function lifeRoomNames(item, known) {
  if (item.category === "buy" && item.stockId && !item.checked) {
    const stock = records.find(r => r.kind === "life" && r.category === "stock" && r.id === item.stockId);
    if (stock) return lifeRoomNames(stock);
  }
  if (item.areas) return [...item.areas];
  if (item.area?.trim()) return [item.area.trim()];
  // Older chores used section both for room names and for arbitrary groups.
  // Only match a known room, and preserve an explicit "unassigned" choice.
  if (item.category === "chore" && item.section) {
    const name = item.section.trim();
    if (known ? known.has(name) : roomCatalog().some(r => r.title === name)) return [name];
  }
  return [];
}

function roomFields(item) {
  const rooms = roomCatalog();
  const before = lifeRoomNames(item);
  const names = [...new Set([...rooms.map(r => r.title), ...before])];
  if (item.category === "chore") {
    const area = field("area", "所属房间", "text", before[0] || "", false, true);
    area.placeholder = "选择或输入房间名，可留空";
    const list = el("datalist");
    list.id = "room-names";
    list.append(...names.map(name => new Option(name, name)));
    area.setAttribute("list", list.id);
    recordFields.append(list);
    return () => {
      const name = area.value.trim();
      return { area: name, areas: name ? [name] : [] };
    };
  }
  const group = el("fieldset", "room-picker full");
  group.append(el("legend", "", "关联房间 · 可多选"));
  const options = el("div");
  const boxes = names.map(name => {
    const label = el("label");
    const box = el("input");
    box.type = "checkbox";
    box.value = name;
    box.checked = before.includes(name);
    label.append(box, el("span", "", name));
    options.append(label);
    return box;
  });
  const extra = el("input");
  extra.type = "text";
  extra.placeholder = "或输入新房间名";
  extra.setAttribute("aria-label", "新房间名");
  group.append(options, extra);
  recordFields.append(group);
  return () => {
    const areas = boxes.filter(box => box.checked).map(box => box.value);
    const name = extra.value.trim();
    if (name && !areas.includes(name)) areas.push(name);
    return { areas, area: areas[0] || "" };
  };
}

function openRoom(name) {
  requireLifeSpace();
  roomFocus = name;
  if (section === "rooms") {
    renderRooms();
    window.scrollTo(0, 0);
  } else location.hash = "rooms";
}

function roomUpdate(item, patch) {
  if (!item.id) return newLifeRecord({ category: "room", title: item.title, order: item.order, ...patch });
  if (records.find(r => r.id === item.id)?.updated !== item.updated) {
    throw new Error("记录已变动，请重新打开再修改。");
  }
  const updated = { ...item, ...patch, updated: Math.max(Date.now(), item.updated + 1) };
  validateLife(updated);
  return updated;
}

function editRoom(item = {}) {
  requireLifeSpace();
  const oldName = item.title;
  const catalog = roomCatalog();
  const index = oldName ? catalog.findIndex(r => r.title === oldName) : catalog.length;
  const slots = catalog.length + (oldName ? 0 : 1);
  beginDialog(oldName ? "编辑房间" : "添加房间", "保存", async data => {
    requireLifeSpace();
    const title = data.title.trim();
    const current = roomCatalog();
    if (current.length !== catalog.length || current.some((r,i) => r.title !== catalog[i].title || r.id !== catalog[i].id)) {
      throw new Error("房间列表已变化，请重新打开。");
    }
    if (current.some(r => r.title === title && title !== oldName)) throw new Error("已经有这个房间了，请换个名称。");
    const batch = [];
    const position = Number(data.position);
    const changed = { title, note: data.note.trim() };
    if (position === index) {
      batch.push(roomUpdate(item, changed));
    } else {
      // A deliberate reorder can assign a position to a previously implicit
      // room. No life item outside the room directory needs a new sort key.
      if (oldName) current.splice(index, 1);
      current.splice(position, 0, item);
      current.forEach((r, order) => {
        if (r === item || r.order !== order) batch.push(roomUpdate(r, { ...(r === item ? changed : {}), order }));
      });
    }
    if (oldName && oldName !== title) {
      const known = new Set(catalog.map(r => r.title));
      for (const row of lifeItems("stock", "chore", "buy")) {
        if (row.category === "buy" && row.checked) continue;
        const names = lifeRoomNames(row, known);
        if (!names.includes(oldName)) continue;
        const areas = names.map(n => n === oldName ? title : n);
        batch.push(roomUpdate(row, { areas, area: areas[0] }));
      }
    }
    await persist(batch);
    if (group !== "personal") return;
    if (oldName && roomFocus === oldName) roomFocus = title;
    refreshView();
  });
  field("title", "房间名称", "text", oldName || "", true, true).placeholder = "例如厨房、卫生间";
  field("position", "显示顺序", Array.from({length: slots}, (_,i) => [String(i), "第 " + (i+1) + " 个房间"]),
    String(index), true, true);
  field("note", "备注", "textarea", item.note || "", false, true);
  if (oldName) {
    recordFields.append(el("small", "full", "改名会同步更新关联物资、待买清单和家务的房间名。"));
    if (item.id) recordFields.append(button("移入回收站", () => removeRoom(item), "danger-link"));
  }
  recordDialog.showModal();
}

async function removeRoom(room) {
  requireLifeSpace();
  const linked = () => lifeItems("stock", "chore").some(r => lifeRoomNames(r).includes(room.title));
  if (linked()) {
    message(recordDialog.open ? editorError : $("#notice"), "这个房间还有物资或家务。请先在对应记录中更改或移除房间关联。");
    if (drawer.open) drawer.close();
    return;
  }
  if (!await ask("移除空房间？", "「" + room.title + "」可以在回收站恢复。", "移入回收站", true)) return;
  await runAction(async () => {
    requireLifeSpace();
    if (linked()) throw new Error("请先解除房间内的物资和家务关联。");
    await persist([roomUpdate(room, { removed: true })]);
    if (recordDialog.open) recordDialog.close();
    if (roomFocus === room.title) roomFocus = null;
  });
}

// Use each stock ID once in whole-house counts and share inspection dates.
function roomData() {
  const rooms = roomCatalog();
  const byName = new Map(rooms.map(room => [room.title, { room, stock: [], chores: [] }]));
  const stock = lifeItems("stock");
  const chores = lifeItems("chore");
  for (const item of [...stock, ...chores]) {
    const names = lifeRoomNames(item, byName);
    if (!names.length && !byName.has("")) byName.set("", { room: { title: "" }, stock: [], chores: [] });
    for (const name of names.length ? names : [""]) {
      byName.get(name)[item.category === "stock" ? "stock" : "chores"].push(item);
    }
  }
  const plans = roomChoreSet(chores, today);
  for (const row of byName.values()) {
    const ids = new Set(row.chores.map(r => r.id));
    for (const [key, list] of Object.entries(plans)) row[key] = list.filter(r => ids.has(r.id));
    row.consumables = row.stock.filter(isRoomConsumable);
  }
  return { byName, stock, ...plans, pending: lifeItems("buy").filter(r => !r.checked) };
}

function isRoomConsumable(item) {
  return !item.wish && item.stockType === "consumable";
}

function inspectionDay(item) {
  return (item.inspections || []).reduce((latest, day) => day <= today && latest < day ? day : latest, "");
}

function needsInspection(item) {
  return inspectionDay(item) < lifeWeek(today).monday;
}

async function inspectSupplies(items) {
  requireLifeSpace();
  const changes = items.filter(needsInspection).map(item =>
    roomUpdate(item, { inspections: [...(item.inspections || []), today] }));
  if (changes.length) await persist(changes);
}

function supplySummary(stock) {
  const base = stock.filter(r => !r.wish);
  const count = status => base.filter(r => stockStatus(r) === status).length;
  const low = count("low"), empty = count("empty"), ready = count("ready");
  const unknown = base.length - low - empty - ready;
  const hints = [empty && empty + " 件缺少", low && low + " 件快用完", unknown && unknown + " 件待设置"].filter(Boolean);
  return { low, empty, unknown, wishes: stock.length - base.length,
    caption: hints.join(" · ") || (base.length ? "已配齐" : "尚无常备物资"),
    ratio: base.length ? (ready + low) + " / " + base.length : "—" };
}

function choreSummary(list) {
  const done = list.filter(r => roomChoreMarked(r, today)).length;
  const skipped = list.filter(r => choreSkipped(r, today)).length;
  const left = list.length - done - skipped;
  return { done, skipped, left, ratio: list.length ? done + " / " + list.length : "—",
    caption: [left ? "待做 " + left : list.length ? "已处理" : "暂无安排", skipped && "跳过 " + skipped].filter(Boolean).join(" · ") };
}

function roomLink(label, glyph, action, style = "life-link") {
  const link = button(label, action, style);
  link.prepend(icon(glyph));
  return link;
}

function quickRestock() {
  requireLifeSpace();
  const input = el("input");
  input.type = "search";
  input.placeholder = "输入物资或房间名";
  input.setAttribute("aria-label", input.placeholder);
  const list = el("div", "life-rooms room-quick");
  const stock = lifeItems("stock").filter(r => !r.wish).sort((a,b) => b.updated - a.updated);
  const pending = lifeItems("buy").filter(r => !r.checked);
  function show() {
    list.replaceChildren();
    const q = input.value.trim().toLowerCase();
    const matches = stock.filter(r => [r.title, ...lifeRoomNames(r)].join(" ").toLowerCase().includes(q));
    for (const item of matches) list.append(stockItemRow(item, pending, () => { drawer.close(); openShopping(); }));
    if (!matches.length) list.append(el("p", "", "没有匹配的常备物资。"));
  }
  input.oninput = show;
  show();
  const add = roomLink("添加物资", "plus", () => {
    drawer.close();
    lifeEdit({ category: "stock", title: input.value.trim() });
  });
  showDrawer("物资补货", input, add, list);
  input.focus();
}

function roomTitle(title, subtitle, ...buttons) {
  const header = el("header", "room-header");
  const words = el("div");
  words.append(el("h1", "", title));
  if (subtitle) words.append(el("small", "", subtitle));
  const controls = el("div", "room-actions");
  controls.append(...buttons);
  header.append(words, controls);
  return header;
}

function roomNumbers(rows, targets) {
  const bar = el("div", "room-numbers");
  for (const [label, value, hint, warn] of rows) {
    const target = targets?.[bar.childElementCount];
    const cell = target ? button("", () => {
      target.scrollIntoView({ block: "start" });
      target.tabIndex = -1;
      target.focus({ preventScroll: true });
    }) : el("div");
    cell.append(el("span", "", label), el("strong", "", value), el("small", warn ? "room-warn" : "", hint));
    bar.append(cell);
  }
  return bar;
}

function roomStats(stock, daily, weekly, targets) {
  const s = supplySummary(stock);
  const d = choreSummary(daily), w = choreSummary(weekly);
  return roomNumbers([
    ["常备物资", s.ratio, s.caption, s.empty || s.low],
    ["未来添置", s.wishes + " 件", "不计入常备"],
    ["今日事务", d.ratio, d.caption],
    ["本周大扫除", w.ratio, w.caption],
  ], targets);
}

function roomTools() {
  const bar = el("div", "room-tools");
  bar.append(roomLink("全屋大扫除", "broom", () => { location.hash = "cleaning"; }),
    roomLink("物品库", "box", () => {
      stockView.category = "stock";
      Object.assign(stockView.stock, { area: "", query: "", section: "", scope: "", unchecked: false });
      location.hash = "pantry";
    }), roomLink("待买清单", "bag", openShopping));
  return bar;
}

function roomOverview(main, data) {
  const { stock, byName, daily, weekly } = data;
  const tools = roomTools();
  tools.append(roomLink("添加房间", "plus", () => editRoom(), "primary"));
  main.append(roomTitle("我的家", shortDay(today) + " · " + (byName.size - Number(byName.has(""))) + " 个房间", tools));
  if (!byName.size) {
    const empty = el("section", "room-empty");
    empty.append(icon("home"), el("h2", "", "从一个房间开始"),
      el("p", "", "添加第一个房间，记下需要的物资和每天、每周要做的事。"));
    main.append(empty);
    return;
  }
  main.append(roomStats(stock, daily, weekly));
  const head = lifeHeading("房间目录", "物资补货", quickRestock);
  head.lastChild.prepend(icon("search"));
  main.append(head);
  const directory = el("div", "room-directory");
  const labels = el("div", "room-labels");
  for (const text of ["房间", "常备物资", "未来添置", "今日事务", "本周大扫除"]) labels.append(el("span", "", text));
  directory.append(labels);
  for (const { room, stock, daily, weekly } of byName.values()) {
    const name = room.title || "未分房间";
    const row = el("div", "room-directory-line");
    const enter = button("", () => openRoom(room.title), "room-enter");
    enter.setAttribute("aria-label", "进入" + name);
    const supply = supplySummary(stock);
    const title = el("span", "room-name");
    title.append(icon(room.title ? "home" : "folder"), el("strong", "", name));
    const supplies = el("span", "room-supply");
    supplies.append(el("span", "", supply.ratio), el("small", supply.low || supply.empty ? "room-warn" : "", supply.caption));
    enter.append(title, supplies);
    const d = choreSummary(daily), w = choreSummary(weekly);
    for (const [label, value, skip] of [["想添置", supply.wishes + " 件"], ["今日", d.ratio, d.skipped],
        ["本周", w.ratio, w.skipped]]) {
      const cell = el("span", "room-count", value);
      cell.prepend(el("small", "", label));
      if (skip) cell.append(el("small", "room-skip", "跳过 " + skip));
      enter.append(cell);
    }
    enter.append(icon("right"));
    row.append(enter);
    if (room.title) {
      const edit = roomLink("", "pencil", () => editRoom(room), "room-pencil");
      edit.setAttribute("aria-label", "编辑房间 " + name);
      edit.title = "编辑名称和顺序";
      row.append(edit);
    }
    directory.append(row);
  }
  main.append(directory, el("p", "life-foot", "全屋按物资去重。快用完的物资仍计为已有，旧物品可点名称补充类型与状态。"));
}

function roomSection(title, label, action) {
  const block = el("section", "room-block");
  const top = lifeHeading(title, label, action);
  if (label) top.lastChild.prepend(icon("plus"));
  block.append(top);
  return block;
}

function roomHeading(label, count) {
  const head = el("h3", "room-subhead", label);
  if (count !== undefined) head.append(el("span", "", count));
  return head;
}

function roomDetail(main, row, pending) {
  const {room, stock, daily, weekly, later, consumables} = row;
  const { title: area } = room;
  const back = roomLink("全部房间", "left", () => openRoom(null));
  const tools = roomTools();
  if (area) tools.prepend(roomLink("编辑房间", "pencil", () => editRoom(room)));
  main.append(back, roomTitle(area || "未分房间", area ? room.note : "点名称编辑，在表单中选择所属房间。", tools));
  const columns = el("div", "room-columns");
  const left = el("div"), right = el("div");
  const work = roomSection("房间事务", "添加家务", () => lifeEdit({ category:"chore", area, cycle:"每日" }));
  for (const [title, list, cycle] of [["今日维护", daily, "每日"], ["本周大扫除", weekly, "周末"], ["其他周期与规则", later, "每月"]]) {
    const heading = roomHeading(title, list.length);
    const add = roomLink("", "plus", () => lifeEdit({ category: "chore", area, cycle }), "life-link");
    add.setAttribute("aria-label", "添加" + title);
    heading.append(add);
    work.append(heading);
    if (list.length) work.append(...list.map(item => roomChoreRow(item, today)));
    else work.append(el("p", "room-muted", cycle === "每月" ? "长期维护、其他日期和暂停的家务会列在这里。" : "暂无安排"));
  }
  left.append(work);
  const stockList = roomSection("常备物资", "添加物资", () => lifeEdit({ category:"stock", area }));
  if (consumables.length) {
    const checked = consumables.length - consumables.filter(needsInspection).length;
    const go = roomLink("本周消耗品已检查 " + checked + " / " + consumables.length, "check", () => openCleaning(area));
    stockList.append(go);
  }
  for (const [key, label] of [["consumable","消耗品"], ["durable","耐用品"], [undefined,"待设置"]]) {
    const group = stock.filter(item => !item.wish && item.stockType === key);
    if (!group.length) continue;
    stockList.append(roomHeading(label, group.length));
    if (!key) stockList.append(el("p", "room-muted", "点物品名称选择类型和当前状态。原来的核对记录仍保留在物品库。"));
    stockList.append(...group.map(item => stockItemRow(item, pending, openShopping)));
  }
  if (!stock.some(item => !item.wish)) stockList.append(el("p", "room-muted", "添加常用物资，遇到同名物品可直接关联。"));
  const wishes = roomSection("未来添置", "添加心愿", () => lifeEdit({ category:"stock", area, wish:true, stockType:"durable" }));
  const future = stock.filter(item => item.wish);
  if (future.length) wishes.append(...future.map(item => stockItemRow(item, pending, openShopping)));
  else wishes.append(el("p", "room-muted", "记下以后想添置的东西，决定购买时再加入待买。"));
  right.append(stockList, wishes);
  columns.append(left, right);
  main.append(roomStats(stock, daily, weekly, [stockList, wishes, ...work.querySelectorAll(".room-subhead")]));
  const short = stock.filter(item => ["low", "empty"].includes(stockStatus(item)));
  const late = [...work.querySelectorAll(".chore-late:not(.chore-skipped) .life-name")];
  if (short.length || late.length) {
    const attention = el("div", "room-attention");
    attention.append(el("strong", "", "需要关注"));
    for (const item of short) attention.append(button(item.title + " · " + stockLabel(item), () => lifeEdit(item), "life-link"));
    for (const item of late) attention.append(button(item.firstChild.textContent + " · 已超期", () => item.scrollIntoView({block:"center"}), "life-link"));
    main.append(attention);
  }
  main.append(el("p", "room-edit-tip", "点上方数字跳到清单，点名称编辑。"), columns);
}

function renderRooms() {
  const main = el("section", "life-rooms");
  const data = roomData();
  const row = data.byName.get(roomFocus);
  if (row) roomDetail(main, row, data.pending);
  else {
    roomFocus = null;
    roomOverview(main, data);
  }
  results.replaceChildren(main);
}

function openCleaning(name) {
  lifeOpen.add("clean-" + name);
  cleaningFocus = name;
  location.hash = "cleaning";
}

function inspectionCaption(consumables) {
  if (!consumables.length) return "无消耗品";
  const left = consumables.filter(needsInspection);
  const last = consumables.map(inspectionDay).sort()[0];
  return left.length ? "待查 " + left.length + " 件 · " + (last ? "上次 " + shortDay(last) : "未全部检查") :
    "本周已检查 · " + shortDay(last);
}

function inspectionEditor(items) {
  requireLifeSpace();
  const monday = lifeWeek(today).monday;
  beginDialog("调整本周检查记录", "保存", async () => {
    requireLifeSpace();
    const changes = boxes.flatMap(([item, box]) => {
      if (box.checked === !needsInspection(item)) return [];
      const inspections = (item.inspections || []).filter(d => d < monday || d > today);
      if (box.checked) inspections.push(today);
      return [roomUpdate(item, { inspections })];
    });
    if (changes.length) await persist(changes);
    refreshView();
  });
  recordFields.append(el("p", "full", "只修改本周检查记录。共用物资的检查结果在关联房间同步生效。"));
  const boxes = items.map(item => [item, field(item.id, item.title, "checkbox", !needsInspection(item), false, true)]);
  recordDialog.showModal();
}

function cleaningGroup(row, pending, expand) {
  const {room, weekly, consumables} = row;
  const name = room.title;
  const title = name || "未分房间";
  const summary = choreSummary(weekly);
  const key = "clean-" + name;
  const details = el("details", "clean-room");
  const head = el("summary");
  const todo = weekly.length ? summary.caption : "没有到期家务";
  head.append(icon("right"), el("strong", "", title), el("span", "", todo),
    el("span", "", inspectionCaption(consumables)));
  details.append(head);
  details.open = lifeOpen.has(key) || expand;
  details.ontoggle = () => {
    if (!details.isConnected) return;
    if (details.open) lifeOpen.add(key);
    else lifeOpen.delete(key);
  };
  const body = el("div", "clean-content");
  function fill() {
    if (body.childElementCount) return;
    const work = roomSection("本周家务", "添加家务", () => lifeEdit({category:"chore", area:name, cycle:"周末"}));
    if (weekly.length) work.append(...weekly.map(item => roomChoreRow(item, today)));
    else work.append(el("p", "room-muted", "本周没有到期的清洁事务。"));
    work.append(roomLink("查看房间", "home", () => openRoom(name)));
    const check = roomSection("消耗品检查", "添加消耗品", () =>
      lifeEdit({category:"stock", area:name, stockType:"consumable"}));
    const left = consumables.filter(needsInspection);
    if (consumables.length) {
      for (const item of consumables) {
        const line = stockItemRow(item, pending, openShopping);
        if (!needsInspection(item)) {
          const label = el("small", "inspection-checked", "本周已查");
          line.querySelector(".stock-info").append(label);
        }
        check.append(line);
      }
      const controls = el("div", "room-actions");
      if (left.length) {
        const confirm = button("确认本房间消耗品已检查", () => {
          confirm.disabled = true;
          runAction(() => inspectSupplies(left)).finally(() => { confirm.disabled = false; });
        }, "primary");
        controls.append(confirm);
      } else controls.append(el("strong", "", "本周已检查"));
      if (left.length < consumables.length) {
        controls.append(button("调整检查记录", () => inspectionEditor(consumables), "life-link"));
      }
      check.append(controls);
    } else check.append(el("p", "room-muted", "仅检查常备消耗品，耐用品和未来添置无需检查。"));
    body.append(work, check);
  }
  details.addEventListener("toggle", () => { if (details.open) fill(); });
  if (details.open) fill();
  details.append(body);
  return details;
}

function renderCleaning() {
  const data = roomData();
  const { monday } = lifeWeek(today);
  const main = el("section", "life-rooms");
  const list = data.weekly;
  const {done, skipped, left} = choreSummary(list);
  const stock = data.stock.filter(isRoomConsumable);
  const checked = stock.length - stock.filter(needsInspection).length;
  main.append(roomTitle("全屋大扫除", shortDay(monday) + " 至 " + shortDay(addDays(monday, 6)),
    roomLink("我的家", "home", () => openRoom(null)), roomLink("家务轮值", "list", () => { houseFilter = "本周"; pickedDay = ""; location.hash = "house"; }),
    roomLink("添加周期家务", "plus", () => lifeEdit({category:"chore", cycle:"周末"}), "primary")));
  main.append(roomNumbers([
    ["本周已完成", done, "共 " + list.length + " 项家务"], ["已跳过", skipped, "仅本次生效"],
    ["还要做", left, left ? "可提前完成" : "没有待做家务"], ["消耗品已查", checked + " / " + stock.length, "共用物资只查一次"]
  ]));
  const rows = [...data.byName.values()];
  if (!rows.length) main.append(el("p", "room-muted", "先添加一项周期家务，或去「我的家」添加房间与消耗品。"));
  let target;
  for (const row of rows) {
    const details = cleaningGroup(row, data.pending, rows.length === 1);
    if (cleaningFocus === row.room.title) target = details;
    main.append(details);
  }
  main.append(el("p", "life-foot", "每周从周一开始。清洁和检查分别记录，已提前做过的家务无需重复。"));
  results.replaceChildren(main);
  cleaningFocus = null;
  target?.scrollIntoView({ block: "start" });
}
