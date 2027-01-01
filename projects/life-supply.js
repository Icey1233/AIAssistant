"use strict";

// Suggestions are computed, never written by loading a page. Explicit choices
// take precedence and records outside the kitchen keep their original cadence.
const supplyModes = { regular: "常备补货", demand: "按需购买", prep: "自己准备" };
const supplyCycles = { weekly: "每周", monthly: "每月", quarterly: "每季度", manual: "使用时检查" };

function kitchenSupply(item) {
  return (item.areas ?? [item.area]).includes("厨房");
}

function supplyTypeHint(item) {
  if (item.stockType) return item.stockType;
  if (/一次性|食品|饮料|调料|冻货|食物|粮油|冰箱/.test(item.section || "") ||
      /^(冰块|饮用水|牛奶|鸡蛋|盐|洗洁精|垃圾袋|厨房纸)$/.test(item.title)) return "consumable";
  if (/电器|锅具|餐具|厨具/.test(item.section || "")) return "durable";
  return "";
}

function supplyModeOf(item) {
  if (item.supplyMode) return item.supplyMode;
  if (kitchenSupply(item) && item.stockType !== "durable") {
    if (/^(冰块|冻[大小]?葱|冻姜片|冻香菜|葱花)$/.test(item.title)) return "prep";
    if (/^(肉[末沫]|玉米|火腿|番茄罐头)$/.test(item.title)) return "demand";
  }
  return "regular";
}

function supplyCycleOf(item) {
  if (item.stockType === "durable" || item.wish) return "manual";
  if (item.inspectCycle) return item.inspectCycle;
  if (supplyModeOf(item) === "demand") return "manual";
  if (!kitchenSupply(item)) return "weekly";
  if (/^(牛奶|酸奶|鸡蛋|垃圾袋|厨房用?纸|麦片|饮用水|一次性抹布|水槽过滤网)$/.test(item.title)) return "weekly";
  if (/^(钢丝球|油污净|一次性桌布)$/.test(item.title)) return "manual";
  if (/一次性|干货|调料/.test(item.section || "") ||
      /^(八角|香叶|花椒|白芝麻|冰糖|孜然粉|干辣椒|海盐黑胡椒|干碟|小苏打|香油|白醋|淀粉|味精|鸡精|虾米|紫菜|柠檬片|茶)$/.test(item.title)) return "quarterly";
  return "monthly";
}

function markSupplySeen(item) {
  if (!isRoomConsumable(item) || item.inspections?.includes(today)) return item;
  return { ...item, inspections: [...(item.inspections || []), today] };
}

function pendingSupplyPrep(stock) {
  return records.find(r => r.kind === "todo" && !r.done && r.prepStockId === stock.id);
}

function supplyPrepRecord(stock) {
  if (pendingSupplyPrep(stock)) return;
  const base = "life:prep:" + stock.id + ":";
  let i = 0;
  while (storedRecords.some(r => r.id === base + i)) i++;
  const todo = {
    kind: "todo", id: base + i, prepStockId: stock.id, group: "personal", day: today, updated: Date.now(),
    title: stock.title === "冰块" ? "制冰" : "准备" + stock.title, text: "完成后将「" + stock.title + "」更新为已有。",
    priority: "中", state: "未开始", plan: today, done: false, repeat: "不重复", links: [], files: [], pack: "无"
  };
  validateTodo(todo);
  return todo;
}

async function queueSupplyPrep(item) {
  requireLifeSpace();
  const stock = records.find(r => r.kind === "life" && r.category === "stock" && r.id === item.id);
  if (!stock || stock.updated !== item.updated || supplyModeOf(stock) !== "prep" || stock.wish) {
    throw new Error("物资已变动，请重新选择。");
  }
  const todo = supplyPrepRecord(stock);
  if (todo) await persist([todo]);
  refreshView();
}

function supplyFollowUp(item) {
  if (!["low", "empty"].includes(stockStatus(item))) return;
  if (supplyModeOf(item) === "prep") return supplyPrepRecord(item);
  if (supplyModeOf(item) === "regular") return newStockPurchase(item);
}

// Shopping and prep completion share one update, including the inspection.
// An undo must never roll back a subsequent edit or someone else's check.
function completedSupplyChange(stock, action, done) {
  const updated = Math.max(Date.now(), stock.updated + 1);
  if (done) {
    const checked = markSupplySeen(stock.wish ? { ...stock, wish:false } : stock);
    if (stockStatus(stock) === "ready" && checked === stock) return;
    action.stockRevision = updated;
    return { ...checked, stockState: "ready", wish: false, updated };
  }
  const prior = action.stockRevision === stock.updated && storedRecords.find(r =>
    r.kind === "revision" && r.revisionOf === stock.id && r.updated === action.stockRevision);
  delete action.stockRevision;
  if (!prior) return;
  const next = { ...stock, updated };
  for (const name of ["stockState", "wish", "inspections"]) {
    if (prior.snapshot[name] === undefined) delete next[name];
    else next[name] = prior.snapshot[name];
  }
  return next;
}

function supplyChange(item, patch) {
  const current = records.find(r => r.kind === "life" && r.category === "stock" && r.id === item.id);
  if (!current || current.updated !== item.updated) throw new Error("物资已变动，请重新打开再修改。");
  let next = { ...current, ...lifeValues(patch), updated: Math.max(Date.now(), current.updated + 1) };
  if (next.wish) delete next.stockState;
  if ((next.wish || next.stockType === "durable" || next.stockState === "empty") && next.useFirst) next.useFirst = false;
  if (patch.stockState && !next.wish && patch.stockState !== current.stockState) next = markSupplySeen(next);
  validateLife(next);
  return next;
}

async function saveSupplyBatch(changes) {
  requireLifeSpace();
  const batch = [];
  const ids = new Set();
  for (const {item, patch, buy} of changes) {
    if (ids.has(item.id)) throw new Error("同一件物资只需处理一次。");
    ids.add(item.id);
    if (buy) {
      if (!lifeItems("stock").some(s => s.id === item.id && s.updated === item.updated)) throw new Error("物资已变动，请重新选择。");
      if (!lifeItems("buy").some(r => r.stockId === item.id && !r.checked)) batch.push(newStockPurchase(item));
      continue;
    }
    let next = supplyChange(item, patch);
    if (patch.stockState && !next.wish) next = markSupplySeen(next);
    const linked = stockRelatedChange(item, next, Boolean(patch.stockState));
    batch.push(next);
    if (linked) batch.push(linked);
  }
  if (batch.length) await persist(batch);
  refreshView();
}

// A check done earlier in this week counts towards the weekend. Spread first
// checks across the period instead of sending every spice to the same Sunday.
function supplyDueDate(item) {
  const cycle = supplyCycleOf(item);
  if (!isRoomConsumable(item) || cycle === "manual") return "";
  const last = inspectionDay(item);
  if (cycle === "weekly") return last ? addDays(lifeWeek(last).monday, 7) : lifeWeek(today).monday;
  const months = cycle === "monthly" ? 1 : 3;
  if (!last) {
    let slot = 0;
    for (const char of item.id || item.title) slot = (slot * 31 + char.charCodeAt(0)) % (4 * months);
    return addDays(lifeWeek(item.day || today).monday, slot * 7);
  }
  const date = new Date(monthStart(last));
  date.setUTCMonth(date.getUTCMonth() + months);
  const first = date.toISOString().slice(0, 10);
  return addDays(first, Math.min(Number(last.slice(-2)), Number(monthEnd(first).slice(-2))) - 1);
}

function supplyReview(item) {
  if (!isRoomConsumable(item) || supplyCycleOf(item) === "manual") return "";
  const monday = lifeWeek(today).monday;
  if (inspectionDay(item) >= monday) return "checked";
  if (records.some(r => r.kind === "life" && r.category === "buy" && !r.checked && r.stockId === item.id) ||
      pendingSupplyPrep(item)) return "";
  return supplyDueDate(item) <= addDays(monday, 6) ? "due" : "";
}

// Resolve complete clauses only, never partial matches such as 醋 in 白醋.
// Invalid, ambiguous and repeated names must be corrected before submission.
function supplySentences(text, stock) {
  const actions = [
    [/快(?:要)?(?:用|吃|喝)?(?:没了?|完了?)$|即将用完$|剩不多了?$/, "low"],
    [/(?:吃|喝|用)完了?$|没有了?$|没了$|缺少$/, "empty"],
    [/(?:需要|要)?(?:再|补)?买(?:一[些点])?$|需要补货$|补货$/, "buy"]
  ];
  const seen = new Set();
  const rows = [];
  for (const phrase of text.split(/[，,、。；;！!\n]+/).map(s => s.trim()).filter(Boolean)) {
    const pair = actions.find(([pattern]) => pattern.test(phrase));
    if (!pair) { rows.push({error: "请写清物资和状态 · " + phrase}); continue; }
    const name = phrase.replace(pair[0], "").trim();
    const hits = stock.filter(row => row.title.trim() === name);
    if (hits.length !== 1) {
      rows.push({error: hits.length ? "有同名物资，请单独选择 · " + name : "未找到物资 · " + name});
      continue;
    }
    const item = hits[0], choice = pair[1];
    if (seen.has(item.id)) { rows.push({error: "重复记录 · " + name}); continue; }
    seen.add(item.id);
    if (choice === "low" && item.stockType !== "consumable") {
      rows.push({error: "请先确认为消耗品 · " + name});
      continue;
    }
    const plan = supplyModeOf(item);
    const result = choice === "buy" ? "加入待买" :
      (choice === "low" ? "即将用完" : "已用完") + " · " +
      ({regular:"加入待买", demand:"按需购买", prep:"加入备菜"})[plan];
    rows.push({item, choice, result});
  }
  return rows;
}

function supplySentencePreview(input, stock, pending) {
  const rows = supplySentences(input.value, stock);
  const box = el("div", "supply-phrases");
  const error = el("small", "room-warn");
  for (const row of rows) {
    const queued = row.item && pending.some(p => p.stockId === row.item.id);
    box.append(el("div", row.error ? "room-warn" : "",
      row.error || row.item.title + " · " + (queued ? row.result.replace("加入待买", "已在待买") : row.result)));
  }
  const save = button("确认记录", async () => {
    save.disabled = true;
    try {
      await saveSupplyBatch(rows.map(({item, choice}) => ({
        item, patch: choice === "buy" ? {} : { stockState: choice }, buy: choice === "buy"
      })));
    } catch (e) { error.textContent = e.message; save.disabled = false; }
  }, "primary");
  save.disabled = !rows.length || rows.some(r => r.error);
  box.append(error, save);
  return box;
}
