"use strict";

const rollingChoreCycles = ["每月", "每季度", "每半年", "每年", "每两年"];
const dailyChoreCycles = ["每日", "工作日", "指定多天"];

function rollingChore(item) {
  return item.category === "chore" && item.rolling && rollingChoreCycles.includes(item.cycle);
}

function lastChoreDate(dates, through) {
  return dates?.reduce((last, date) => date <= through && date > last ? date : last, "") || "";
}

// Keep an early completion in the due week's list. Later weeks use its actual
// date to calculate the next interval. A skip defers only this occurrence.
function rollingChoreDue(item, through) {
  // Inspecting an item without replacing it only clears this week's reminder.
  const anchor = lastChoreDate(item.replacementCheck ? item.marks :
    [...(item.marks || []), ...(item.skips || [])], through);
  if (!anchor) return item.day;
  const date = new Date(monthStart(anchor));
  date.setUTCMonth(date.getUTCMonth() + longCycles[item.cycle]);
  const first = date.toISOString().slice(0, 10);
  return addDays(first, Math.min(Number(anchor.slice(-2)), Number(monthEnd(first).slice(-2))) - 1);
}

function nextFixedChore(item, day) {
  const months = longCycles[item.cycle];
  const date = new Date(monthStart(day));
  const offset = (months - monthIndex(day) % months) % months;
  date.setUTCMonth(date.getUTCMonth() + offset);
  // Fixed chores use the first of the month or its first Saturday.
  for (let i = 0; i < 2; i++) {
    const first = date.toISOString().slice(0, 10);
    const due = item.cycle === "每月1号" ? first : addDays(first, (6 - date.getUTCDay() + 7) % 7);
    if (due > day && !lifeMarked(item, due) && !choreSkipped(item, due)) return due;
    date.setUTCMonth(date.getUTCMonth() + months);
  }
}

function choreDateLabel(date, day) {
  return date.slice(0, 4) === day.slice(0, 4) ? shortDay(date) : date;
}

// When a fixed first-of-month / first-weekend task falls in the next month,
// its early checkbox belongs to that period. Only explicitly tagged new marks
// use this mapping. Old late-month work keeps its original calendar period.
function choreTargetDay(item, day) {
  if (item.category !== "chore" || !Object.hasOwn(longCycles, item.cycle) || rollingChore(item)) return day;
  const weekday = item.cycle === "每月1号" ? 7 : 6;
  const target = addDays(day, Math.max(0, weekday - lifeWeek(day).weekday));
  return lifePeriod(item, target) !== lifePeriod(item, day) ? target : day;
}

function roomChoreMarked(item, day) {
  return lifeMarked(item, choreTargetDay(item, day));
}

function withoutLifeMark(item, date) {
  const patch = { marks: (item.marks || []).filter(d => d !== date) };
  if (item.earlyMarks?.includes(date)) patch.earlyMarks = item.earlyMarks.filter(d => d !== date);
  return patch;
}

function withoutChoreSkip(item, day, rule = item) {
  const period = lifePeriod(rule, choreTargetDay(rule, day));
  return (item.skips || []).filter(date => lifePeriod(rule, choreTargetDay(rule, date)) !== period);
}

function choreSkipped(item, day) {
  if (item.category !== "chore" || !item.skips?.length || roomChoreMarked(item, day)) return false;
  return withoutChoreSkip(item, day).length < item.skips.length;
}

// Use the historical rule when restoring a skip from a past check-in, but
// persist the change on the current record, preserving later edits.
async function toggleChoreSkip(item, day, rule = item) {
  if (roomChoreMarked(rule, day)) throw new Error("这项家务已完成，请先取消完成。");
  const skips = withoutChoreSkip(item, day, rule);
  if (!choreSkipped(rule, day)) skips.push(day);
  await lifeUpdate(item, { skips });
}

function choreSkipAction(item, day, rule = item) {
  const restoring = choreSkipped(rule, day);
  const label = rule.replacementCheck ? (restoring ? "撤销暂缓" : "暂不更换") :
    (restoring ? "撤销跳过" : "跳过本次");
  const action = button(label, async () => {
    action.disabled = true;
    try {
      await toggleChoreSkip(item, day, rule);
    } catch (error) {
      message($("#notice"), error.message);
    } finally {
      action.disabled = false;
    }
  }, "life-link plan-action");
  action.title = action.textContent + " · " + rule.title;
  return action;
}

// Only this confirmation records a replacement. Purchases, ordinary check-ins
// and the decision to keep using an item never change its replacement date.
function openReplacementCheck(item, day, rule = item) {
  requireLifeSpace();
  const stock = lifeItems("stock").find(s => s.id === rule.maintenanceId && !s.wish);
  const last = lastChoreDate(rule.marks, day);
  const queued = stock && lifeItems("buy").some(s => s.stockId === stock.id && !s.checked);
  const canBuy = day === today && stock && stock.id === item.maintenanceId && !queued &&
    supplyModeOf(stock) === "regular";
  let restock;
  beginDialog("更换检查", "已更换", async data => {
    requireLifeSpace();
    const date = data.replacedOn;
    if (!validDay(date) || date > today || (day !== today && date !== day)) throw new Error("请确认实际更换日期。");
    if (lifeMarked(rule, date) || item.marks?.includes(date)) throw new Error("本周期已记录过更换，请先撤销原记录。");
    const patch = { marks:[...(item.marks || []), date] };
    if (choreSkipped(rule, date)) patch.skips = withoutChoreSkip(item, date, rule);
    const changes = [roomUpdate(item, patch)];
    if (restock?.checked && !restock.disabled && date === today) {
      // The last spare is now in use. Unknown types can still be added
      // manually to shopping without guessing a stock state.
      if (stock.stockType === "consumable") {
        const next = supplyChange(stock, { stockState:"low" });
        const purchase = stockRelatedChange(stock, next, true);
        changes.push(next);
        if (purchase) changes.push(purchase);
      } else {
        if (records.find(s => s.id === stock.id)?.updated !== stock.updated) throw new Error("物资已变化，请重新打开检查。");
        if (!lifeItems("buy").some(s => !s.checked && s.stockId === stock.id)) changes.push(newStockPurchase(stock));
      }
    }
    await persist(changes);
    lifeUndo = null;
    refreshView();
  });
  recordFields.append(el("strong", "full replacement-title", rule.title),
    el("small", "full replacement-info", [last ? "上次更换 " + last : "暂无更换记录",
      stock ? stock.title + " · " + (queued ? "已在待买" : stockLabel(stock)) : "原关联物资已移出，请编辑家务重新关联"].join("　")));
  const date = field("replacedOn", "实际更换日期", "date", day, true, true);
  date.max = today;
  date.readOnly = day !== today;
  const hint = el("small", "full replacement-info");
  if (canBuy) restock = field("restock", "用掉最后一份备用，将「" + stock.title + "」加入待买", "checkbox", false, false, true);
  date.oninput = () => {
    if (restock) {
      restock.disabled = restock.parentElement.hidden = date.value !== today;
      if (restock.disabled) restock.checked = false;
    }
    if (!date.validity.valid || !validDay(date.value)) {
      hint.textContent = "请填写实际更换日期。";
      return;
    }
    const next = rollingChore(rule) && rollingChoreDue({ ...rule, marks:[...(rule.marks || []),date.value] }, today);
    hint.textContent = (next ? "下次检查 " + next + "。" : "") +
      (date.value === today ? "确认实际更换后才重新计时。" : "补记更换不会修改当前库存。");
  };
  date.oninput();
  recordFields.append(hint);
  if (choreSlotThisWeek(rule, day) && !choreSkipped(rule, day)) {
    const skip = button("暂不更换", async () => {
      skip.disabled = true;
      try {
        await toggleChoreSkip(item, day, rule);
        recordDialog.close("saved");
      } catch (error) {
        message(editorError, error.message);
        skip.disabled = false;
      }
    }, "life-link");
    const later = el("div", "full replacement-later");
    later.append(skip, el("small", "", "本周收起，下周再检查。"));
    recordFields.append(later);
  }
  recordDialog.showModal();
}

function replacementAction(item, day, rule = item, marked = roomChoreMarked(rule, day)) {
  const control = button(marked ? "撤销更换" : "检查", () => {
    if (!marked) return openReplacementCheck(item, day, rule);
    lifeUndo = null;
    return lifeUpdate(item, withoutLifeMark(item, marked))
      .catch(error => message($("#notice"), error.message));
  }, marked ? "life-link" : "stamp-action");
  control.classList.add("replacement-action");
  control.setAttribute("aria-label", control.textContent + " · " + rule.title);
  if (marked) control.title = "撤销 " + marked + " 的更换记录，保留库存和采购";
  control.disabled = day > today || (!marked && choreSkipped(rule, day));
  return control;
}

// Explicitly skipped chores stay visible for undo in their own lists. The
// home page and calendar keep using lifeDue, which excludes skipped work.
function choreSlot(item, day) {
  const settings = daySettings(day);
  return scheduledToday(item, day, settings) &&
    (includedInPlan(item, day, settings) || choreSkipped(item, day));
}

function choreSlotThisWeek(item, day) {
  if (dailyChoreCycles.includes(item.cycle)) return choreSlot(item, day);
  const { monday } = lifeWeek(day);
  for (let i = 0; i < 7; i++) {
    if (choreSlot(item, addDays(monday, i))) return true;
  }
  return false;
}

function roomChoreSet(chores, day) {
  const daily = [], weekly = [], later = [];
  for (const item of chores) {
    if (!choreSlotThisWeek(item, day)) later.push(item);
    else if (dailyChoreCycles.includes(item.cycle)) daily.push(item);
    else weekly.push(item);
  }
  return { daily, weekly, later };
}

function roomChoreRow(item, day, showRoom = false) {
  const active = choreSlotThisWeek(item, day) || item.cycle === "手动";
  const skipped = choreSkipped(item, day);
  const mark = roomChoreMarked(item, day);
  const last = lastChoreDate(item.marks, day);
  const elapsed = last && (Date.parse(day) - Date.parse(last)) / dayMs;
  const labels = [showRoom ? lifeCycleLabel(item) : lifeRepeatLabel(item), !showRoom && item.dayType, item.time];
  if (active && skipped) labels.push(item.replacementCheck ? "暂不更换，下周复查" : "本次已跳过");
  if (item.replacementCheck) labels.push(last ? "上次更换 " + choreDateLabel(last, day) : "暂无更换记录");
  else if (last) labels.push(elapsed ? "上次完成于 " + elapsed + " 天前" : day === today ? "今天已完成" : "当天已完成");
  else labels.push("暂无完成记录");
  let late = false;
  if (rollingChore(item)) {
    const next = rollingChoreDue(item, day);
    const days = (Date.parse(next) - Date.parse(day)) / dayMs;
    late = days < 0 && !(item.replacementCheck && skipped);
    if (item.replacementCheck) {
      if (!skipped) labels.push(days <= 0 ? "待检查" : "下次检查 " + choreDateLabel(next, day));
    } else labels.push(late ? "已超期 " + -days + " 天" : days === 0 ? "当天到期" : choreDateLabel(next, day) + " 到期");
  } else {
    const months = longCycles[item.cycle];
    if (months && active && !mark && !skipped) labels.push("本周到期");
    else if (months && !item.dayType && !item.onDay) {
      const next = nextFixedChore(item, day);
      if (next) labels.push("下次 " + choreDateLabel(next, day));
    }
    const interval = item.cycle === "每日" ? 1 : ["单周", "双周"].includes(item.cycle) ? 14 : 7;
    late = active && !mark && last && item.cycle !== "手动" &&
      (months ? monthIndex(day) - monthIndex(last) > months : elapsed > interval);
    if (late) labels.push("已超过一个周期");
  }
  const row = lifeRow(item, day, labels.filter(Boolean).join(" · "));
  row.classList.add("chore-row");
  const steps = kitchenChoreSteps(item, day) || bathroomChoreSteps(item);
  if (steps) row.append(steps);
  if (last) row.querySelector(".life-name").title += (item.replacementCheck ? " · 上次更换 " : " · 上次完成 ") + last;
  if (late) row.classList.add("chore-late");
  if (skipped) row.classList.add("chore-skipped");
  const box = row.querySelector("input, .replacement-action");
  if (day > today || (!active && !item.replacementCheck) || item.cycle === "暂停") {
    box.remove();
    row.append(button("编辑", () => lifeEdit(item), "life-link"));
  } else if (active && !mark) {
    box.disabled = skipped;
    row.append(choreSkipAction(item, day));
  }
  appendChoreSupplies(row, item, day);
  return row;
}
