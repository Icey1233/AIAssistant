"use strict";

const $ = (selector) => document.querySelector(selector);
const all = (selector) => [...document.querySelectorAll(selector)];
const icons = {
  globe: '<circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/>',
  document: '<path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8l-5-5Zm0 0v5h5M9 12h6m-6 4h4"/>',
  archive: '<rect x="3" y="4" width="18" height="5" rx="1.5"/><path d="M5 9v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9M10 13h4"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  office: '<path d="M3 21h18M5 21V4a1 1 0 0 1 1-1h9v18m0-13h4v13M8.5 7h3m-3 4h3m-3 4h3"/>',
  person: '<circle cx="12" cy="8" r="4"/><path d="M4 21v-1a7 6 0 0 1 7-6h2a7 6 0 0 1 7 6v1"/>',
  activity: '<path d="M12 3a9 9 0 1 0 9 9M16 4l1 .5M19.5 7l.5 1M12 8v4l3 2"/>',
  clock: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 10h18M8 15h3"/>',
  alert: '<path d="M10.3 4.5a2 2 0 0 1 3.4 0l8 13.5a2 2 0 0 1-1.7 3H4a2 2 0 0 1-1.7-3ZM12 10v4m0 3h.01"/>',
  check: '<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>',
  list: '<path d="M8 5h13M8 12h13M8 19h13M3 5h.5M3 12h.5M3 19h.5"/>',
  timeline: '<path d="M3 3v18M7 6h6m-3 6h9m-5 6h7" stroke-width="2.4"/>',
  search: '<circle cx="10.5" cy="10.5" r="7"/><path d="m16 16 5 5"/>',
  left: '<path d="m15 6-6 6 6 6"/>',
  right: '<path d="m9 6 6 6-6 6"/>',
  device: '<rect x="2.5" y="4" width="19" height="13" rx="2"/><path d="M12 17v3m-4 0h8"/>',
  box: '<path d="m12 2 9 5v10l-9 5-9-5V7Zm-9 5 9 5 9-5M12 12v10M7.5 4.5l9 5"/>',
  spark: '<path d="M11 3c0 6-3 9-9 9 6 0 9 3 9 9 0-6 3-9 9-9-6 0-9-3-9-9Zm8-1v5m-2.5-2.5h5"/>',
};

function icon(name) {
  const node = document.createElement("i");
  node.setAttribute("aria-hidden", "true");
  node.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round">' + icons[name] + '</svg>';
  return node;
}
all("[data-icon]").forEach((node) => node.replaceWith(icon(node.dataset.icon)));

const storageKey = "AIAssistant.projects.v1";
const demo = new URLSearchParams(location.search).get("demo") === "1";
const statuses = { planned: "未开始", active: "进行中", paused: "已暂停", done: "已完成" };
const groups = { company: "公司", personal: "个人" };
const editor = $("#editor");
const form = $("#edit-form");
const fields = form.elements;
const filter = $("#filter");
const search = $("#search");
const backups = $("#backups");
const confirmDialog = $("#confirm");
const dayMs = 86400000;

function localDay() {
  const now = new Date();
  return [now.getFullYear(), String(now.getMonth() + 1).padStart(2, "0"), String(now.getDate()).padStart(2, "0")].join("-");
}

function addDays(day, count) {
  return new Date(Date.parse(day) + count * dayMs).toISOString().slice(0, 10);
}

function validDay(day) {
  return typeof day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(day)
    && day >= "0001-01-01" && Number.isFinite(Date.parse(day)) && addDays(day, 0) === day;
}

function monthStart(day) {
  return day.slice(0, 7) + "-01";
}

let today = localDay();
let month = monthStart(today);
let group = "all";
let view = "list";
let editing = null;
let projects = [];

function examples() {
  const data = [
    ["版本体验优化", "company", "active", -20, -2, 85, "整理最后一轮测试反馈"],
    ["个人博客改版", "personal", "active", -10, 2, 65, "调整手机端的文章排版"],
    ["场景资源整理", "company", "active", -6, 6, 40, "核对首屏资源清单"],
    ["像素解谜原型", "personal", "paused", -15, 12, 30, "补完第二关的机关设计"],
    ["新手引导评审", "company", "planned", 4, 14, 0, "准备评审用的录屏"],
    ["手柄输入测试", "personal", "done", -12, -4, 100, ""],
  ];
  return data.map(([title, group, status, start, end, progress, step], index) => ({
    id: String(index), title, group, status, start: addDays(today, start), end: addDays(today, end),
    progress, step, notes: "", updated: Date.now(),
  }));
}

function validate(data) {
  if (!Array.isArray(data)) throw new Error("文件格式不正确");
  const ids = new Set();
  for (const p of data) {
    const valid = p && typeof p.id === "string" && p.id && !ids.has(p.id)
      && typeof p.title === "string" && p.title.trim() && p.title.length <= 80
      && typeof p.group === "string" && Object.hasOwn(groups, p.group)
      && typeof p.status === "string" && Object.hasOwn(statuses, p.status)
      && validDay(p.start) && (p.end === "" || (validDay(p.end) && p.end >= p.start))
      && (p.completedOn === undefined || (validDay(p.completedOn) && p.completedOn >= p.start))
      && Number.isInteger(p.progress) && p.progress >= 0 && p.progress <= 100
      && (p.status === "done") === (p.progress === 100)
      && (p.status !== "planned" || p.progress === 0)
      && typeof p.step === "string" && p.step.length <= 160
      && typeof p.notes === "string" && p.notes.length <= 5000
      && Number.isSafeInteger(p.updated);
    if (!valid) throw new Error("项目资料不完整或格式不正确");
    ids.add(p.id);
  }
  return data;
}

function readProjects() {
  if (demo) return projects;
  return validate(JSON.parse(localStorage.getItem(storageKey) ?? "[]"));
}

function message(node, text = "") {
  node.textContent = text;
  node.hidden = !text;
}

function load() {
  try {
    projects = readProjects();
    message($("#notice"));
    $("#create").disabled = false;
    $("#first-create").disabled = false;
    $("#backup").disabled = false;
  } catch {
    message($("#notice"), "无法读取当前浏览器的项目数据，请检查网站存储权限或备份。");
    $("#create").disabled = true;
    $("#first-create").disabled = true;
    $("#backup").disabled = true;
  }
  render();
}

async function save(change, errorBox) {
  function write() {
    const latest = readProjects();
    const next = validate(change(latest));
    if (!demo) localStorage.setItem(storageKey, JSON.stringify(next));
    projects = next;
    render();
  }
  try {
    if (!demo && navigator.locks) await navigator.locks.request(storageKey, write);
    else write();
    return true;
  } catch (error) {
    const advice = error instanceof DOMException
      ? "保存失败，请检查浏览器存储权限和剩余空间。"
      : error.message;
    message(errorBox, advice);
    return false;
  }
}

function el(tag, className = "", content = "") {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = content;
  return node;
}

function deadline(p) {
  if (!p.end || p.status === "done") return {};
  const days = (Date.parse(p.end) - Date.parse(today)) / dayMs;
  if (days < 0) return { type: "late", label: "逾期 " + -days + " 天" };
  if (days < 7) return { type: "soon", label: days === 0 ? "今天到期" : "还剩 " + days + " 天" };
  return {};
}

function matches(p, key) {
  return key === "all" || p.status === key || deadline(p).type === key;
}

function compare(a, b) {
  const completed = Number(a.status === "done") - Number(b.status === "done");
  return completed || (a.end || "z").localeCompare(b.end || "z") || b.updated - a.updated;
}

function projectButton(p, className) {
  const button = el("button", className + " " + p.group);
  button.type = "button";
  button.addEventListener("click", () => edit(p));
  const label = el("span", "project");
  const copy = el("span", "copy");
  copy.append(el("strong", "", p.title));
  const subtitle = view === "timeline" ? groups[p.group] + " · " + statuses[p.status] : p.step;
  if (subtitle) {
    const text = el("small", "", subtitle);
    if (view === "timeline") text.append(el("span", "compact-progress", " · " + p.progress + "%"));
    copy.append(text);
  }
  label.append(icon(p.group === "company" ? "box" : "spark"), copy);
  button.append(label);
  button.title = p.title + " · " + p.start + " 至 " + (p.end || "待定") + " · " + p.progress + "%";
  return button;
}

function listRow(p) {
  const row = projectButton(p, "row");
  const category = el("span", "tag", groups[p.group]);
  category.prepend(icon(p.group === "company" ? "office" : "person"));
  const due = deadline(p);
  const start = el("span", "date start", p.start.replaceAll("-", "."));
  const end = el("span", "date end " + (due.type || ""), p.end ? p.end.replaceAll("-", ".") : "—");
  if (due.label) end.append(el("small", "", due.label));
  const status = el("span", "status " + p.status, statuses[p.status]);
  const progress = el("span", "progress", p.progress + "%");
  const track = el("span");
  const fill = el("i");
  fill.style.width = p.progress + "%";
  track.append(fill);
  progress.prepend(track);
  if (due.label) progress.append(el("small", "mobile-due " + due.type, due.label));
  const editIcon = icon("right");
  editIcon.className = "edit";
  row.append(category, status, start, end, progress, editIcon);
  return row;
}

function renderList(items) {
  const head = el("div", "row table-head");
  for (const label of ["项目 / 下一步", "归属", "状态", "开始日期", "截止日期", "进度"]) {
    head.append(el("span", "", label));
  }
  $("#results").replaceChildren(head, ...items.map(listRow));
}

function scheduledEnd(project) {
  if (project.end || project.status !== "done") return project.end;
  return project.completedOn || project.start;
}

function renderTimeline(items, days) {
  const panel = el("div", "timeline");
  panel.style.setProperty("--days", days);
  const head = el("div", "time-row");
  const dates = el("span", "track days");
  const background = el("span", "track");
  for (let i = 0; i < days; i++) {
    const day = addDays(month, i);
    const weekend = [0, 6].includes(new Date(day).getUTCDay());
    const cls = day === today ? "now" : weekend ? "weekend" : "";
    dates.append(el("span", cls, String(i + 1)));
    background.append(el("em", cls));
  }
  head.append(el("strong", "", "项目 / 状态"), dates);
  panel.append(head);
  for (const p of items) {
    const row = projectButton(p, "time-row");
    const lane = background.cloneNode(true);
    const left = Math.max(0, (Date.parse(p.start) - Date.parse(month)) / dayMs);
    const end = scheduledEnd(p);
    const right = end ? Math.min(days, (Date.parse(end) - Date.parse(month)) / dayMs + 1) : days;
    const bar = el("span", "bar" + (end ? "" : " open"));
    bar.style.setProperty("--left", 100 * left / days + "%");
    bar.style.setProperty("--width", 100 * (right - left) / days + "%");
    const fill = el("i");
    fill.style.width = p.progress + "%";
    bar.append(fill);
    if (right - left >= 3) bar.append(el("b", "", p.progress + "%"));
    lane.append(bar);
    row.append(lane);
    row.setAttribute("aria-label", row.title + "，" + groups[p.group] + "，" + statuses[p.status]);
    panel.append(row);
  }
  $("#results").replaceChildren(panel);
  const todayColumn = dates.querySelector(".now");
  if (todayColumn && panel.scrollWidth > panel.clientWidth) {
    const dayNumber = Number(today.slice(-2)) - 1;
    const available = panel.clientWidth - head.firstChild.offsetWidth;
    panel.scrollLeft = (dayNumber + 0.5) * dates.offsetWidth / days - available / 2;
  }
}

function render() {
  const first = !projects.length && !demo;
  $("main").classList.toggle("first", first);
  $("#first-create").hidden = !first;
  const scoped = projects.filter((p) => group === "all" || group === p.group);
  const query = search.value.toLowerCase().trim();
  let items = scoped.filter((p) => matches(p, filter.value)
    && (p.title + " " + p.step).toLowerCase().includes(query)).sort(compare);

  $(".today").textContent = new Intl.DateTimeFormat("zh-CN", {
    year: "numeric", month: "long", day: "numeric", weekday: "long", timeZone: "UTC",
  }).format(new Date(today));
  for (const button of all("[data-group]")) {
    const key = button.dataset.group;
    button.setAttribute("aria-pressed", String(key === group));
    button.querySelector("span").textContent = projects.filter((p) => key === "all" || p.group === key).length;
  }
  for (const button of all("[data-filter]")) {
    const key = button.dataset.filter;
    button.setAttribute("aria-pressed", String(key === filter.value));
    button.querySelector("b").textContent = scoped.filter((p) => matches(p, key)).length;
  }
  for (const button of all("[data-view]")) {
    button.setAttribute("aria-pressed", String(button.dataset.view === view));
  }

  const lastDay = new Date(month);
  lastDay.setUTCMonth(lastDay.getUTCMonth() + 1, 0);
  const monthDays = lastDay.getUTCDate();
  const last = addDays(month, monthDays - 1);
  $(".month-bar").hidden = view !== "timeline";
  if (view === "timeline") {
    $("#month").textContent = month.slice(0, 4) + " 年 " + Number(month.slice(5, 7)) + " 月";
    $("#prev").disabled = month === "0001-01-01";
    $("#next").disabled = month === "9999-12-01";
    items = items.filter((p) => {
      const end = scheduledEnd(p);
      return p.start <= last && (!end || end >= month);
    });
  }

  $("#results").replaceChildren();
  $(".empty").hidden = items.length > 0;
  if (items.length) {
    if (view === "list") renderList(items);
    else renderTimeline(items, monthDays);
  } else {
    $(".empty h2").textContent = first ? "开始你的第一个项目" : "没有符合条件的项目";
    $(".empty p").textContent = first ? "记下开始日期和下一步，随时切换列表和时间轴。" : "试试其他分类、状态或日期。";
    $(".empty a").hidden = !first || demo;
    $("#reset").hidden = first;
  }
  $("#total").textContent = "共 " + items.length + " 个项目";
}

function updateProgress() {
  form.querySelector("output").textContent = fields.progress.value + "%";
}

function edit(project = null) {
  editing = project;
  form.reset();
  message(form.querySelector('[role="alert"]'));
  $("#editor-title").textContent = project ? "编辑项目" : "新建项目";
  $("#delete").hidden = !project;
  $("#project-links").hidden = !project;
  $("#pinned").hidden = true;
  if (project) showProjectRules(project);
  const values = project ?? {
    title: "", group: group === "all" ? "company" : group, status: "planned",
    start: today, end: "", progress: 0, step: "", notes: "",
  };
  for (const key of ["title", "group", "status", "start", "end", "progress", "step", "notes"]) {
    fields[key].value = values[key];
  }
  fields.title.setCustomValidity("");
  fields.end.min = fields.start.value;
  updateProgress();
  editor.showModal();
}

fields.start.oninput = () => { fields.end.min = fields.start.value; };
fields.title.oninput = () => fields.title.setCustomValidity("");
fields.status.onchange = () => {
  if (fields.status.value === "done") fields.progress.value = 100;
  else if (fields.status.value === "planned") fields.progress.value = 0;
  else if (fields.progress.value === "100") fields.progress.value = 0;
  updateProgress();
};
fields.progress.oninput = () => {
  const progress = Number(fields.progress.value);
  if (progress === 100) fields.status.value = "done";
  else if (fields.status.value === "done" || (progress > 0 && fields.status.value === "planned")) {
    fields.status.value = "active";
  }
  updateProgress();
};

function checkRevision(items, original) {
  if (original && items.find((p) => p.id === original.id)?.updated !== original.updated) {
    throw new Error("其他标签页已修改此项目，请关闭窗口后重新打开。");
  }
}

form.onsubmit = async (event) => {
  event.preventDefault();
  const data = Object.fromEntries(new FormData(form));
  data.title = data.title.trim();
  if (!data.title) {
    fields.title.setCustomValidity("请填写项目名称");
    fields.title.reportValidity();
    return;
  }
  data.progress = Number(data.progress);
  const original = editing;
  if (data.status === "done") {
    const completed = original?.completedOn || today;
    data.completedOn = completed < data.start ? data.start : completed;
  }
  data.id = original?.id ?? crypto.randomUUID();
  data.updated = Math.max(Date.now(), (original?.updated ?? 0) + 1);
  const saved = await save((items) => {
    checkRevision(items, original);
    return [...items.filter((p) => p.id !== data.id), data];
  }, form.querySelector('[role="alert"]'));
  if (!saved) return;
  editor.close();
  if (group !== "all") group = data.group;
  if (!matches(data, filter.value)) filter.value = "all";
  search.value = "";
  const end = scheduledEnd(data);
  if (view === "timeline" && (monthStart(data.start) > month || (end && end < month))) {
    month = monthStart(data.start);
  }
  render();
};

function ask(title, description, action, destructive = false) {
  $("#confirm-title").textContent = title;
  confirmDialog.querySelector("p").textContent = description;
  const button = confirmDialog.querySelector('[value="ok"]');
  button.textContent = action;
  button.className = destructive ? "danger" : "primary";
  confirmDialog.returnValue = "cancel";
  confirmDialog.showModal();
  return new Promise((resolve) => {
    confirmDialog.addEventListener("close", () => resolve(confirmDialog.returnValue === "ok"), { once: true });
  });
}

$("#delete").onclick = async () => {
  const original = editing;
  if (!await ask("删除项目？", "将删除「" + original.title + "」及其项目备注。已有日志、反馈和档案仍可按原项目名查找。", "确认删除", true)) return;
  const removed = await save((items) => {
    checkRevision(items, original);
    return items.filter((p) => p.id !== original.id);
  }, form.querySelector('[role="alert"]'));
  if (removed) editor.close();
};
for (const button of all("[data-close]")) {
  button.onclick = () => button.closest("dialog").close();
}
$("#create").onclick = () => edit();
$("#first-create").onclick = () => edit();
$("#backup").onclick = () => {
  message(backups.querySelector('[role="alert"]'));
  backups.showModal();
};
$("#export").onclick = async () => {
  let file;
  try {
    const records = await exportRecords();
    file = new Blob([JSON.stringify({ format: storageKey, projects, records })], { type: "application/json" });
  } catch {
    message(backups.querySelector('[role="alert"]'), "导出失败，请检查本机存储和可用空间。");
    return;
  }
  const link = el("a");
  link.href = URL.createObjectURL(file);
  link.download = "猫死机-项目备份-" + today + ".json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  backups.close();
};
$("#import").onclick = () => $("#file").click();
$("#file").onchange = async (event) => {
  const file = event.target.files[0];
  event.target.value = "";
  if (!file) return;
  const errorBox = backups.querySelector('[role="alert"]');
  let incoming;
  let records;
  try {
    const data = JSON.parse(await file.text());
    if (data.format !== storageKey) throw new Error();
    incoming = validate(data.projects);
    records = decodeRecords(data.records ?? []);
  } catch {
    message(errorBox, "无法读取备份，请选择由本页导出的完整 JSON 文件。");
    return;
  }
  if (!await ask("导入备份？", "文件里有 " + incoming.length + " 个项目和 " + records.length + " 条相关记录。按最近保存时间合并。", "确认导入")) return;
  try {
    await mergeRecords(records);
  } catch {
    message(errorBox, "记录导入失败，请检查可用空间和文件内容。");
    return;
  }
  const imported = await save((items) => {
    const merged = new Map(items.map((p) => [p.id, p]));
    for (const project of incoming) {
      if (!merged.has(project.id) || merged.get(project.id).updated < project.updated) {
        merged.set(project.id, project);
      }
    }
    return [...merged.values()];
  }, errorBox);
  if (imported) {
    backups.close();
    reset();
    showSection();
  } else {
    message(errorBox, "工作记录已合并，项目清单保存失败。请检查可用空间后重新导入。");
  }
};

function reset() {
  filter.value = "all";
  search.value = "";
  group = "all";
  view = "list";
  month = monthStart(today);
  render();
}
$("#reset").onclick = reset;
for (const button of all("[data-group]")) {
  button.onclick = () => {
    group = button.dataset.group;
    render();
  };
}
for (const button of all("[data-filter]")) {
  button.onclick = () => {
    filter.value = filter.value === button.dataset.filter ? "all" : button.dataset.filter;
    render();
  };
}
for (const button of all("[data-view]")) {
  button.onclick = () => {
    view = button.dataset.view;
    render();
  };
}
search.oninput = render;
filter.onchange = render;
$("#prev").onclick = () => { month = monthStart(addDays(month, -1)); render(); };
$("#next").onclick = () => { month = monthStart(addDays(month, 31)); render(); };
$("#current").onclick = () => { month = monthStart(today); render(); };

if (demo) {
  projects = examples();
  $(".demo-note").hidden = false;
  $("#backup").hidden = true;
  $("#storage-hint").hidden = true;
} else {
  window.addEventListener("storage", (event) => {
    if (event.key === storageKey || event.key === null) load();
  });
}
setInterval(() => {
  const next = localDay();
  if (next === today) return;
  if (month === monthStart(today)) month = monthStart(next);
  today = next;
  render();
}, 60000);
load();
