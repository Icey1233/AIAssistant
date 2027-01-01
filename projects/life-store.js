"use strict";

const lifeCategories = {
  routine: "每日节奏", check: "随身清单", chore: "周期家务", stock: "物品", room: "房间",
  buy: "待买", english: "英语学习", look: "每日搭配", lookTemplate: "常用搭配模板", book: "书籍", rule: "生活准则", note: "随手记",
};
const lifeCycles = ["每日", "工作日", "每周", "指定多天", "周末", "单周", "双周", "每月", "每月1号", "首个周末",
  "每季度", "每半年", "每年", "每两年", "手动", "暂停"];
const lifeDayModes = ["正常上班", "加班晚归", "休息日"];
const lifeDayTypes = [...lifeDayModes, "上班日", "次日上班", "非晚归日", "上班后的休息日"];
const lifeTextFields = ["area", "section", "place", "note", "related", "time", "endTime", "dayType", "route", "onDay", "essential"];
const lifeEditableFields = ["title", ...lifeTextFields, "cycle", "weekday", "weekdays", "checked", "marks", "order",
  "supplyMode", "inspectCycle", "useFirst", "maintenanceId", "requiredStockIds", "replacementCheck",
  "areas", "skips", "inspections", "earlyMarks", "rolling", "stockType", "stockState", "wish",
  "outfit", "hair", "makeup", "makeupStyle", "supplies", "lookSlots",
  "englishType", "flexible", "minutes", "newWords", "reviewWords", "appUrl",
  "author", "reading", "bookPage", "bookPages"];

function lifeValues(row) {
  const values = {};
  for (const key of lifeEditableFields) {
    if (row[key] !== undefined) values[key] = row[key];
  }
  return values;
}

function validateLife(item) {
  if (item.group !== "personal" || typeof item.category !== "string" || !Object.hasOwn(lifeCategories, item.category) ||
      typeof item.title !== "string" || !item.title.trim()) throw new Error("请检查生活记录的归属、分类和名称。");
  for (const key of [...lifeTextFields, "sourceKey", "stockId", "maintenanceId", "author"]) {
    if (item[key] !== undefined && typeof item[key] !== "string") throw new Error("生活记录的文字格式有误。");
  }
  if (item.areas !== undefined && (!Array.isArray(item.areas) || (item.category === "chore" && item.areas.length > 1) ||
      !item.areas.every(area => typeof area === "string" && area && area.trim() === area) ||
      new Set(item.areas).size !== item.areas.length)) throw new Error("请检查关联的房间名称。");
  if ((item.stockRevision !== undefined && !Number.isSafeInteger(item.stockRevision)) ||
      (item.stockType !== undefined && !["consumable", "durable"].includes(item.stockType)) ||
      (item.stockState !== undefined && !["ready", "low", "empty"].includes(item.stockState)) ||
      (item.stockState === "low" && item.stockType !== "consumable")) throw new Error("请检查物资类型和状态。");
  if ((item.supplyMode !== undefined && !Object.hasOwn(supplyModes, item.supplyMode)) ||
      (item.inspectCycle !== undefined && !Object.hasOwn(supplyCycles, item.inspectCycle))) {
    throw new Error("请检查补充方式和检查频率。");
  }
  if (item.requiredStockIds !== undefined && (item.category !== "chore" || !Array.isArray(item.requiredStockIds) ||
      !item.requiredStockIds.every(id => typeof id === "string" && id.trim() === id && id) ||
      new Set(item.requiredStockIds).size !== item.requiredStockIds.length)) {
    throw new Error("请检查家务所需物资，不能重复关联。");
  }
  if (item.replacementCheck && (item.category !== "chore" || !item.maintenanceId?.trim() ||
      (item.cycle !== "暂停" && (!item.rolling || !rollingChoreCycles.includes(item.cycle))))) {
    throw new Error("更换检查需关联物资，并选择从上次更换起算的月度或更长周期。");
  }
  if (["replacementCheck", "checked", "wish", "rolling", "useFirst"].some(key => item[key] !== undefined && typeof item[key] !== "boolean") ||
      (item.order !== undefined && !Number.isFinite(item.order)) ||
      ["marks", "skips", "inspections", "earlyMarks"].some(key => item[key] !== undefined &&
        (!Array.isArray(item[key]) || !item[key].every(validDay)))) {
    throw new Error("请检查生活记录的勾选状态、顺序或打卡日期。");
  }
  if (item.cycle !== undefined && !lifeCycles.includes(item.cycle)) throw new Error("请选择重复周期。");
  if (item.dayType && !lifeDayTypes.includes(item.dayType)) throw new Error("请选择适用的日子。");
  if (item.onDay && !validDay(item.onDay)) throw new Error("请检查清单日期。");
  if (item.route && !["training", "gym", "direct", "rain"].includes(item.route)) throw new Error("出行条件无效。");
  if (item.essential && item.essential !== "保留") throw new Error("保底设置无效。");
  if (item.category === "english") validateEnglish(item);
  if (item.category === "look") validateLook(item);
  if (item.category === "lookTemplate") validateLookTemplate(item);
  if (item.category === "book") {
    if (item.reading !== undefined && typeof item.reading !== "boolean") throw new Error("请检查阅读状态。");
    for (const page of [item.bookPage, item.bookPages]) {
      if (page !== undefined && (!Number.isSafeInteger(page) || page < 0)) throw new Error("页码应为非负整数。");
    }
    if (item.bookPages && item.bookPage > item.bookPages) throw new Error("阅读页码不能超过总页数。");
  }
  if (item.weekday !== undefined && (!Number.isInteger(item.weekday) || item.weekday < 0 || item.weekday > 7)) {
    throw new Error("请选择有效的星期。");
  }
  if (item.weekdays !== undefined && (!Array.isArray(item.weekdays) ||
      !item.weekdays.every(d => Number.isInteger(d) && d >= 1 && d <= 7))) {
    throw new Error("请检查每周重复的日期。");
  }
  if (item.cycle === "指定多天" && !item.weekdays?.length) {
    throw new Error("请至少选一天，每天单独打卡。");
  }
  for (const time of [item.time, item.endTime]) {
    if (time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new Error("请使用 24 小时制填写时间。");
  }
  if (item.time && item.endTime && item.time >= item.endTime) throw new Error("结束时间应晚于开始时间，跨天请分两段记录。");
}

function requireLifeSpace() {
  if (group !== "personal") throw new Error("请在生活空间操作。");
}

function newLifeRecord(data, id = crypto.randomUUID()) {
  const item = { ...data, id, kind: "life", group: "personal", day: today, updated: Date.now(), files: [] };
  if (item.order === undefined) item.order = item.updated;
  if (!item.cycle && ["routine", "check", "chore"].includes(item.category)) {
    item.cycle = item.category === "chore" ? "每周" : "每日";
  }
  validateLife(item);
  return item;
}

async function lifeImport(list) {
  requireLifeSpace();
  if (!Array.isArray(list)) throw new Error("需要一组生活记录。");
  // Stable IDs also deduplicate independent imports when two devices next sync.
  const ids = new Set(allRecords.map((r) => r.id));
  const known = new Set(allRecords.filter((r) => r.kind === "life").map((r) => r.sourceKey));
  const batch = [];
  for (const row of list) {
    if (typeof row?.sourceKey !== "string" || !row.sourceKey.trim()) throw new Error("缺少生活记录的来源编号。");
    const sourceKey = row.sourceKey.trim();
    const id = "life:source:" + sourceKey;
    if (ids.has(id) || known.has(sourceKey)) continue;
    const data = { ...lifeValues(row), category: row.category, sourceKey };
    const item = newLifeRecord(data, id);
    batch.push(item);
    if (item.category === "stock") {
      const linked = supplyFollowUp(item);
      if (linked) batch.push(linked);
    }
    known.add(sourceKey);
  }
  if (batch.length) await persist(batch);
  return batch.filter(row => row.sourceKey).length;
}

async function lifeUpdate(item, patch = {}) {
  requireLifeSpace();
  let next;
  if (item.id) {
    const current = records.find((r) => r.kind === "life" && r.id === item.id);
    if (!current || current.updated !== item.updated) throw new Error("记录已变动，请重新打开后修改。");
    next = current.category === "stock" ? supplyChange(current, patch) :
      { ...current, ...lifeValues(patch), updated: Math.max(Date.now(), current.updated + 1) };
    validateLife(next);
    if (next.category === "buy" && next.stockId && !next.checked && records.some((other) =>
      other.kind === "life" && other.category === "buy" && other.stockId === next.stockId && other.id !== next.id && !other.checked)) {
      throw new Error("这件物品已经在待买清单里。");
    }
  } else {
    next = newLifeRecord({ ...lifeValues(item), ...lifeValues(patch), category: item.category || patch.category });
    if (next.category === "stock" && stockStatus(next)) next = markSupplySeen(next);
  }
  // The supply and its shopping entry must be saved in one transaction.
  const linked = stockRelatedChange(item, next);
  if (linked?.kind === "life") validateLife(linked);
  await persist(linked ? [next, linked] : [next]);
  refreshView();
  return next;
}

function stockStatus(item) {
  return item.wish ? "" : item.stockState || "";
}

function stockRelatedChange(previous, next, confirmed = false) {
  if (next.category === "stock") {
    const pending = records.find(r => r.kind === "life" && r.category === "buy" && r.stockId === next.id && !r.checked);
    if (pending) {
      // Follow a rename without replacing a custom shopping title or purchase history.
      if (pending.title === previous.title && next.title !== previous.title) {
        return { ...pending, title: next.title, updated: Math.max(Date.now(), pending.updated + 1) };
      }
    } else if (confirmed || !previous.id || stockStatus(previous) !== stockStatus(next) ||
        supplyModeOf(previous) !== supplyModeOf(next)) {
      return supplyFollowUp(next);
    }
  }
  if (next.category !== "buy" || !next.stockId || Boolean(previous.checked) === Boolean(next.checked)) return;
  const stock = records.find(r => r.kind === "life" && r.category === "stock" && r.id === next.stockId);
  if (!stock) return; // Standalone purchases, cat supplies and recycled items.
  if (next.checked) {
    next.areas = lifeRoomNames(stock);
    next.area = next.areas[0] || "";
  }
  return completedSupplyChange(stock, next, next.checked);
}

function newStockPurchase(stock) {
  const linked = storedRecords.filter(r => r.kind === "life" && r.category === "buy" && r.stockId === stock.id);
  // Keep earlier shopping history and give concurrent additions the same ID.
  let serial = linked.length;
  const prefix = "life:buy:" + stock.id + ":";
  while (linked.some(r => r.id === prefix + serial)) serial++;
  return newLifeRecord({
    category: "buy", title: stock.title, stockId: stock.id, area: stock.area, section: stock.section, checked: false,
  }, prefix + serial);
}

async function lifeBuy(item) {
  requireLifeSpace();
  const stock = records.find((r) => r.kind === "life" && r.category === "stock" && r.id === item.id);
  if (!stock || stock.updated !== item.updated) throw new Error("物资记录已变化，请重新选择物品。");
  const pending = records.find(r => r.kind === "life" && r.category === "buy" && r.stockId === stock.id && !r.checked);
  if (pending) return pending;
  const next = newStockPurchase(stock);
  await persist([next]);
  refreshView();
  return next;
}

function lifeEdit(item = { category: "note" }) {
  requireLifeSpace();
  const category = item.category;
  if (category === "room") return editRoom(item);
  if (category === "english") return editEnglish(item.englishType, item);
  if (category === "look") return editLook(item.onDay);
  if (category === "lookTemplate") return editLookTemplate();
  const name = lifeCategories[category];
  beginDialog((item.id ? "编辑" : "新增") + name, "保存", async (data) => {
    data.title = data.title.trim();
    if (readRooms) Object.assign(data, readRooms());
    const existing = readStock && readStock(data);
    if (existing) {
      if (category === "buy") return lifeBuy(existing);
      if (!data.areas.length) throw new Error("请先选择要关联的房间。");
      const areas = [...new Set([...lifeRoomNames(existing), ...data.areas])];
      if (areas.length === lifeRoomNames(existing).length) throw new Error("这件物资已经关联了所选房间。");
      return lifeUpdate(existing, { areas, area: areas[0] });
    }
    if (category === "buy" && data.area !== undefined) {
      data.area = data.area.trim();
      data.areas = data.area ? [data.area] : [];
    }
    if (rolling) data.rolling = !rolling.disabled && rolling.checked;
    if (scheduled) {
      // Preserve an imported weekday restriction when just editing the room or title.
      data.weekday = Number(data.weekday ?? (data.cycle === item.cycle ? item.weekday || 0 : 0));
      data.weekdays = data.cycle === "指定多天"
        ? Array.from(daysPicker.querySelectorAll("input:checked"), input => Number(input.value)) : [];
    }
    if (readCare) readCare(data);
    if (checked) data.checked = checked.checked;
    await lifeUpdate(item, category === "book" ? bookFieldsToValues(data) : data);
  });
  const titles = { book: "书名", rule: "给自己的准则", note: "内容" };
  const title = field("title", titles[category] || "名称", "text", item.title, true, true);
  if (category === "book") field("author", "作者", "text", item.author);
  const scheduled = ["routine", "chore", "check"].includes(category);
  const readRooms = ["stock", "chore"].includes(category) && roomFields(item);
  const readStock = ["stock", "buy"].includes(category) && stockFields(item, title);
  if (category === "stock") field("place", "存放位置", "text", item.place, false, true);
  if (category === "buy") {
    const linked = item.stockId && lifeItems("stock").find(r => r.id === item.stockId);
    if (linked) recordFields.append(el("p", "full", "关联物资 · " + [linked.title, ...lifeRoomNames(linked)].join(" · ")));
    else field("area", "房间", "text", item.area);
  }
  const groups = { check: "清单名称", rule: "适用场景", routine: "时段名称" };
  const section = field("section", groups[category] || "分组", "text", item.section, category === "check", category !== "book");
  if (category === "rule") section.placeholder = "例如购物、相处、做决定";
  const names = new Set(records.filter((r) => r.kind === "life" && r.category === category && r.section).map((r) => r.section));
  if (names.size) {
    const list = el("datalist");
    list.id = "life-sections";
    for (const value of names) list.append(new Option(value, value));
    section.setAttribute("list", list.id);
    recordFields.append(list);
  }
  const daysPicker = el("div", "full life-weekdays");
  let rolling;
  if (scheduled) {
    if (category === "check") {
      field("onDay", "仅这一天（留空则按规则重复）", "date", item.onDay, false, true);
      field("route", "出行条件", [["", "不限"], ["gym", "去健身房"], ["direct", "直接上班"], ["rain", "下雨"]], item.route);
    } else if (!item.route) {
      field("essential", "保底模式", [["", "暂时跳过"], ["保留", "保留"]], item.essential, false, true);
    }
    field("dayType", "适用日", [["", "不限"], ...lifeDayTypes], item.dayType, false, true);
    const cycle = field("cycle", "重复周期", lifeCycles, item.cycle || (category === "chore" ? "每周" : "每日"));
    const days = [["0", "不限"], ...Array.from("一二三四五六日", (d, i) => [String(i + 1), "周" + d])];
    const weekday = field("weekday", "指定星期", days, String(item.weekday || 0));
    if (category === "chore") rolling = field("rolling", "从上次完成起算", "checkbox", item.rolling ?? !item.id, false, true);
    daysPicker.setAttribute("role", "group");
    daysPicker.setAttribute("aria-label", "每周重复日，每天单独打卡");
    for (const [value, text] of days.slice(1)) {
      const label = el("label");
      const check = el("input");
      check.type = "checkbox";
      check.value = value;
      check.checked = item.weekdays?.includes(Number(value)) || item.weekday === Number(value);
      label.append(check, el("span", "", text));
      daysPicker.append(label);
    }
    recordFields.append(daysPicker);
    cycle.onchange = () => {
      if (rolling) rolling.parentElement.hidden = rolling.disabled = !rollingChoreCycles.includes(cycle.value);
      daysPicker.hidden = cycle.value !== "指定多天";
      weekday.parentElement.hidden = !daysPicker.hidden;
      weekday.disabled = !["每周", "单周", "双周"].includes(cycle.value);
      if (weekday.disabled) weekday.value = "0";
    };
    cycle.onchange();
    if (category !== "check") {
      field("time", "开始时间", "time", item.time);
      field("endTime", "结束时间", "time", item.endTime);
      const related = records.filter((r) => r.kind === "life" && r.category === "check").map((r) => r.section);
      const choices = [...new Set([...related, item.related].filter(Boolean))];
      if (choices.length) field("related", "关联清单", [["", "无"], ...choices], item.related, false, true);
    }
  }
  const readCare = category === "chore" && choreSupplyFields(item, rolling);
  if (category === "book") bookFields(item);
  else field("note", category === "rule" ? "具体怎么做" : "备注", "textarea", item.note, false, true);
  const state = { stock: "已核对", buy: "已买到" }[category];
  const checked = state && field("checked", state, "checkbox", item.checked, false, true);
  if (item.id) {
    const remove = button("移入回收站", async () => {
      await trash(item);
      if (!records.some((r) => r.id === item.id)) recordDialog.close();
    }, "danger-link");
    recordFields.append(remove);
  }
  recordDialog.showModal();
}
