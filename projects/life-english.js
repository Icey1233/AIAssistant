"use strict";

let englishPeriod = "week";
let englishAnchor = "";
function resetEnglish() {
  englishPeriod = "week";
  englishAnchor = "";
}

function englishRange(day, period) {
  if (period === "all") return null;
  if (period === "month") {
    const start = monthStart(day);
    return [start, addDays(monthStart(addDays(start, 31)), -1)];
  }
  const start = lifeWeek(day).monday;
  return [start, addDays(start, 6)];
}

function englishInRange(item, range) {
  return !range || (item.onDay >= range[0] && item.onDay <= range[1]);
}

function englishTotals(entries) {
  const totals = { newWords: 0, reviewWords: 0, minutes: 0 };
  for (const entry of entries) {
    if (entry.englishType !== "log" || entry.removed) continue;
    for (const key of Object.keys(totals)) totals[key] += entry[key];
  }
  return totals;
}

function englishSummary(item) {
  return [item.newWords && "新背 " + item.newWords + " 个单词",
    item.reviewWords && "复习 " + item.reviewWords + " 个单词",
    item.minutes && item.minutes + " 分钟"].filter(Boolean).join(" · ");
}

function validateEnglish(item) {
  if (!["log", "plan"].includes(item.englishType) || !validDay(item.onDay) ||
      typeof item.flexible !== "boolean" || (item.flexible && item.englishType !== "plan")) {
    throw new Error("请检查英语安排或记录日期。");
  }
  for (const key of ["newWords", "reviewWords", "minutes"]) {
    if (!Number.isSafeInteger(item[key]) || item[key] < 0 || item[key] > (key === "minutes" ? 1440 : 999999)) {
      throw new Error("单词数和分钟数请填非负整数，时长不能超过 1440 分钟。");
    }
  }
  if (item.englishType === "log" && !englishSummary(item) && !item.note?.trim()) {
    throw new Error("记一个数字或写一句备注就好。");
  }
  if (item.appUrl) {
    let url;
    try { url = new URL(item.appUrl); } catch {}
    if (typeof item.appUrl !== "string" || url?.protocol !== "https:" || url.username || url.password) {
      throw new Error("请填写以 https:// 开头的学习软件网址，或留空。");
    }
  }
}

function englishDate(day) {
  return (day.slice(0, 4) === today.slice(0, 4) ? "" : day.slice(0, 4) + "年") + shortDay(day);
}

function englishWhen(item) {
  if (!item.flexible) return englishDate(item.onDay) + " 周" + "日一二三四五六"[new Date(item.onDay).getUTCDay()];
  const [first, last] = englishRange(item.onDay, "week");
  return (first === lifeWeek(today).monday ? "本周" : englishDate(first) + "至" + shortDay(last)) + "有空时";
}

function editEnglish(type, item = {}, seed = {}) {
  requireLifeSpace();
  const plan = type === "plan";
  const base = item.id ? item : seed;
  const anchor = englishAnchor || today;
  const range = englishRange(anchor, englishPeriod);
  const suggested = englishInRange({ onDay: today }, range) ? today : anchor;
  const initial = base.onDay || suggested;
  const title = plan ? (item.id ? "调整安排" : "安排一次") : (item.id ? "修改进度" : "记英语进度");
  beginDialog(title, plan ? "保存安排" : "保存进度", async data => {
    if (!plan && data.onDay > today) throw new Error("进度只能记在今天或过去的日子。");
    const entry = {
      englishType: type, onDay: data.onDay, flexible: plan && !!data.flexible,
      section: data.section?.trim() || "", place: data.place.trim(), appUrl: data.appUrl?.trim() || "",
      minutes: Number(data.minutes), newWords: Number(data.newWords || 0), reviewWords: Number(data.reviewWords || 0),
      note: data.note.trim(),
    };
    entry.title = plan ? (entry.place || "英语学习") + " · " + (entry.flexible ? shortDay(lifeWeek(entry.onDay).monday) + "这周" : shortDay(entry.onDay))
      : "英语 · " + (englishSummary(entry) || entry.note.slice(0, 40));
    validateEnglish(entry);
    await lifeUpdate(item.id ? item : { category: "english" }, entry);
    if (section === "english" && !englishInRange(entry, range)) {
      englishAnchor = entry.onDay;
      renderEnglish();
    }
  });
  const date = field("onDay", plan ? "日期" : "学习日期", "date", !plan && initial > today ? today : initial, true, true);
  if (plan) {
    const flex = field("flexible", "这一周有空时都行", "checkbox", base.flexible ?? true, false, true);
    const showWeek = () => {
      date.parentElement.firstChild.textContent = flex.checked ? "选这周的任意一天来定位周次" : "计划日期";
      if (date.value && flex.checked) {
        const [first, last] = englishRange(date.value, "week");
        flex.parentElement.firstChild.textContent = shortDay(first) + "至" + shortDay(last) + "，有空时都行";
      } else flex.parentElement.firstChild.textContent = "这一周有空时都行";
    };
    date.onchange = flex.onchange = showWeek;
    showWeek();
    field("section", "方便的时段（选填）", "text", base.section).placeholder = "比如通勤时、晚饭后";
  } else {
    date.max = today;
    for (const [key, label] of [["newWords", "新背单词（个）"], ["reviewWords", "复习单词（个）"]]) {
      const input = field(key, label, "number", item[key] || "");
      input.min = "0";
      input.max = "999999";
      input.inputMode = "numeric";
      input.placeholder = "选填";
    }
  }
  const minutes = field("minutes", plan ? "预计时长（分钟）" : "实际时长（分钟）", "number", (plan ? base.minutes : item.minutes) || "");
  minutes.min = "0";
  minutes.max = "1440";
  minutes.inputMode = "numeric";
  minutes.placeholder = "选填";
  field("place", "学习软件（选填）", "text", base.place, false, plan).maxLength = 60;
  if (plan) field("appUrl", "软件网址（选填）", "url", base.appUrl, false, true).placeholder = "https://";
  field("note", "备注（选填）", "textarea", plan ? base.note : item.note, false, true).rows = 2;
  if (item.id) recordFields.append(button("移入回收站", async () => {
    await trash(item);
    if (!records.some(r => r.id === item.id)) recordDialog.close();
  }, "danger-link"));
  recordDialog.showModal();
}

function englishToolbar(anchor, range) {
  const nav = el("div", "eng-toolbar");
  const tabs = el("div", "eng-tabs");
  for (const [period, label] of [["week", "周"], ["month", "月"], ["all", "累计"]]) {
    const tab = button(label, () => {
      englishPeriod = period;
      englishAnchor = "";
      renderEnglish();
    });
    tab.setAttribute("aria-pressed", String(englishPeriod === period));
    tabs.append(tab);
  }
  nav.append(tabs);
  if (range) {
    const week = englishPeriod === "week";
    const dates = el("div", "eng-dates");
    const change = direction => {
      englishAnchor = addDays(direction < 0 ? range[0] : range[1], direction);
      renderEnglish();
    };
    const arrow = direction => {
      const btn = button("", () => change(direction));
      btn.setAttribute("aria-label", (direction < 0 ? "上一" : "下一") + (week ? "周" : "个月"));
      btn.append(icon(direction < 0 ? "left" : "right"));
      return btn;
    };
    const text = week ? englishDate(range[0]) + " – " + shortDay(range[1]) : anchor.slice(0, 4) + "年" + Number(anchor.slice(5, 7)) + "月";
    dates.append(arrow(-1), el("strong", "", text), arrow(1));
    if (!englishInRange({ onDay: today }, range)) {
      dates.append(button(week ? "本周" : "本月", () => { englishAnchor = ""; renderEnglish(); }, "life-link"));
    }
    nav.prepend(dates);
  } else nav.prepend(el("strong", "", "所有学习记录"));
  return nav;
}

function englishPlanRow(item) {
  const row = el("article", "eng-plan");
  const actions = el("div", "eng-actions");
  row.append(el("strong", "", englishWhen(item)));
  const meta = [item.section, item.minutes && "约 " + item.minutes + " 分钟", item.place].filter(Boolean);
  if (meta.length) row.append(el("p", "", meta.join(" · ")));
  if (item.note) row.append(el("p", "eng-note", item.note));
  if (item.appUrl) {
    const link = el("a", "life-link", "打开" + (item.place || "学习软件") + " ↗");
    link.href = item.appUrl;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    actions.append(link);
  }
  actions.append(button("调整", () => editEnglish("plan", item), "life-link"),
    button("下周也安排", () => editEnglish("plan", {}, { ...item, onDay: addDays(item.onDay, 7) }), "life-link"),
    button("记进度", () => editEnglish("log", {}, { place: item.place, onDay: item.flexible ? today : item.onDay }), "life-link"));
  row.append(actions);
  return row;
}

function renderEnglish() {
  requireLifeSpace();
  const anchor = englishAnchor || today;
  const range = englishRange(anchor, englishPeriod);
  const visible = lifeItems("english").filter(item => englishInRange(item, range));
  const plans = visible.filter(item => item.englishType === "plan").sort((a, b) => a.onDay.localeCompare(b.onDay));
  const logs = visible.filter(item => item.englishType === "log").sort((a, b) => b.onDay.localeCompare(a.onDay) || b.updated - a.updated);
  const root = el("section", "english-space");
  const summary = el("section", "eng-summary");
  const totals = englishTotals(logs);
  const intro = el("div", "eng-intro");
  intro.append(el("h2", "", logs.length ? "学习小记" : "有空就学一点"),
    el("p", "", "按自己的节奏来，想记的时候再记。"));
  const stats = el("dl", "eng-stats");
  for (const [key, label, unit] of [["newWords", "新背单词", "个"], ["reviewWords", "复习单词", "个"], ["minutes", "学习时长", "分钟"]]) {
    const stat = el("div");
    const value = el("dd", "", totals[key] ? totals[key].toLocaleString("zh-CN") : "—");
    if (totals[key]) value.append(el("small", "", unit));
    stat.append(el("dt", "", label), value);
    stats.append(stat);
  }
  summary.append(intro, stats);
  const columns = el("div", "eng-columns");
  const left = el("section", "eng-pane");
  const header = el("header");
  const add = button("安排一次", () => editEnglish("plan"), "life-link");
  add.prepend(icon("plus"));
  header.append(el("h2", "", "学习安排"), add);
  left.append(header);
  if (!plans.length) {
    const empty = el("div", "eng-empty");
    empty.append(el("p", "", "时间可以先不定。"), el("small", "", "选个方便的时段，或直接记进度。"));
    const choices = el("div", "eng-actions");
    for (const minutes of [5, 10, 20]) {
      choices.append(button(minutes + " 分钟", () => editEnglish("plan", {}, { minutes }), "eng-chip"));
    }
    empty.append(choices);
    left.append(empty);
  }
  left.append(...plans.map(englishPlanRow));
  const right = el("section", "eng-pane");
  const history = el("header");
  history.append(el("h2", "", "进度记录"), button("记一笔", () => editEnglish("log"), "life-link"));
  right.append(history);
  const days = new Map();
  for (const item of logs) {
    if (!days.has(item.onDay)) days.set(item.onDay, []);
    days.get(item.onDay).push(item);
  }
  for (const [day, items] of days) {
    const block = el("article", "eng-day");
    const heading = el("h3", "", englishDate(day));
    const total = englishSummary(englishTotals(items));
    if (items.length > 1 && total) heading.append(el("small", "", "合计 " + total));
    block.append(heading);
    for (const item of items) {
      const line = el("div", "eng-line");
      const text = el("div");
      const metric = englishSummary(item);
      if (metric) text.append(el("strong", "", metric));
      if (item.note || item.place) text.append(el("p", "eng-note", [item.place, item.note].filter(Boolean).join(" · ")));
      line.append(text, button("编辑", () => editEnglish("log", item), "life-link"));
      block.append(line);
    }
    right.append(block);
  }
  if (!logs.length) {
    const empty = el("div", "eng-empty");
    empty.append(el("p", "", "学了多少，就记多少。"), el("small", "", "新背、复习、时长，任选一项就能保存。"));
    right.append(empty);
  }
  columns.append(left, right);
  root.append(englishToolbar(anchor, range), summary, columns);
  results.replaceChildren(root);
}
