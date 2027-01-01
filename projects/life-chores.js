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
  const anchor = lastChoreDate([...(item.marks || []), ...(item.skips || [])], through);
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
  const action = button(restoring ? "撤销跳过" : "跳过本次", async () => {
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
  if (active && skipped) labels.push("本次已跳过");
  if (last) labels.push(elapsed ? "上次完成于 " + elapsed + " 天前" : day === today ? "今天已完成" : "当天已完成");
  else labels.push("暂无完成记录");
  let late = false;
  if (rollingChore(item)) {
    const next = rollingChoreDue(item, day);
    const days = (Date.parse(next) - Date.parse(day)) / dayMs;
    late = days < 0;
    labels.push(late ? "已超期 " + -days + " 天" : days === 0 ? "当天到期" : choreDateLabel(next, day) + " 到期");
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
  const steps = kitchenChoreSteps(item, day);
  if (steps) row.append(steps);
  if (last) row.querySelector(".life-name").title += " · 上次完成 " + last;
  if (late) row.classList.add("chore-late");
  if (skipped) row.classList.add("chore-skipped");
  const box = row.querySelector("input");
  if (!active || day > today) {
    box.remove();
    row.append(button("编辑", () => lifeEdit(item), "life-link"));
  } else if (!mark) {
    box.disabled = skipped;
    row.append(choreSkipAction(item, day));
  }
  return row;
}
