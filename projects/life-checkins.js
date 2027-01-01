"use strict";

let checkinDate = "";
let checkinPeriod = "week";
let checkinView = "day";

function resetCheckins() {
  checkinDate = "";
  checkinPeriod = "week";
  checkinView = "day";
}

function openCheckins(day, view = "day") {
  requireLifeSpace();
  checkinDate = day === today ? "" : day;
  checkinView = view;
  if (section === "checkins") {
    renderCheckins();
    window.scrollTo(0, 0);
  } else location.hash = "checkins";
}

// Each revision contains the state immediately before an edit. Use the first
// edit after the selected day for its schedule, but always read live marks and skips.
function checkinHistory() {
  const edits = new Map();
  for (const entry of storedRecords) {
    if (entry.kind !== "revision" || entry.snapshot?.kind !== "life" || entry.removed) continue;
    if (!edits.has(entry.revisionOf)) edits.set(entry.revisionOf, []);
    edits.get(entry.revisionOf).push(entry);
  }
  for (const list of edits.values()) list.sort((a, b) => a.updated - b.updated);
  return edits;
}

// A shared weekend or weekly task is still open until its last eligible day.
function hasLaterSlot(rule, day) {
  const period = lifePeriod(rule, day);
  if (["每日", "指定多天", "工作日"].includes(rule.cycle)) return false;
  for (let offset = 1; offset <= 6; offset++) {
    const next = addDays(day, offset);
    if (lifePeriod(rule, next) !== period) break;
    if (lifeDue(rule, next)) return true;
  }
  return false;
}

function checkinDay(day, history, clock, items) {
  const result = { day, done: [], missed: [], open: [], skipped: [], extra: [], checks: 0 };
  if (day > today) return result;
  const settings = daySettings(day);
  const pairs = [];
  for (const item of items) {
    const marked = item.marks?.includes(day);
    if (item.category === "check") {
      if (marked) result.checks++;
      continue;
    }
    if (item.day > day && !marked) continue;
    const prior = history?.get(item.id)?.find(edit => edit.day > day);
    const rule = prior ? { ...prior.snapshot, marks: item.marks, earlyMarks: item.earlyMarks, skips: item.skips } : item;
    pairs.push({ item, rule });
  }
  const rules = pairs.map(row => row.rule);
  pairs.sort((a, b) => byLifeTime(a.rule, b.rule));
  for (const row of pairs) {
    const { item, rule } = row;
    const mark = lifeMarked(rule, day);
    const done = mark === day || item.marks?.includes(day);
    const dueTime = rule.endTime || rule.time;
    if (!scheduledToday(rule, day, settings, rules)) {
      // Count work done early on its actual date, including a weekday before
      // a scheduled weekend. Other unscheduled marks remain extra check-ins.
      if (done) {
        if (rule.category === "chore" && roomChoreMarked(rule, day) === day && choreSlotThisWeek(rule, day)) result.done.push(row);
        else result.extra.push(row);
      }
      else if (rule.skips?.includes(day) && choreSkipped(rule, day)) result.skipped.push(row);
      continue;
    }
    if (done) result.done.push(row);
    else if (mark) continue;
    else if (!includedInPlan(rule, day, settings)) result.skipped.push(row);
    else if (day === today && (!dueTime || dueTime > clock)) result.open.push(row);
    else if (hasLaterSlot(rule, day)) result.open.push(row);
    else result.missed.push(row);
  }
  return result;
}

function checkinButton(row, day, label) {
  const { item, rule } = row;
  if (isFitnessRoutine(rule) && fitnessLog(day)) {
    return button("训练记录", () => editFitness(day), "life-link");
  }
  const cancel = label === "取消打卡";
  if (item.replacementCheck || rule.replacementCheck) {
    return replacementAction(item, day, rule, cancel ? day : null);
  }
  const control = button(label, async () => {
    control.disabled = true;
    if (cancel) {
      lifeUndo = null;
      // Remove only this date even when the repeat rule changed later.
      await lifeUpdate(item, withoutLifeMark(item, day))
        .catch(error => message($("#notice"), error.message));
    } else await completeTogether([item], day, true);
    control.disabled = false;
  }, cancel ? "life-link" : "stamp-action");
  control.setAttribute("aria-label", label + " " + rule.title + " " + day);
  return control;
}

function checkinStrip(day) {
  const clock = new Date().toTimeString().slice(0, 5);
  lifeClock = clock;
  const data = checkinDay(day, day === today ? null : checkinHistory(), clock, lifeItems("routine", "chore"));
  const panel = el("section", "stamp-strip");
  const head = el("div", "stamp-head");
  const title = day === today ? "今日打卡" : shortDay(day) + "打卡";
  const count = data.missed.length;
  const summary = button("", () => openCheckins(day), "stamp-count");
  summary.append(icon("check"), el("strong", "", title), el("span", "", "已打 " + data.done.length));
  if (count) summary.append(el("strong", "stamp-owed", "待补 " + count));
  head.append(summary);
  if (day === today) head.append(button("补昨天", () => openCheckins(addDays(today, -1)), "life-link"));
  const stats = button("打卡统计", () => openCheckins(day, "report"), "life-link");
  stats.prepend(icon("chart"));
  head.append(stats);
  panel.append(head);
  if (count) {
    const recent = el("div", "stamp-recent");
    const rows = day === today ? data.missed.slice(-2).reverse() : data.missed.slice(0, 2);
    for (const row of rows) {
      const line = el("div", "stamp-brief");
      const name = el("span", "", row.rule.title);
      name.title = row.rule.title;
      line.append(el("time", "", row.rule.time || "随时"), name, checkinButton(row, day, "补卡"));
      recent.append(line);
    }
    if (count > rows.length) recent.append(button("全部 " + count + " 项 ›", () => openCheckins(day), "life-link"));
    panel.append(recent);
  }
  return panel;
}

function checkinDetail(data) {
  const { day, missed, done, skipped, open, extra } = data;
  const panel = el("section", "stamp-detail");
  const heading = lifeHeading(shortDay(day) + " · 周" + "一二三四五六日"[lifeWeek(day).weekday - 1]);
  const picker = el("input");
  picker.type = "date";
  picker.max = today;
  picker.value = day;
  picker.setAttribute("aria-label", "选择补卡日期");
  picker.onchange = () => {
    if (validDay(picker.value) && picker.validity.valid) openCheckins(picker.value);
    else picker.value = day;
  };
  heading.append(picker);
  panel.append(heading);
  const nav = el("div", "stamp-head");
  if (day > "0001-01-01") nav.append(button("前一天", () => openCheckins(addDays(day, -1)), "life-link"));
  if (day < today) nav.append(button("后一天", () => openCheckins(addDays(day, 1)), "life-link"));
  if (day !== addDays(today, -1)) nav.append(button("昨天", () => openCheckins(addDays(today, -1)), "life-link"));
  if (day !== today) nav.append(button("回到今天", () => openCheckins(today), "life-link"));
  nav.append(el("small", "", lifeDayMode(day) + (daySettings(day).low ? " · 保底" : "")));
  panel.append(nav, lifeUndoButton(day));
  function line(row, action) {
    const { rule } = row;
    const element = el("div", "life-line stamp-line");
    element.dataset.record = rule.id;
    const label = el("span", "plan-text", rule.title);
    if (rule.note) label.append(el("small", "", rule.note));
    element.append(el("time", "", rule.time || "随时"), label);
    if (action === "恢复") element.append(planAction(rule, day, true, row.item));
    else element.append(checkinButton(row, day, action));
    if (action === "补卡" && rule.route !== "gym") element.append(planAction(rule, day, false, row.item));
    return element;
  }
  panel.append(el("h3", "", "待补卡 " + missed.length + "　·　已打卡 " + done.length));
  if (!missed.length) {
    const hasPlan = done.length || open.length || skipped.length;
    panel.append(el("p", "", hasPlan ? "这一天没有需要补的打卡。" : "当天没有排定的作息或家务。"));
  }
  const periods = new Map();
  for (const row of missed) {
    const time = row.rule.time;
    const name = !time ? "随时" : time < "12:00" ? "上午" : time < "18:00" ? "下午" : "晚上";
    if (!periods.has(name)) periods.set(name, []);
    periods.get(name).push(row);
  }
  for (const [name, rows] of periods) {
    const head = el("div", "stamp-head stamp-part");
    head.append(el("small", "", name));
    const plain = rows.filter(row => !row.rule.replacementCheck && !row.item.replacementCheck);
    if (plain.length > 1) {
      const batch = button("补齐这 " + plain.length + " 项", async () => {
        batch.disabled = true;
        await completeTogether(plain.map(row => row.item), day, true);
        batch.disabled = false;
      }, "life-link");
      batch.setAttribute("aria-label", name + "补齐 " + plain.length + " 项");
      head.append(batch);
    }
    panel.append(head, ...rows.map(row => line(row, "补卡")));
  }
  function list(key, title, rows, action) {
    if (rows.length) panel.append(lifeGroup("stamps-" + key, title, rows.map(row => line(row, action))));
  }
  list("done", "已打卡", done, "取消打卡");
  list("open", "还在进行或未到期", open, day < today ? "补卡" : "打卡");
  list("skipped", "已跳过或保底收起", skipped, "恢复");
  list("extra", "计划外打卡", extra, "取消打卡");
  if (data.checks) panel.append(button("清单已勾选 " + data.checks + " 项 ›", () => openPack("", day), "life-link"));
  return panel;
}

function checkinReport(days, selected) {
  const panel = el("section", "stamp-report");
  const week = checkinPeriod === "week";
  const start = days[0].day;
  const end = days.at(-1).day;
  const range = week ? shortDay(start) + " – " + shortDay(end) : start.slice(0, 4) + " 年 " + Number(start.slice(5, 7)) + " 月";
  const header = el("div", "stamp-head");
  const tabs = el("div", "switch");
  for (const [key, label] of [["week", "周统计"], ["month", "月统计"]]) {
    const tab = button(label, () => {
      checkinPeriod = key;
      renderCheckins();
    });
    tab.setAttribute("aria-pressed", String(checkinPeriod === key));
    tabs.append(tab);
  }
  header.append(el("h2", "", "打卡统计"), tabs);
  const controls = el("div", "stamp-period");
  const previous = button("", () => openCheckins(addDays(start, -1), "report"));
  previous.append(icon("left"));
  previous.disabled = start <= "0001-01-01";
  previous.setAttribute("aria-label", week ? "上一周" : "上个月");
  const next = button("", () => openCheckins(addDays(end, 1), "report"));
  next.append(icon("right"));
  next.disabled = end >= today;
  next.setAttribute("aria-label", week ? "下一周" : "下个月");
  controls.append(previous, el("strong", "", range), next);
  const done = days.flatMap(d => d.done).length;
  const missed = days.flatMap(d => d.missed).length;
  const total = done + missed;
  const rate = total ? Math.round(100 * done / total) + "%" : "—";
  const totals = el("div", "stamp-totals");
  for (const [name, value] of [["打卡率", rate], ["已打卡", done], ["待补卡", missed]]) {
    const stat = el("div");
    stat.append(el("strong", "", value), el("small", "", name));
    totals.append(stat);
  }
  const grid = el("div", "stamp-grid");
  for (const weekday of "一二三四五六日") grid.append(el("small", "", weekday));
  for (const data of days) {
    const date = data.day;
    const count = data.done.length;
    const size = count + data.missed.length;
    const cell = button("", () => openCheckins(date));
    if (date === start) cell.style.gridColumnStart = lifeWeek(date).weekday;
    cell.disabled = date > today;
    cell.setAttribute("aria-pressed", String(date === selected));
    const description = size ? "已打 " + count + "，待补 " + data.missed.length : "暂无到期事项";
    cell.title = date + " · " + (cell.disabled ? "未到日期" : description);
    cell.setAttribute("aria-label", cell.title);
    cell.append(el("span", "", Number(date.slice(-2))));
    if (week) cell.append(el("small", "", size ? count + "/" + size : "—"));
    if (size) {
      cell.style.setProperty("--filled", (count / size * 100) + "%");
      cell.classList.add("stamp-day");
    }
    grid.append(cell);
  }
  panel.append(header, controls, totals, grid);
  const perItem = new Map();
  for (const data of days) {
    for (const row of [...data.done, ...data.missed]) {
      const { rule } = row;
      if (!perItem.has(rule.id)) perItem.set(rule.id, { rule, done: 0, missed: [] });
      const item = perItem.get(rule.id);
      if (data.done.includes(row)) item.done++;
      else item.missed.push(data.day);
    }
  }
  const stats = [...perItem.values()].sort((a, b) => b.missed.length - a.missed.length || byLifeTime(a.rule, b.rule));
  const recorded = days.filter(d => d.done.length).length;
  const top = stats[0];
  const lines = [];
  if (total) {
    lines.push(recorded + " 天有打卡，已打 " + done + " / " + total + " 项。");
    if (done && top.missed.length > 1) lines.push("「" + top.rule.title + "」有 " + top.missed.length + " 次待补。");
  } else lines.push("这个时段还没有到期的作息或家务。");
  const extras = days.flatMap(d => d.extra).length;
  const checks = days.reduce((sum, d) => sum + d.checks, 0);
  if (extras) lines.push("计划外打卡 " + extras + " 次。");
  if (checks) lines.push("清单勾选 " + checks + " 项。");
  panel.append(el("p", "stamp-sentence", lines.join("")));
  const rows = stats.map(({ rule, done, missed }) => {
    const row = el("div", "life-line");
    const name = el("span", "plan-text", rule.title);
    name.append(el("small", "", [rule.time, rule.section].filter(Boolean).join(" · ")));
    row.append(name, el("strong", "", done + " / " + (done + missed.length)));
    if (missed.length) {
      const go = button("去补卡", () => {
        openCheckins(missed[0]);
        const target = all(".stamp-detail .stamp-line").find(line => line.dataset.record === rule.id);
        target?.querySelector(".stamp-action")?.focus({ preventScroll: true });
        target?.scrollIntoView({ block: "center" });
      }, "life-link");
      go.title = shortDay(missed[0]) + " · " + rule.title;
      row.append(go);
    }
    return row;
  });
  if (rows.length) panel.append(lifeGroup("stamp-stats", "各项打卡情况", rows));
  panel.append(el("p", "stamp-hint", "按打卡归属日统计作息和家务。已跳过、保底收起和还没到期的事项不计入打卡率。"));
  return panel;
}

function renderCheckins() {
  requireLifeSpace();
  const selected = checkinDate || today;
  const week = checkinPeriod === "week";
  const start = week ? lifeWeek(selected).monday : monthStart(selected);
  const end = week ? addDays(start, 6) : monthEnd(start);
  const history = checkinHistory();
  const items = lifeItems("routine", "chore", "check");
  const clock = new Date().toTimeString().slice(0, 5);
  lifeClock = clock;
  const days = [];
  for (let day = start; day <= end; day = addDays(day, 1)) days.push(checkinDay(day, history, clock, items));
  const page = el("div", "stamp-page");
  page.dataset.view = checkinView;
  const tabs = el("div", "stamp-tabs switch");
  for (const [key, name] of [["day", "按天补卡"], ["report", "打卡统计"]]) {
    const tab = button(name, () => openCheckins(selected, key));
    tab.setAttribute("aria-pressed", String(key === checkinView));
    tabs.append(tab);
  }
  page.append(tabs, checkinReport(days, selected), checkinDetail(days.find(d => d.day === selected)));
  results.replaceChildren(page);
}
