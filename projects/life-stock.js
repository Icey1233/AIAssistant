"use strict";

// Keep filters in this tab only. A save rebuilds the whole workspace.
const stockView = {
  category: "stock",
  stock: { area: "", section: "", query: "", unchecked: false },
  buy: { area: "", section: "", query: "" },
  rooms: new Set(),
  showPurchased: false,
};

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

  const areas = [...new Set(data.map((item) => item.area).filter(Boolean))];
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
    const local = data.filter((item) => !filter.area || item.area === filter.area);
    const sections = [...new Set(local.map((item) => item.section).filter(Boolean))];
    if (!sections.includes(filter.section)) filter.section = "";
    options(section, [["", "全部分组"], ...sections], filter.section);
    section.hidden = !sections.length;
  }
  updateSections();
  if (areas.length) toolbar.append(area);
  toolbar.append(section);
  if (!buying) {
    const only = button("只看未核对", () => {
      filter.unchecked = !filter.unchecked;
      only.setAttribute("aria-pressed", String(filter.unchecked));
      renderList();
    }, "stock-only");
    only.setAttribute("aria-pressed", String(filter.unchecked));
    toolbar.append(only);
  }

  const list = el("div", "stock-list");
  function renderList() {
    const words = filter.query.toLowerCase().split(/\s+/).filter(Boolean);
    const shown = data.filter((item) => {
      if (filter.area && filter.area !== item.area) return false;
      if (filter.section && filter.section !== item.section) return false;
      if (filter.unchecked && item.checked) return false;
      if (!words.length) return true;
      const text = [item.area, item.section, item.title, item.note, item.place].join(" ").toLowerCase();
      return words.every((word) => text.includes(word));
    });
    list.replaceChildren();
    const filtered = Boolean(filter.area || filter.section || filter.unchecked || words.length);
    if (filtered) {
      const summary = el("div", "stock-match");
      summary.append(el("span", "", "匹配 " + shown.length + " 项"), button("清除筛选", () => {
        filter.area = filter.section = filter.query = "";
        filter.unchecked = false;
        switchTab(stockView.category);
      }));
      list.append(summary);
    }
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
      const name = item.area || "未分房间";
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

  function itemRow(item) {
    const row = el("div", "stock-row");
    const mark = el("label");
    const tick = el("input");
    tick.type = "checkbox";
    tick.checked = Boolean(item.checked);
    tick.setAttribute("aria-label", (buying ? "已买 " : "已核对 ") + item.title);
    tick.onchange = () => save(tick, () => lifeUpdate(item, { checked: tick.checked }));
    mark.append(tick);
    const info = button("", () => lifeEdit(item), "stock-info");
    info.title = "编辑 · " + item.title;
    info.append(el("strong", "", item.title));
    const place = [buying && item.area, buying && item.section, item.place].filter(Boolean);
    if (place.length) info.append(el("span", "", place.join(" · ")));
    row.append(mark, info);
    if (item.note) row.append(el("small", "stock-note", item.note));
    if (!buying) {
      const queued = pending.some((r) => r.stockId === item.id);
      const buy = button(queued ? "已在待买" : "加入待买", () => {
        if (queued) {
          Object.assign(stockView.buy, { query: "", area: "", section: "" });
          switchTab("buy");
        }
        else save(buy, () => lifeBuy(item));
      }, "stock-buy");
      buy.setAttribute("aria-label", item.title + " · " + buy.textContent);
      buy.prepend(icon(queued ? "check" : "plus"));
      row.append(buy);
    }
    return row;
  }

  async function save(control, action) {
    control.disabled = true;
    try {
      await action();
    } catch (error) {
      if (control.type === "checkbox") control.checked = !control.checked;
      message($("#notice"), error.message);
    } finally {
      control.disabled = false;
    }
  }

  root.append(header, toolbar, list);
  renderList();
  return root;
}
