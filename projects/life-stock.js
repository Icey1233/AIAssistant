"use strict";

// Keep filters in this tab only. A save rebuilds the whole workspace.
const stockView = {
  category: "stock",
  stock: { area: "", section: "", query: "", scope: "", unchecked: false },
  buy: { area: "", section: "", query: "" },
  rooms: new Set(),
  showPurchased: false,
};

const stockTypes = { consumable: "消耗品", durable: "耐用品" };

function stockStates(type) {
  if (type === "consumable") return [["ready", "已有"], ["low", "即将用完"], ["empty", "已用完"]];
  return [["ready", "已有"], ["empty", "缺少"]];
}

function stockLabel(item) {
  if (item.wish) return "未来添置";
  return stockStates(item.stockType).find(([key]) => key === stockStatus(item))?.[1] || "待设置";
}

function stockFields(item, title) {
  const buying = item.category === "buy";
  let separate = false;
  let selected;
  const panel = el("div", "full stock-match-choice");
  const matches = () => {
    const name = title.value.trim().toLowerCase();
    return !item.id && name ? lifeItems("stock").filter(r => r.title.trim().toLowerCase() === name) : [];
  };
  function showMatches() {
    separate = false;
    const same = matches();
    panel.hidden = !same.length;
    panel.replaceChildren();
    if (!same.length) return;
    panel.append(el("strong", "", buying ? "物品库里已有同名物资" : "家里已有同名物资"),
      el("small", "", buying ? "关联后，买到时会同步物资状态。" : "关联只增加房间，沿用已有物资的状态和信息。"));
    for (const stock of same) {
      const row = el("div");
      const link = button(buying ? "关联并加入待买" : "关联现有物资", () => {
        selected = stock;
        recordForm.requestSubmit();
        selected = null;
      }, "life-link");
      const rooms = lifeRoomNames(stock).join("、") || "未分房间";
      row.append(el("span", "", [rooms, stock.place, stockTypes[stock.stockType], stockLabel(stock)].filter(Boolean).join(" · ")), link);
      panel.append(row);
    }
    const add = button(buying ? "单独添加待买" : "单独添加一份", () => {
      separate = true;
      panel.replaceChildren(el("small", "", "将单独保存，不影响已有物资。"), button("重新选择", showMatches, "life-link"));
    }, "life-link");
    panel.append(add);
  }
  if (!item.id) {
    title.parentElement.after(panel);
    title.addEventListener("input", showMatches);
    showMatches();
  }
  let wish, type, state;
  if (!buying) {
    wish = field("wish", "配置", [["0", "常备物资"], ["1", "未来添置"]], item.wish ? "1" : "0");
    const types = Object.entries(stockTypes);
    if (item.id && !item.stockType) types.unshift(["", "待设置"]);
    type = field("stockType", "物资类型", types, item.stockType);
    state = field("stockState", "物资状态", [], "");
    function updateChoices(value) {
      const choices = stockStates(type.value);
      if (item.id && !item.stockState && !item.wish) choices.unshift(["", "待设置"]);
      options(state, choices, value);
      state.disabled = state.parentElement.hidden = wish.value === "1";
    }
    type.onchange = wish.onchange = () => updateChoices(state.value);
    updateChoices(item.stockState);
  }
  return data => {
    if (selected) return selected;
    if (!separate && matches().length) {
      panel.scrollIntoView({ block: "center" });
      throw new Error("已有同名物资，请选择关联或单独添加。");
    }
    if (buying) return;
    data.wish = wish.value === "1";
    // Legacy rows stay unclassified until the owner chooses their type or status.
    if (!type.value) delete data.stockType;
    if (!state.value) delete data.stockState;
  };
}

function lifeStock(items, category = stockView.category) {
  const root = el("section", "life-stock");
  const stock = items.filter((item) => item.category === "stock");
  const purchases = items.filter((item) => item.category === "buy").sort((a, b) => b.updated - a.updated);
  const pending = purchases.filter((item) => !item.checked);
  const buying = category === "buy";
  stockView.category = buying ? "buy" : "stock";
  const data = buying ? purchases : stock;
  const filter = stockView[stockView.category];

  function switchTab(next) {
    root.replaceWith(lifeStock(items, next));
  }

  const header = el("header");
  for (const [key, title, count] of [["stock", "物品库", stock.length], ["buy", "待买", pending.length]]) {
    const tab = button(title, () => switchTab(key), "stock-tab");
    tab.setAttribute("aria-pressed", String(key === stockView.category));
    tab.append(el("span", "", count));
    header.append(tab);
  }
  const add = button(buying ? "添加待买" : "添加物品", () => lifeEdit({
    category: stockView.category, area: filter.area, section: filter.section,
  }), "primary");
  add.prepend(icon("plus"));
  header.append(add);

  const toolbar = el("div", "stock-filters");
  const roomsLink = button("我的家", () => openRoom(null), "life-link stock-home");
  roomsLink.prepend(icon("home"));
  const searchBox = el("label", "search");
  const search = el("input");
  search.type = "search";
  search.autocomplete = "off";
  search.placeholder = "搜物品、房间、存放位置或备注";
  search.setAttribute("aria-label", search.placeholder);
  search.value = filter.query;
  search.oninput = () => {
    filter.query = search.value;
    renderList();
  };
  searchBox.append(icon("search"), search);
  toolbar.append(searchBox);

  const roomsByItem = new Map(data.map(item => [item, lifeRoomNames(item)]));
  const areas = [...new Set([...roomsByItem.values()].flat())];
  if (!areas.includes(filter.area)) filter.area = "";
  const area = selectBox("按房间筛选", [["", "全部房间"], ...areas], filter.area, (value) => {
    filter.area = value;
    filter.section = "";
    updateSections();
    renderList();
  });
  const section = selectBox("按分组筛选", [], "", (value) => {
    filter.section = value;
    renderList();
  });
  function updateSections() {
    const local = data.filter((item) => !filter.area || roomsByItem.get(item).includes(filter.area));
    const sections = [...new Set(local.map((item) => item.section).filter(Boolean))];
    if (!sections.includes(filter.section)) filter.section = "";
    options(section, [["", "全部分组"], ...sections], filter.section);
    section.hidden = !sections.length;
  }
  updateSections();
  if (areas.length) toolbar.append(area);
  toolbar.append(section);
  if (!buying) {
    const scope = selectBox("按物资筛选", [["", "全部物资"], ["regular", "常备物资"], ["short", "待补货"],
      ...Object.entries(stockTypes), ["wish", "未来添置"], ["unset", "待设置"]], filter.scope, value => {
      filter.scope = value;
      renderList();
    });
    toolbar.append(scope);
    const only = button("只看未核对", () => {
      filter.unchecked = !filter.unchecked;
      only.setAttribute("aria-pressed", String(filter.unchecked));
      renderList();
    }, "stock-only");
    only.setAttribute("aria-pressed", String(filter.unchecked));
    toolbar.append(only);
  }

  toolbar.append(roomsLink);
  const list = el("div", "stock-list");
  function itemRow(item) {
    return stockItemRow(item, pending, () => {
      Object.assign(stockView.buy, { query: "", area: "", section: "" });
      switchTab("buy");
    }, true);
  }
  function renderList() {
    const words = filter.query.toLowerCase().split(/\s+/).filter(Boolean);
    const shown = data.filter((item) => {
      if (filter.area && !roomsByItem.get(item).includes(filter.area)) return false;
      if (filter.scope === "wish" && !item.wish) return false;
      if (filter.scope === "regular" && item.wish) return false;
      if (filter.scope === "short" && !["low", "empty"].includes(stockStatus(item))) return false;
      if (filter.scope === "unset" && item.stockType && (item.wish || stockStatus(item))) return false;
      if (Object.hasOwn(stockTypes, filter.scope) && filter.scope !== item.stockType) return false;
      if (filter.section && filter.section !== item.section) return false;
      if (filter.unchecked && item.checked) return false;
      if (!words.length) return true;
      const text = [...roomsByItem.get(item), item.section, item.title, item.note, item.place,
        stockTypes[item.stockType], buying ? "" : stockLabel(item)].join(" ").toLowerCase();
      return words.every((word) => text.includes(word));
    });
    list.replaceChildren();
    const filtered = Boolean(filter.area || filter.section || filter.scope || filter.unchecked || words.length);
    if (filtered) {
      const summary = el("div", "stock-match");
      summary.append(el("span", "", "匹配 " + shown.length + " 项"), button("清除筛选", () => {
        filter.area = filter.section = filter.query = filter.scope = "";
        filter.unchecked = false;
        switchTab(stockView.category);
      }));
      list.append(summary);
    }
    if (!shown.length && filtered) list.append(el("p", "stock-quiet", "没有符合条件的记录。"));
    if (buying) {
      const open = shown.filter((item) => !item.checked);
      const bought = shown.filter((item) => item.checked);
      if (!open.length && !filtered) list.append(el("p", "stock-quiet", "暂时没有要买的东西。"));
      for (const item of open) list.append(itemRow(item));
      if (bought.length) {
        const done = el("details");
        done.open = stockView.showPurchased || Boolean(words.length);
        done.ontoggle = () => { if (!words.length) stockView.showPurchased = done.open; };
        done.append(el("summary", "", "已买 · " + bought.length), ...bought.map(itemRow));
        list.append(done);
      }
      return;
    }
    if (!shown.length && !filtered) list.append(el("p", "stock-quiet", "从一个房间开始，记下常用物品放在哪里。"));
    const rooms = new Map();
    for (const item of shown) {
      const names = roomsByItem.get(item);
      const name = filter.area || (names.length > 1 ? "多房间共用" : names[0] || "未分房间");
      if (!rooms.has(name)) rooms.set(name, []);
      rooms.get(name).push(item);
    }
    for (const [name, roomItems] of rooms) {
      const room = el("details");
      const autoOpen = filtered || rooms.size === 1;
      room.open = autoOpen || stockView.rooms.has(name);
      const summary = el("summary");
      const examples = roomItems.slice(0, 3).map((r) => r.title).join("、");
      summary.append(el("strong", "", name), el("span", "stock-examples", examples),
        el("span", "", "已核对 " + roomItems.filter((r) => r.checked).length + " / " + roomItems.length));
      room.append(summary);
      function showItems() {
        if (room.childElementCount > 1) return;
        let lastSection = "";
        for (const item of roomItems) {
          const group = item.section || "";
          if (group !== lastSection) room.append(el("h4", "", group || "未分组"));
          lastSection = group;
          room.append(itemRow(item));
        }
      }
      room.ontoggle = () => {
        if (room.open) showItems();
        if (autoOpen) return;
        if (room.open) stockView.rooms.add(name);
        else stockView.rooms.delete(name);
      };
      if (room.open) showItems();
      list.append(room);
    }
  }

  root.append(header, toolbar, list);
  renderList();
  return root;
}

function stockItemRow(item, pending, openBuy, verify = false) {
  const buying = item.category === "buy";
  const row = el("div", "stock-row");
  async function save(control, action) {
    control.disabled = true;
    try {
      await action();
    } catch (error) {
      if (control.type === "checkbox") control.checked = Boolean(item.checked);
      else if (control.tagName === "SELECT") control.value = stockStatus(item);
      message($("#notice"), error.message);
    } finally {
      control.disabled = false;
    }
  }
  if (verify || buying) {
    const mark = el("label");
    const tick = el("input");
    tick.type = "checkbox";
    tick.checked = Boolean(item.checked);
    tick.setAttribute("aria-label", (buying ? "已买 " : "已核对 ") + item.title);
    tick.onchange = () => save(tick, () => lifeUpdate(item, { checked: tick.checked }));
    mark.append(tick);
    row.append(mark);
  }
  const info = button("", () => lifeEdit(item), "stock-info");
  info.title = "编辑 · " + item.title;
  info.append(el("strong", "", item.title));
  const rooms = lifeRoomNames(item);
  const meta = [!buying && (stockTypes[item.stockType] || "未分类型"),
    !buying && item.wish && "未来添置", (rooms.length > 1 || buying) && rooms.join("、"),
    (buying || !verify) && item.section, item.place].filter(Boolean);
  if (meta.length) info.append(el("span", "", meta.join(" · ")));
  row.append(info);
  if (item.note) row.append(el("small", "stock-note", item.note));
  if (!buying) {
    if (!item.wish) {
      let state;
      if (item.stockType) {
        const choices = stockStates(item.stockType);
        if (!stockStatus(item)) choices.unshift(["", "待设置"]);
        state = selectBox("物资状态 · " + item.title, choices, stockStatus(item), value => {
          if (value) save(state, () => lifeUpdate(item, { stockState: value }));
        });
      } else {
        state = button(stockLabel(item), () => lifeEdit(item));
        state.title = "编辑并设置物资类型";
      }
      state.className = "stock-state";
      state.dataset.status = stockStatus(item);
      row.append(state);
    }
    const queued = pending.some(r => r.stockId === item.id);
    const buy = button(queued ? "已在待买" : "加入待买", () => {
      if (queued) openBuy();
      else save(buy, () => lifeBuy(item));
    }, "stock-buy");
    buy.setAttribute("aria-label", item.title + " · " + buy.textContent);
    buy.prepend(icon(queued ? "check" : "plus"));
    row.append(buy);
  }
  return row;
}
