"use strict";

const $ = (selector) => document.querySelector(selector);
const all = (selector) => [...document.querySelectorAll(selector)];
const icons = {
  down: '<path d="m6 9 6 6 6-6"/>',
  arrow: '<path d="M4 12h16m-6-6 6 6-6 6"/>',
  turn: '<path d="M20 5v10H4m5-5-5 5 5 5"/>',
  flag: '<path d="M5 21V4c5-4 9 4 15 0v10c-6 4-10-4-15 0"/>',
  message: '<path d="M20 11a8 8 0 0 1-8 8H4l1-4A8 8 0 1 1 20 11ZM8 10h8m-8 3h5"/>',
  branch: '<path d="M6 3v12m12-6c0 5-6 8-9 8"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="6" r="3"/>',
  sunrise: '<path d="M2 17h20M5 21h14M6 17a6 6 0 1 1 12 0M12 3v4M3 8l2 2m16-2-2 2"/>',
  panel: '<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M9 4v16"/>',
  settings: '<path d="M3 7h4m4 0h10M3 17h10m4 0h4"/><circle cx="9" cy="7" r="2.5"/><circle cx="15" cy="17" r="2.5"/>',
  nextDay: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 10h18M9 15h6m-2-2 2 2-2 2"/>',
  external: '<path d="M6 18 18 6M7 6h11v11"/>',
  dots: '<path stroke-width="3.5" d="M5 12h.01M12 12h.01M19 12h.01"/>',
  meals: '<path d="M3 11h18a9 9 0 0 1-18 0Zm5 9h8M8 8c-3-3 2-3 0-6m5 6c-3-3 2-3 0-6m5 6c-3-3 2-3 0-6"/>',
  cats: '<path d="M4 9 3 3l6 3a13 13 0 0 1 6 0l6-3-1 6c5 15-21 15-16 0Zm4 3v1m8-1v1m-5 2h2l-1 1Z"/>',
  fitness: '<path d="M7 17 17 7M3 14l7 7M1 17l6 6M14 3l7 7M17 1l6 6M5 16l-2 2m5 1-2 2M16 5l2-2m1 5 2-2"/>',
  home: '<path d="M3 10l9-7 9 7v10a1 1 0 0 1-1 1h-5v-8H9v8H4a1 1 0 0 1-1-1Z"/>',
  wallet: '<rect x="2" y="5" width="20" height="15" rx="3"/><path d="M2 10h20M6 15h5m5 0h2"/>',
  looks: '<ellipse cx="10" cy="9" rx="6.5" ry="7.5"/><path d="M10 16.5V22M7 22h6m6-12v6m-3-3h6M8 8l2-2"/>',
  english: '<path d="M5 4h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-8l-5 4v-4H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z"/><path d="M8 9h8m-8 4h5"/>',
  book: '<path d="M12 6Q8 3 2 5v14q6-2 10 1 4-3 10-1V5Q16 3 12 6v14"/>',
  compass: '<circle cx="12" cy="12" r="9"/><path d="m16 8-2.5 5.5L8 16l2.5-5.5Z"/>',
  pencil: '<path d="m4 16 12-12a2.8 2.8 0 0 1 4 4L8 20l-5 1 1-5Zm10-10 4 4M13 21h8"/>',
  bag: '<rect x="4" y="6" width="16" height="15" rx="4"/><path d="M9 6V5a3 3 0 0 1 6 0v1M8 21v-5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v5M10 10h4"/>',
  broom: '<path d="m14 10 6-8M8 12l7 5M3 17c4-1 3-5 8-8l6 4c-1 3-1 6 2 8-6 1-12 0-16-4Zm5 3 2-3"/>',
  trash: '<path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15m-9 4v7m4-7v7"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/>',
  game: '<path d="M8 6h8c3 0 4 2 5 8s-2 7-5 3l-1-1H9l-1 1c-3 4-6 3-5-3s2-8 5-8Z"/><path d="M7 11h4m-2-2v4m6-1h.1M17 10h.1"/>',
  code: '<path d="m7 7-5 5 5 5m10-10 5 5-5 5m-3-14-4 18"/>',
  chart: '<path d="M3 3v18h18M8 16v-5m5 5V5m5 11V9"/>',
  folder: '<path d="M3 6a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/>',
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
const openLifeHome = new URLSearchParams(location.search).get("space") === "personal";
// Keep the checklist payload out of HTTP requests and remove it from browser history.
let packRequest = !demo && location.protocol === "https:" && location.hash.startsWith("#pack-add=")
  ? location.hash.slice("#pack-add=".length) : "";
if (packRequest) history.replaceState(null, "", "#packing");
let group = packRequest || openLifeHome || ["#english", "#looks", "#wallet", "#fitness"].includes(location.hash) ? "personal" : "company";
let view = "list";
let editing = null;
let projects = [];
const symbols = { box: "方块", game: "游戏", code: "开发", globe: "网站", chart: "数据", spark: "灵感", folder: "文件夹" };
const collapsed = new Set(preference("collapsed", []));
let projectStore = [];
function preference(name, fallback) {
  try {
    return JSON.parse(localStorage.getItem((demo ? "demo." : "") + storageKey + "." + name) ?? "null") ?? fallback;
  } catch { return fallback; }
}

function remember(name, value) {
  try {
    localStorage.setItem((demo ? "demo." : "") + storageKey + "." + name, JSON.stringify(value));
  } catch { message($("#notice"), "浏览器未能保存偏好设置，请检查可用空间。"); }
}

function setProjects(list) {
  projectStore = list;
  projects = list.filter((p) => !p.removed && p.group === group);
  if (typeof setRecords === "function" && ready) setRecords(allRecords);
}

function ancestors(project, list = projects) {
  const path = [];
  while (project.parentId) {
    const parent = list.find((p) => p.id === project.parentId);
    if (!parent || parent.group !== project.group || path.length >= 2) {
      throw new Error("请检查上级项目。项目限三级，归属需一致，不能循环关联。");
    }
    path.unshift(parent);
    project = parent;
  }
  return path;
}

function projectPath(p) {
  return [...ancestors(p), p].map((item) => item.title).join(" / ");
}

function projectSymbol(p) {
  const name = p.symbol || (p.group === "company" ? "box" : "spark");
  if (Object.hasOwn(symbols, name)) return icon(name);
  const wrapper = el("i", "uploaded");
  const image = el("img");
  image.alt = "";
  image.src = name;
  wrapper.append(image);
  return wrapper;
}

function examples() {
  const data = [
    ["版本体验优化", "company", "active", -20, -2, 85, "整理最后一轮测试反馈"],
    ["个人博客改版", "personal", "active", -10, 2, 65, "调整手机端的文章排版"],
    ["场景资源整理", "company", "active", -6, 6, 40, "核对首屏资源清单"],
    ["像素解谜原型", "personal", "paused", -15, 12, 30, "补完第二关的机关设计"],
    ["新手引导评审", "company", "planned", 4, 14, 0, "准备评审用的录屏"],
    ["手柄输入测试", "personal", "done", -12, -4, 100, ""],
  ];
  const examples = data.map(([title, group, status, start, end, progress, step], index) => ({
    id: String(index), title, group, status, start: addDays(today, start), end: addDays(today, end),
    progress, step, notes: "", updated: Date.now(),
  }));
  Object.assign(examples[0], { symbol: "game", description: "小游戏首屏与新手体验优化" });
  Object.assign(examples[2], { parentId: "0", symbol: "folder" });
  Object.assign(examples[4], { parentId: "2", symbol: "code" });
  return examples;
}

function validate(data) {
  if (!Array.isArray(data)) throw new Error("文件格式不正确");
  const ids = new Set();
  for (const p of data) {
    const valid = p && typeof p.id === "string" && p.id && !ids.has(p.id)
      && typeof p.title === "string" && p.title.trim() && p.title.length <= 80
      && (p.description === undefined || (typeof p.description === "string" && p.description.length <= 160))
      && (p.parentId === undefined || typeof p.parentId === "string")
      && (p.symbol === undefined || (typeof p.symbol === "string" && (Object.hasOwn(symbols, p.symbol)
        || (p.symbol.length <= 50000 && /^data:image\/(webp|png);base64,[A-Za-z0-9+/]+=*$/.test(p.symbol)))))
      && typeof p.group === "string" && Object.hasOwn(groups, p.group)
      && typeof p.status === "string" && Object.hasOwn(statuses, p.status)
      && validDay(p.start) && (p.end === "" || (validDay(p.end) && p.end >= p.start))
      && (p.completedOn === undefined || (validDay(p.completedOn) && p.completedOn >= p.start))
      && Number.isInteger(p.progress) && p.progress >= 0 && p.progress <= 100
      && (p.status === "done") === (p.progress === 100)
      && (p.status !== "planned" || p.progress === 0)
      && (p.history === undefined || Array.isArray(p.history))
      && typeof p.step === "string" && p.step.length <= 160
      && typeof p.notes === "string" && p.notes.length <= 5000
      && Number.isSafeInteger(p.updated);
    if (!valid) throw new Error("项目资料不完整或格式不正确");
    ids.add(p.id);
  }
  const live = data.filter((p) => !p.removed);
  for (const project of live) ancestors(project, live);
  return data;
}

function readProjects() {
  if (demo) return projectStore;
  return validate(JSON.parse(localStorage.getItem(storageKey) ?? "[]"));
}

function message(node, text = "") {
  node.textContent = text;
  node.hidden = !text;
}

function load() {
  if (protectedWorkspace && !activeLogin(cloudSession)) return;
  try {
    if (demo && !ready) setProjects(examples());
    else setProjects(readProjects());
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
    setProjects(next);
    if (!demo) scheduleBackup();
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
  if (Boolean(a.pin) !== Boolean(b.pin)) return a.pin ? -1 : 1;
  if ($("#sort-projects").value === "recent") return b.updated - a.updated;
  if ($("#sort-projects").value === "name") return a.title.localeCompare(b.title, "zh-CN");
  const completed = Number(a.status === "done") - Number(b.status === "done");
  return completed || (a.end || "z").localeCompare(b.end || "z") || b.updated - a.updated;
}

function projectButton(p, className) {
  const button = el("button", className + " " + p.group);
  button.type = "button";
  button.addEventListener("click", () => { location.hash = projectHash(p); });
  const label = el("span", "project");
  const copy = el("span", "copy");
  copy.append(el("strong", "", (p.pin ? "↑ " : "") + (p.favorite ? "★ " : "") + p.title));
  if (p.description && view === "list") copy.append(el("small", "description", p.description));
  const subtitle = view === "timeline" ? statuses[p.status] : p.step;
  if (subtitle) {
    const text = el("small", "", subtitle);
    if (view === "timeline") text.append(el("span", "compact-progress", " · " + p.progress + "%"));
    copy.append(text);
  }
  label.append(projectSymbol(p), copy);
  button.append(label);
  button.title = [p.title, p.description, p.step, p.start + " 至 " + (p.end || "待定"), p.progress + "%"].filter(Boolean).join(" · ");
  return button;
}

function statusProgress(status, progress, saved = 0) {
  if (status === "done") return 100;
  if (status === "planned") return 0;
  if (progress === 100 || progress === 0) return saved;
  return progress;
}

function saveProject(original, data, errorBox) {
  if (original) {
    const { history = [], symbol, ...prior } = original;
    if (symbol !== data.symbol && data.symbol !== undefined) prior.symbol = symbol;
    data = { ...original, ...data, history: [...history, prior] };
  }
  if (["active", "paused"].includes(data.status)) data.resume = data.progress;
  if (original && ["active", "paused"].includes(original.status) && ["done", "planned"].includes(data.status)) data.resume = original.progress;
  if (data.status === "done") {
    const completed = original?.completedOn || today;
    data.completedOn = completed < data.start ? data.start : completed;
  } else delete data.completedOn;
  data.updated = Math.max(Date.now(), (original?.updated ?? 0) + 1);
  return save((items) => {
    checkRevision(items, original);
    if (original && original.group !== data.group && items.some((p) => !p.removed && p.parentId === original.id)) {
      throw new Error("请先将子项目移到同一归属的其他上级或顶级，再更改归属。");
    }
    if (original && original.parentId !== data.parentId) delete data.formerParent;
    return [...items.filter((p) => p.id !== data.id), data];
  }, errorBox);
}

function quickEdit(project, key, control, label) {
  control.setAttribute("aria-label", project.title + " · " + label);
  control.title = "修改" + label;
  control.onchange = async () => {
    const value = control.value;
    if (value === project[key]) return;
    if (!control.checkValidity()) {
      control.value = project[key];
      message($("#notice"), "请填写有效的开始日期，截止日期不能早于开始日期。");
      return;
    }
    const next = { ...project, [key]: value };
    if (key === "status") next.progress = statusProgress(value, project.progress, project.resume);
    control.disabled = true;
    message($("#notice"));
    if (await saveProject(project, next, $("#notice"))) {
      if (detailProject?.id === project.id) showSection();
    } else {
      control.value = project[key];
      control.disabled = false;
    }
  };
}

function dateCell(project, key, due = {}) {
  const start = key === "start";
  const cell = el("span", "date editable " + key + " " + (due.type || ""));
  const input = el("input");
  input.type = "date";
  input.required = start;
  input.value = project[key];
  input.min = start ? "0001-01-01" : project.start;
  input.max = start && project.end ? project.end : "9999-12-31";
  quickEdit(project, key, input, start ? "开始日期" : "截止日期");
  cell.append(input);
  if (due.label) cell.append(el("small", "", due.label));
  return cell;
}

function statusCell(p) {
  const status = el("span", "status editable " + p.status, statuses[p.status]);
  const select = el("select");
  for (const [key, name] of Object.entries(statuses)) select.add(new Option(name, key));
  select.value = p.status;
  quickEdit(p, "status", select, "状态");
  status.append(select);
  return status;
}

function progressButton(project) {
  const control = button(project.progress + "%", () => {
    beginDialog("调整进度", "保存进度", async ({ progress }) => {
      const value = Number(progress);
      let status = project.status;
      if (value === 100) status = "done";
      else if (status === "done" || (value && status === "planned")) status = "active";
      if (!await saveProject(project, { ...project, progress: value, status }, editorError)) return false;
      showSection();
    });
    const input = field("progress", project.title + " · 进度 (%)", "number", project.progress, true, true);
    input.min = 0;
    input.max = 100;
    const slider = el("input", "full project-slider");
    slider.type = "range";
    slider.value = input.value;
    slider.setAttribute("aria-label", "拖动调整项目进度");
    slider.oninput = () => { input.value = slider.value; };
    input.oninput = () => { slider.value = input.value; };
    recordFields.append(slider);
    recordDialog.showModal();
    input.select();
  }, "progress");
  control.title = "调整进度";
  control.setAttribute("aria-label", project.title + " · 调整进度，当前 " + project.progress + "%");
  return control;
}

function listRow(p, depth) {
  const row = el("div", "row " + p.group);
  row.append(projectButton(p, "open-project"));
  const due = deadline(p);
  const start = dateCell(p, "start");
  const end = dateCell(p, "end", due);
  const status = statusCell(p);
  const progress = progressButton(p);
  const track = el("span");
  const fill = el("i");
  fill.style.width = p.progress + "%";
  track.append(fill);
  progress.prepend(track);
  if (due.label) progress.append(el("small", "mobile-due " + due.type, due.label));
  const editIcon = button("", () => preview(p), "edit");
  editIcon.title = "快速预览";
  editIcon.setAttribute("aria-label", "预览" + p.title);
  editIcon.append(icon("panel"));
  const actions = el("div", "project-buttons");
  const todo = button("", () => editTodo(null, null, p), "add-todo");
  todo.title = "为「" + p.title + "」新建待办";
  todo.setAttribute("aria-label", todo.title);
  todo.append(icon("plus"), el("span", "", "待办"));
  if (depth < 2) {
    const child = button("", () => edit(null, p), "add-child");
    child.title = "新建子项目";
    child.setAttribute("aria-label", "为「" + p.title + "」新建子项目");
    child.append(icon("plus"), el("span", "", "子项目"));
    actions.append(child);
  }
  actions.append(todo);
  actions.append(editIcon);
  row.append(status, start, end, progress, actions);
  return row;
}

// A search can reveal a collapsed branch without changing the saved tree.
const filteredBranches = new Set();
function renderList(items) {
  const head = el("div", "row table-head");
  for (const label of ["项目", "状态", "开始日期", "截止日期", "进度", "快捷操作"]) {
    head.append(el("span", "", label));
  }
  const filtered = Boolean(search.value.trim() || filter.value !== "all" || ["archived", "favorite"].includes($("#project-mode").value));
  const folded = filtered ? filteredBranches : collapsed;
  const tasks = todosByProject();
  const parentsWithTasks = new Set(projects.filter(p => p.parentId && tasks.has(p.id)).map(p => p.parentId));
  const tree = new Map();
  const matching = new Set(items);
  const visible = new Set(matching);
  for (const item of items) {
    for (const parent of ancestors(item)) visible.add(parent);
  }
  for (const item of [...visible].sort(compare)) {
    const parent = item.parentId || "";
    if (!tree.has(parent)) tree.set(parent, []);
    tree.get(parent).push(item);
  }
  const host = $("#results");
  host.replaceChildren(head);
  let toggleCount = 0;
  function appendChildren(parent, depth) {
    for (const item of tree.get(parent) || []) {
      const branch = el("div", depth ? "branch child-branch" : "branch");
      branch.style.setProperty("--depth", depth);
      const children = tree.get(item.id);
      const open = !folded.has(item.id);
      if (!matching.has(item)) branch.classList.add("context-project");
      if (children) {
        const toggle = el("button", "tree-toggle");
        toggle.append(icon("right"));
        toggle.setAttribute("aria-expanded", String(open));
        toggle.setAttribute("aria-label", (open ? "收起" : "展开") + item.title);
        toggle.onclick = () => {
          if (open) folded.add(item.id);
          else folded.delete(item.id);
          if (!filtered) remember("collapsed", [...collapsed]);
          renderList(items);
          host.querySelectorAll(".tree-toggle")[index].focus({ preventScroll: true });
        };
        const index = toggleCount++;
        branch.append(toggle);
      }
      branch.append(listRow(item, depth));
      host.append(branch);
      if (matching.has(item) && tasks.has(item.id)) {
        const expanded = open ? children?.filter(child => matching.has(child)) : null;
        const childTodos = new Set(expanded?.flatMap(child => tasks.get(child.id) || []));
        host.append(projectTodoList(item, tasks.get(item.id), depth, childTodos, parentsWithTasks.has(item.id)));
      }
      if (children && open) appendChildren(item.id, depth + 1);
    }
  }
  appendChildren("", 0);
}

function scheduledEnd(project) {
  if (project.end || project.status !== "done") return project.end;
  return project.completedOn || project.start;
}

function renderTimeline(items, days) {
  const panel = el("div", "timeline");
  panel.setAttribute("role", "region");
  panel.setAttribute("aria-label", "项目时间轴");
  panel.classList.toggle("zoom-days", timelineZoom);
  panel.style.setProperty("--days", days);
  const head = el("div", "time-row");
  const dates = el("span", "track days");
  const background = el("span", "track");
  for (let i = 0; i < days; i++) {
    const day = addDays(month, i);
    const weekday = new Date(day).getUTCDay();
    const weekend = [0, 6].includes(weekday);
    const cls = day === today ? "now" : weekend ? "weekend" : "";
    const cell = el("span", cls);
    cell.title = day + " 周" + "日一二三四五六"[weekday];
    if (day === today) cell.setAttribute("aria-current", "date");
    cell.append(el("small", "", "日一二三四五六"[weekday]), el("b", "", i + 1));
    dates.append(cell);
    background.append(el("em", cls));
  }
  head.append(el("strong", "", "项目 / 进度"), dates);
  panel.append(head);
  for (const p of items) {
    const row = projectButton(p, "time-row");
    row.dataset.tone = deadline(p).type || p.status;
    const lane = background.cloneNode(true);
    const left = Math.max(0, (Date.parse(p.start) - Date.parse(month)) / dayMs);
    const end = scheduledEnd(p);
    const right = end ? Math.min(days, (Date.parse(end) - Date.parse(month)) / dayMs + 1) : days;
    const bar = el("span", "bar" + (end ? "" : " open"));
    if (p.start < month) bar.classList.add("from-before");
    if (end && end > addDays(month, days - 1)) bar.classList.add("into-next");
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
  if (panel.scrollWidth > panel.clientWidth) {
    const showToday = todayColumn && items.some((p) => p.start <= today && (!scheduledEnd(p) || scheduledEnd(p) >= today));
    const dayNumber = showToday ? Number(today.slice(-2)) - 1 :
      Math.max(0, Math.min(...items.map((p) => (Date.parse(p.start) - Date.parse(month)) / dayMs)));
    const available = panel.clientWidth - head.firstChild.offsetWidth;
    panel.scrollLeft = (dayNumber + 0.5) * dates.offsetWidth / days - available / 2;
  }
}

function render() {
  const first = !projects.length && !demo;
  $("main").classList.toggle("first", first);
  $("#first-create").hidden = !first;
  const mode = $("#project-mode").value;
  const visible = projects.filter((p) => {
    if (mode === "all") return true;
    const archived = p.archived || ancestors(p).some((item) => item.archived);
    if (mode === "archived") return archived;
    return !archived && (mode !== "favorite" || p.favorite);
  });
  const scoped = visible;
  const query = search.value.toLowerCase().trim();
  const terms = query.split(/\s+/);
  let items = scoped.filter((p) => {
    if (!matches(p, filter.value)) return false;
    const text = [p.title, p.description, p.step, p.tags].join(" ").toLowerCase();
    return terms.every((term) => text.includes(term));
  }).sort(compare);

  $(".today").textContent = new Intl.DateTimeFormat("zh-CN", {
    year: "numeric", month: "long", day: "numeric", weekday: "long", timeZone: "UTC",
  }).format(new Date(today));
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
  $("#clear-project-query").hidden = !query && filter.value === "all" && mode === "live";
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
    $(".empty a").hidden = protectedWorkspace || !first || demo;
    $("#reset").hidden = first;
  }
  const contextCount = all("#results .context-project").length;
  $("#total").textContent = contextCount ? "匹配 " + items.length + " 个项目，另显示 " + contextCount + " 个上级" :
    "共 " + items.length + " 个项目";
}

function updateProgress() {
  form.querySelector("output").textContent = fields.progress.value + "%";
}

function parentOptions(selected) {
  const children = new Set(projects.filter((p) => editing && p.parentId === editing.id).map((p) => p.id));
  let height = children.size ? 1 : 0;
  if (children.size && projects.some((p) => children.has(p.parentId))) height = 2;
  fields.parentId.replaceChildren(new Option("无上级（顶级项目）", ""));
  for (const p of projects) {
    if (p.group !== fields.group.value || p.id === editing?.id) continue;
    const path = ancestors(p);
    if (path.length + height >= 2 || path.includes(editing)) continue;
    fields.parentId.add(new Option(projectPath(p), p.id));
  }
  fields.parentId.value = selected || "";
}

const iconTemplate = form.querySelector(".icon-choices").cloneNode(true);

async function iconFromFile(file) {
  if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) throw new Error();
  const image = await createImageBitmap(file);
  const canvas = el("canvas");
  canvas.width = canvas.height = 80;
  const size = Math.min(image.width, image.height);
  canvas.getContext("2d").drawImage(image, (image.width - size) / 2, (image.height - size) / 2, size, size, 0, 0, 80, 80);
  image.close();
  return canvas.toDataURL("image/webp", 0.88);
}

function setupIconPicker(dialog, initial, preview) {
  const picker = dialog.querySelector(".icon-choices");
  const choices = picker.querySelector(".icon-options");
  const fileInput = picker.querySelector('[type="file"]');
  const upload = picker.querySelector(".upload-icon");
  const error = dialog.querySelector('[role="alert"]');
  const submit = dialog.querySelector('[type="submit"]');
  let revision = 0;
  function select(value) {
    revision++;
    submit.disabled = false;
    picker.querySelector('[name="symbol"]').value = value;
    message(error);
    choices.replaceChildren();
    for (const [name, label] of Object.entries(symbols)) {
      const control = button("", () => select(name));
      control.title = label;
      control.setAttribute("aria-label", label);
      control.setAttribute("aria-pressed", String(name === value));
      control.append(icon(name));
      choices.append(control);
    }
    if (preview) preview.replaceChildren(projectSymbol({ symbol: value }));
    else if (!Object.hasOwn(symbols, value)) choices.append(projectSymbol({ symbol: value }));
  }
  async function read(file) {
    const request = ++revision;
    submit.disabled = true;
    try {
      const value = await iconFromFile(file);
      if (revision === request && dialog.onpaste === paste) select(value);
    } catch {
      if (revision === request && dialog.onpaste === paste) {
        submit.disabled = false;
        message(error, "无法读取图标，请使用 PNG、JPEG 或 WebP 图片。");
      }
    }
  }
  function paste(event) {
    const file = [...event.clipboardData.files].find((item) => item.type.startsWith("image/"));
    if (!file) return;
    event.preventDefault();
    read(file);
  }
  dialog.onpaste = paste;
  upload.onclick = () => fileInput.click();
  fileInput.onchange = () => {
    const file = fileInput.files[0];
    fileInput.value = "";
    if (file) read(file);
  };
  select(initial);
}

function editAvatar(project) {
  beginDialog("更换项目头像", "保存头像", async ({ symbol }) => {
    const saved = await saveProject(project, { ...project, symbol }, editorError);
    if (!saved) return false;
    showSection();
  });
  const preview = el("div", "avatar-preview project full");
  const picker = iconTemplate.cloneNode(true);
  recordFields.append(preview, picker, el("p", "full", "可直接粘贴图片（⌘V / Ctrl+V），图片将居中裁成正方形。"));
  setupIconPicker(recordDialog, project.symbol || (project.group === "company" ? "box" : "spark"), preview);
  recordDialog.showModal();
}

fields.group.onchange = () => parentOptions("");

function edit(project = null, parent = null) {
  editing = project;
  form.reset();
  message(form.querySelector('[role="alert"]'));
  $("#editor-title").textContent = project ? "编辑项目" : parent ? "新建子项目" : "新建项目";
  $("#delete").hidden = !project;
  $("#pinned").hidden = true;
  if (project) showProjectRules(project);
  const values = project ?? {
    title: "", group, status: "planned",
    start: today, end: "", progress: 0, step: "", notes: "",
  };
  for (const key of ["title", "group", "status", "start", "end", "progress", "step", "notes"]) {
    fields[key].value = values[key];
  }
  fields.tags.value = values.tags || "";
  fields.description.value = values.description || "";
  parentOptions(parent?.id || values.parentId);
  setupIconPicker(editor, values.symbol || (values.group === "company" ? "box" : "spark"));
  fields.title.setCustomValidity("");
  fields.end.min = fields.start.value;
  updateProgress();
  editor.showModal();
}

fields.start.oninput = () => { fields.end.min = fields.start.value; };
fields.title.oninput = () => fields.title.setCustomValidity("");
fields.status.onchange = () => {
  fields.progress.value = statusProgress(fields.status.value, Number(fields.progress.value), editing?.resume ?? (editing?.progress < 100 ? editing.progress : 0));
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
  data.description = data.description.trim();
  if (!data.title) {
    fields.title.setCustomValidity("请填写项目名称");
    fields.title.reportValidity();
    return;
  }
  data.progress = Number(data.progress);
  const original = editing;
  data.id = original?.id ?? crypto.randomUUID();
  const saved = await saveProject(original, data, form.querySelector('[role="alert"]'));
  if (!saved) return;
  editor.close();
  const path = ancestors(data);
  for (const parent of path) collapsed.delete(parent.id);
  remember("collapsed", [...collapsed]);
  if (!original) $("#project-mode").value = path.some((p) => p.archived) ? "archived" : "live";
  if (!matches(data, filter.value)) filter.value = "all";
  search.value = "";
  const end = scheduledEnd(data);
  if (view === "timeline" && (monthStart(data.start) > month || (end && end < month))) {
    month = monthStart(data.start);
  }
  render();
  if (detailProject || section !== "overview") {
    if (original) showSection();
    else location.hash = projectHash(data);
  }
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
  const children = projects.filter((p) => p.parentId === original.id);
  const note = children.length ? "直属子项目将提升一级。" : "";
  if (!await ask("删除项目？", "将删除「" + original.title + "」及其项目备注。" + note + "已有日志、反馈和档案仍可按原项目名查找。", "确认删除", true)) return;
  const removed = await save((items) => {
    checkRevision(items, original);
    return items.map((p) => {
      const updated = Math.max(Date.now(), p.updated + 1);
      if (p.id === original.id) return { ...p, removed: true, updated };
      if (p.parentId === original.id && !p.removed) return { ...p, parentId: original.parentId || "", updated, formerParent: original.id };
      return p;
    });
  }, form.querySelector('[role="alert"]'));
  if (removed) {
    editor.close();
    location.hash = "overview";
  }
};
for (const button of all("[data-close]")) {
  button.onclick = () => button.closest("dialog").close();
}
let timelineZoom = false;
function arrangeProjectTools() {
  const primary = el("div", "project-heading-actions");
  const template = $("#from-template");
  template.textContent = "用模板";
  template.title = "使用项目模板";
  template.setAttribute("aria-label", template.title);
  template.prepend(icon("grid"));
  primary.append(template, $("#create"));
  $("#overview .heading").append(primary);
  const clear = el("button", "link-button", "重置");
  clear.id = "clear-project-query";
  clear.title = "清除项目筛选";
  clear.setAttribute("aria-label", clear.title);
  clear.hidden = true;
  clear.onclick = () => {
    $("#project-mode").value = "live";
    filter.value = "all";
    search.value = "";
    revealMatches();
    search.focus();
  };
  const tools = $("#overview .tools");
  tools.prepend($("#project-mode"));
  tools.append($("#sort-projects"), $("#views"));
  $("#overview .query").append(clear);
  $("#overview > .row-tools").remove();
  $('#sort-projects [value="due"]').textContent = "按截止日";
  search.placeholder = "搜索项目";
  const zoom = el("button", "timeline-zoom", "放大日期");
  zoom.setAttribute("aria-pressed", "false");
  zoom.onclick = () => {
    timelineZoom = !timelineZoom;
    zoom.textContent = timelineZoom ? "全月" : "放大日期";
    zoom.setAttribute("aria-pressed", String(timelineZoom));
    render();
  };
  $(".month-bar").append(zoom);
}
arrangeProjectTools();
$("#create").onclick = () => edit();
$("#first-create").onclick = () => edit();
function reset() {
  $("#project-mode").value = "live";
  filter.value = "all";
  search.value = "";
  view = "list";
  month = monthStart(today);
  render();
}
$("#reset").onclick = reset;
for (const button of all("[data-filter]")) {
  button.onclick = () => {
    filter.value = filter.value === button.dataset.filter ? "all" : button.dataset.filter;
    revealMatches();
  };
}
for (const button of all("[data-view]")) {
  button.onclick = () => {
    view = button.dataset.view;
    render();
  };
}
function revealMatches() {
  filteredBranches.clear();
  render();
}
search.oninput = revealMatches;
filter.onchange = revealMatches;
$("#prev").onclick = () => { month = monthStart(addDays(month, -1)); render(); };
$("#next").onclick = () => { month = monthStart(addDays(month, 31)); render(); };
$("#current").onclick = () => { month = monthStart(today); render(); };

if (demo) {
  $(".demo-note").hidden = false;
  $("#backup").hidden = true;
  $("#storage-hint").hidden = true;
} else {
  window.addEventListener("storage", (event) => {
    if (event.key === storageKey || event.key === null) {
      load();
      if (detailProject) showSection();
    }
  });
}
setInterval(() => {
  if (!ready || (protectedWorkspace && !activeLogin(cloudSession))) return;
  const next = localDay();
  if (next === today) return;
  if (month === monthStart(today)) month = monthStart(next);
  today = next;
  render();
  if (ready && !reportDirty) showSection();
}, 60000);
