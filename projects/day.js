"use strict";

const repeatChoices = ["不重复", "每天", "工作日", "每周", "每月"];
const space = $("#space");
let reminderStatus = "连接本机 Codex 后同步数量";
let syncController;

async function syncReminderCounts() {
  if (demo || !ready) return;
  syncController?.abort();
  const controller = new AbortController();
  syncController = controller;
  if (!codexSession) reminderStatus = "连接本机 Codex 后同步数量";
  else {
    const counts = { company: 0, personal: 0, feedback: 0, finished: 0, personalFinished: 0 };
    counts.workdayOverrides = {};
    const latest = new Map();
    for (const item of allRecords) {
      if (item.removed || item.kind !== "follow") continue;
      const before = latest.get(item.parent);
      if (!before || (item.created ?? item.updated) > (before.created ?? before.updated)) latest.set(item.parent, item);
    }
    for (const item of allRecords) {
      if (item.removed) continue;
      if (item.kind === "lifeDay" && item.day >= today && item.mode) {
        counts.workdayOverrides[item.day] = item.mode !== "休息日";
      }
      if (item.kind === "todo") {
        if (!item.done) counts[item.group]++;
        else if (item.completed === today) counts[item.group === "company" ? "finished" : "personalFinished"]++;
      }
      if (item.kind === "feedback" && item.group === "company" &&
          !["已解决", "已搁置"].includes(latest.get(item.id)?.state || item.state)) counts.feedback++;
    }
    try {
      const result = await callCodex("/counts", codexSession.code, counts, controller.signal);
      if (controller.signal.aborted) return;
      reminderStatus = result.enabled ? "已同步 · " + new Date().toLocaleTimeString() : "本机尚未安装定时提醒";
    } catch {
      if (controller.signal.aborted) return;
      reminderStatus = "统计未同步，请重启「启动AI小助手.command」并重新连接。";
    }
  }
  if ($(".sync-status")) $(".sync-status").textContent = reminderStatus;
}

function applySpace() {
  space.value = group;
  scope.value = group;
  options(fields.group, [[group, groups[group]]], group);
  document.documentElement.dataset.space = group;
  const personal = group === "personal";
  if (localPreview && location.protocol === "http:") {
    const note = $(".demo-note");
    note.hidden = false;
    note.querySelector("span").textContent = demo ? "示例预览 · 项目和待办刷新后重置" : "本机体验 · 仅保存在此浏览器";
    const link = note.querySelector("a");
    const target = workspaceLocation(group, "today");
    if (demo) target.searchParams.delete("demo");
    else target.searchParams.set("demo", "1");
    link.href = target;
    link.firstChild.textContent = demo ? "回到本机数据 " : "查看示例 ";
  }
  renderNavigation();
  if (!personal) resetLifeView();
  const labels = { today: personal ? "生活手帐" : "今日工作台", calendar: personal ? "生活日历" : "工作日历",
    logs: personal ? "生活日记" : "工作日志", knowledge: personal ? "笔记库" : "技术知识库" };
  sections.logs[1] = personal ? "" : "每天记一件事，周报和月报就有了素材。";
  sections.logs[2] = personal ? "写日记" : "写日志";
  for (const [key, name] of Object.entries(labels)) {
    sections[key][0] = name;
    $(".modules [href='#" + key + "']").querySelector(".nav-label").textContent = name;
  }
  $("#assistant-title").textContent = personal ? "生活助手" : "工作助手";
}

space.onchange = async () => {
  const selected = space.value;
  space.value = group;
  if (!ready || selected === group || (reportDirty && !await saveReport())) return;
  const url = workspaceLocation(selected, "today");
  history.pushState(null, "", url);
  switchWorkspace(selected);
  showSection();
  window.scrollTo(0, 0);
};
function workspaceLocation(selected, target) {
  const url = new URL(location.href);
  if (selected === "personal") url.searchParams.set("space", "personal");
  else url.searchParams.delete("space");
  url.hash = target;
  return url;
}

function switchWorkspace(selected) {
  group = selected;
  expandedSteps.clear();
  pickedDay = "";
  agendaTab = "focus";
  applySpace();
  setProjects(projectStore);
  detailProject = null;
  focusedProject = reportKey = reportText.value = "";
  reportOriginal = null;
  $("#sources").replaceChildren();
  $("#project-detail").replaceChildren();
  $(".drawer-body").replaceChildren();
  $("#assistant-reset").click();
  $("#assistant-project").replaceChildren();
  resetFilters();
  projectSelect.replaceChildren();
  reset();
  message($("#notice"));
}

function taskRank(item) {
  if (item.due && item.due < today) return 0;
  if (item.due === today || item.timer) return 1;
  if (item.plan && item.plan > today) return 5;
  if (item.priority === "高") return 2;
  if (item.plan || item.state === "进行中") return 3;
  return 4;
}

function plannedTasks() {
  return records.filter((r) => r.kind === "todo" && !r.done).sort((a, b) =>
    taskRank(a) - taskRank(b) || (a.due || "z").localeCompare(b.due || "z") || compareTodos(a, b));
}

let pickedDay = "";
let agendaTab = "focus";
const shortDay = (day) => Number(day.slice(5, 7)) + "月" + Number(day.slice(8)) + "日";

function goDay(day) {
  pickedDay = day === today ? "" : day;
  if (group === "personal") lifeChoice = "";
  agendaTab = "focus";
  if (section === "house") return renderHouse();
  if (section === "routines") return renderRoutines();
  renderToday();
}

function agendaCover(focused, done) {
  const day = pickedDay || today;
  const cover = el("header", "day-cover");
  const image = el("img", "day-print");
  image.src = "./morning.jpg";
  image.alt = "";
  const content = el("div", "date-page");
  const date = el("div", "date-stamp");
  const year = button(day.slice(0, 4) + " 年", () => {
    calendarMonth = monthStart(day);
    location.hash = "calendar";
  }, "year");
  year.prepend(icon("clock"));
  year.title = "打开工作日历";
  const monthDay = el("h1", "", shortDay(day));
  const seal = el("b", "", "周" + "日一二三四五六"[new Date(day).getUTCDay()]);
  monthDay.append(seal);
  const tools = el("div", "agenda-tools");
  if (pickedDay) {
    const reset = button("回到今天", () => goDay(today));
    reset.prepend(icon("turn"));
    tools.append(reset);
  } else {
    tools.append(button("排计划", () => launchBrief("plan")), button("做复盘", () => launchBrief("wrap")));
    tools.firstChild.prepend(icon("spark"));
  }
  date.append(year);
  if (!pickedDay) {
    const total = focused.length + done.length;
    const status = button("今日完成 " + done.length + " / " + total, () => {
      agendaTab = "done";
      renderToday();
      $(".agenda-tabs [aria-pressed=true]").focus({ preventScroll: true });
    }, "today-progress");
    const meter = el("span");
    meter.style.setProperty("--progress", (total ? done.length / total * 100 : 0) + "%");
    status.append(meter);
    if (total) date.append(status);
  }
  date.append(monthDay, tools);
  content.append(date, weekStrip());
  cover.append(image, content);
  return cover;
}

function weekStrip() {
  const day = pickedDay || today;
  const start = addDays(day, -(new Date(day).getUTCDay() + 6) % 7);
  const bar = el("div", "week-strip");
  const endMonth = monthStart(addDays(start, 6));
  const days = monthEvents(monthStart(start));
  if (endMonth !== monthStart(start)) {
    for (const [date, events] of monthEvents(endMonth)) days.set(date, events);
  }
  function arrow(label, amount, glyph) {
    const control = button("", () => goDay(addDays(day, amount)));
    control.append(icon(glyph));
    control.setAttribute("aria-label", label);
    return control;
  }
  bar.append(arrow("上一周", -7, "left"));
  for (let i = 0; i < 7; i++) {
    const date = addDays(start, i);
    const choice = button("", () => goDay(date), "week-date");
    choice.append(el("small", "", "一二三四五六日"[i]), el("span", "", Number(date.slice(8))));
    choice.setAttribute("aria-label", date);
    choice.setAttribute("aria-pressed", String(date === day));
    if (date === today) choice.setAttribute("aria-current", "date");
    const count = days.get(date)?.length || 0;
    if (count) choice.classList.add("marked");
    choice.title = date + (count ? " · " + count + " 项安排" : "");
    bar.append(choice);
  }
  bar.append(arrow("下一周", 7, "right"));
  return bar;
}

function agendaDeadlines() {
  const panel = el("section", "deadline-list");
  const head = el("div", "journal-heading");
  const calendar = button("看日历", () => { calendarMonth = monthStart(today); location.hash = "calendar"; });
  calendar.append(icon("right"));
  head.append(el("h2", "", "近期节点"), calendar);
  panel.append(head);
  const items = projects.filter((p) => !p.archived && !ancestors(p).some((a) => a.archived) && deadline(p).type)
    .map((p) => ({ date: p.end, label: p.title, show: () => { location.hash = projectHash(p); } }));
  if (group === "company") {
    const first = monthStart(today);
    const next = dueDate(first) < today ? monthStart(addDays(first, 31)) : first;
    items.push({ date: dueDate(next), label: "提交 " + Number(addDays(next, -1).slice(5,7)) + " 月月报", show: () => {
      period = "month";
      reportMonth.value = addDays(next, -1).slice(0,7);
      location.hash = "reports";
    } });
  }
  for (const item of items.sort((a,b) => a.date.localeCompare(b.date))) {
    const row = button("", item.show);
    const date = el("time", item.date < today ? "overdue" : "", item.date.slice(5).replace("-", "/"));
    date.dateTime = item.date;
    row.title = item.date + " · " + item.label;
    const distance = Math.round((Date.parse(item.date) - Date.parse(today)) / dayMs);
    const relative = distance < 0 ? "逾期 " + -distance + " 天" : ["今天", "明天", "后天"][distance] || distance + " 天后";
    row.append(date, el("strong", "", item.label), el("small", distance < 0 ? "overdue" : "", relative));
    panel.append(row);
  }
  if (!items.length) panel.append(button("＋ 新建项目", () => edit(), "link-button"));
  return panel;
}

const expandedSteps = new Set();
function agendaItem(item) {
  const task = item.kind === "todo";
  const row = el("article", "brief-row");
  if (task) {
    const tick = button("", () => {
      if (item.done) return changeTodo(item, "未开始");
      if (group === "personal") return changeTodo(item, "已完成");
      editCompletion(item, [], "已完成");
    }, "day-check");
    tick.setAttribute("aria-label", (item.done ? "重新打开" : "完成") + item.title);
    if (item.done) tick.append(icon("check"));
    row.append(tick);
  } else row.append(icon(item.kind === "feedback" ? "list" : "archive"));
  const label = button("", () => preview(item), "brief-title");
  const meta = el("small");
  const note = (text, style = "") => { if (text) meta.append(el("span", style, text)); };
  if (task) {
    note(item.priority + "优先级", "importance");
    for (const link of item.links) note(projects.find(p => p.id === link.id)?.title || link.title);
    if (item.due) note((item.due === today ? "今天" : shortDay(item.due)) + "截止",
      !item.done && item.due <= today ? "overdue" : "");
    if (item.timer) note("计时中", "timing");
    if (item.plan > today) note("计划 " + shortDay(item.plan));
    if (item.done) row.classList.add("finished");
  } else {
    note([item.source, item.person].filter(Boolean).join(" · "));
    if (item.projectId) note(projectLabel(item));
    note(shortDay(item.day));
  }
  label.title = [headingOf(item), ...Array.from(meta.children, n => n.textContent)].join(" · ");
  label.append(el("strong", "", headingOf(item)), meta);
  row.append(label);
  if (group === "company" && (task || item.kind === "feedback")) {
    const resume = button("接着做", () => engineering.open(item), "day-link eng-action");
    resume.title = "查看工程与交接 · " + item.title;
    resume.append(icon("arrow"));
    row.append(resume);
  }
  if (task) {
    row.dataset.level = item.priority;
    if (!pickedDay && !item.done && taskRank(item) < 5) {
      const later = button("", () => postpone(item), "defer");
      later.title = "排到明天";
      later.setAttribute("aria-label", "排到明天 · " + item.title);
      later.append(icon("nextDay"));
      row.append(later);
    }
    const state = todoStatusSelect(item);
    state.dataset.state = todoState(item);
    state.setAttribute("aria-label", item.title + " · 待办状态");
    row.append(state);
    if (item.checklist?.length) {
      const steps = el("details", "agenda-steps");
      const count = item.checklist.filter((s) => s.startsWith("✓ ")).length;
      steps.append(el("summary", "", "检查清单　" + count + " / " + item.checklist.length));
      appendChecklist(steps, item);
      steps.open = expandedSteps.has(item.id);
      steps.ontoggle = () => {
        if (steps.open) expandedSteps.add(item.id);
        else expandedSteps.delete(item.id);
      };
      row.append(steps);
    }
  } else if (item.kind === "feedback") {
    const linked = records.find((r) => r.kind === "todo" && !r.done && r.origin === item.id);
    row.append(button("进展", () => openEntry("follow", item), "defer"),
      button(linked ? "看待办" : "转待办", () => linked ? preview(linked) : editTodo(null, item), "day-link"));
  } else row.append(button("整理", () => preview(item), "day-link"));
  return row;
}

// Keep partially typed titles when a checklist, filter or date redraws the workbench.
const dailyInputs = new Map();
function quickTask(day) {
  const host = el("form", "quick-task");
  const title = el("input");
  title.placeholder = pickedDay ? "添加 " + shortDay(day) + " 的待办" : "添加今天的待办";
  title.setAttribute("aria-label", title.placeholder);
  title.autocomplete = "off";
  title.maxLength = 160;
  const draft = dailyInputs.get(day) || { title: "", projectId: "", priority: "中" };
  title.value = draft.title;
  const actions = el("div", "task-options");
  const project = selectBox("关联项目", [["", "不关联项目"], ...todoProjectOptions()], draft.projectId);
  const priority = selectBox("优先级", priorities.map(p => [p, p + "优先级"]), draft.priority);
  function rememberInput() {
    if (title.value) dailyInputs.set(day, { title: title.value, priority: priority.value, projectId: project.value });
    else dailyInputs.delete(day);
    host.classList.toggle("typing", Boolean(title.value));
  }
  title.oninput = project.onchange = priority.onchange = rememberInput;
  rememberInput();
  const add = el("button", "quick-submit", "添加");
  add.type = "submit";
  add.append(icon("turn"));
  const full = button("详细填写", () => {
    const data = { plan: day, group, title: title.value.trim(), projectId: project.value, priority: priority.value };
    editTodo(null, data);
    recordDialog.addEventListener("close", () => {
      if (recordDialog.returnValue === "saved") {
        dailyInputs.delete(day);
        if (host.isConnected) { title.value = ""; rememberInput(); }
        else if (group === "company" && section === "today" && !detailProject) renderToday();
      }
    }, { once: true });
  });
  actions.append(project, priority, full);
  host.append(icon("plus"), title, add, actions);
  host.onsubmit = async (event) => {
    event.preventDefault();
    if (!title.value.trim()) return title.focus();
    const owner = projects.find(p => p.id === project.value);
    const item = { id: crypto.randomUUID(), kind: "todo", group, title: title.value.trim(), text: "",
      links: owner ? [{ id: owner.id, title: owner.title }] : [], priority: priority.value, state: "未开始",
      day: today, plan: day, due: "", repeat: "不重复", minutes: 0, checklist: [], files: [] };
    const controls = [...host.elements];
    controls.forEach(input => { input.disabled = true; });
    try {
      await saveTodo(item);
      dailyInputs.delete(day);
      if (section === "today" && group === item.group && (pickedDay || today) === day) {
        agendaTab = "focus";
        renderToday();
        $(".quick-task input").focus({ preventScroll: true });
      }
    } catch (error) {
      controls.forEach(input => { input.disabled = false; });
      message($("#notice"), error.message);
      title.focus();
    }
  };
  return host;
}

function dayBrief(focused, pending, done, inbox) {
  const panel = el("section", "daily-brief");
  const controls = el("div", "day-create");
  const current = pickedDay || today;
  for (const [label, glyph, action] of [
    ["添加待办", "plus", () => editTodo(null, { plan: current, group })],
    ["随手记", "pencil", quickCapture], ["启动 SOP", "list", () => chooseSop()],
  ]) {
    const control = button(label, action);
    control.prepend(icon(glyph));
    controls.append(control);
  }
  if (pickedDay) {
    const events = monthEvents(monthStart(current)).get(current) || [];
    panel.classList.add("day-agenda");
    panel.append(el("h2", "", shortDay(current) + "的安排"), quickTask(current),
      ...events.map((event) => calendarEvent(event, current, true)));
    if (!events.length) panel.append(el("p", "agenda-empty", "这天还没有安排。"));
    panel.append(controls);
    return panel;
  }
  const tabs = el("div", "agenda-tabs");
  const list = el("div", "agenda-list");
  const views = [
    ["focus", "今日待办", focused], ["pending", "待跟进", pending], ["inbox", "收件箱", inbox], ["done", "已完成", done],
  ];
  tabs.setAttribute("role", "group");
  tabs.setAttribute("aria-label", "今日事项");
  for (const [key, title, items] of views) {
    const tab = button(title, () => {
      if (key === agendaTab) return;
      agendaTab = key;
      panel.replaceWith(dayBrief(focused, pending, done, inbox));
      $(".agenda-tabs [aria-pressed=true]").focus({ preventScroll: true });
    });
    tab.append(el("span", "", items.length));
    tab.setAttribute("aria-pressed", String(key === agendaTab));
    tabs.append(tab);
    if (agendaTab !== key) continue;
    list.append(...items.map(agendaItem));
    if (!items.length) {
      const empty = el("div", "agenda-empty");
      empty.append(icon(key === "focus" && !done.length ? "sunrise" : "check"),
        el("strong", "", { focus: done.length ? "今天的待办都完成了" : "今天还没有待办", done: "今天还没有完成的待办",
          inbox: "收件箱已清空", pending: "没有需要跟进的反馈" }[key]));
      if (key === "focus" && !done.length) empty.append(el("small", "", "写下第一件事，按回车添加。"));
      list.append(empty);
    }
  }
  panel.append(tabs);
  if (agendaTab === "focus") panel.append(quickTask(current));
  panel.append(list, controls);
  if (agendaTab === "focus" && pending.length) {
    const follow = el("section", "follow-list");
    const heading = el("div", "journal-heading");
    const all = button("全部反馈", () => { location.hash = "feedback"; });
    all.append(icon("right"));
    heading.append(el("h2", "", "需要跟进"), all);
    follow.append(heading, ...pending.slice(0, 3).map(agendaItem));
    panel.append(follow);
  }
  return panel;
}

async function postpone(item) {
  const plan = addDays(today, 1);
  const late = item.due && item.due < plan;
  const info = late ? "原截止日 " + item.due + " 保留，明天仍会标为逾期。" : "计划日期改为 " + plan + "。";
  if (await ask("排到明天？", item.title + " · " + info, "确认顺延")) {
    await runAction(() => persist([{ ...item, plan, updated: Date.now() }]));
  }
}

function launchBrief(action) {
  $("#ask-assistant").click();
  $("#assistant-" + action).click();
}

function sopList() {
  const defaults = group === "company" ? [
    ["发版自检", "高", "不重复", ["核对版本号、渠道与环境", "核对资源包和依赖", "真机冷启动、登录、广告与支付回归", "确认埋点、回滚包和验收记录"]],
    ["反馈闭环", "中", "不重复", ["记录原话、版本和复现条件", "与反馈人确认验收标准", "修复并回归", "附上结果，回复并更新状态"]],
    ["下班收尾", "中", "工作日", ["整理收件箱", "补全今天的结果与卡点", "跟进未确认反馈", "排定明天第一件事"]],
  ] : [
    ["晚间复盘", "中", "每天", ["今天有什么值得记下？", "处理遗漏的小事", "留出明天自己的时间"]],
    ["每周整理", "中", "每周", ["检查日用品", "安排下一周的运动和休息", "确认约定与出行时间"]],
    ["出行准备", "中", "不重复", ["确认证件与行程", "核对随身物品和充电设备", "离家前检查门窗水电"]],
  ];
  return [...records.filter((r) => r.kind === "sop"),
    ...defaults.map(([title, priority, repeat, checklist]) => ({ title, priority, repeat, checklist }))];
}

function editSop(original) {
  beginDialog(original?.id ? "编辑 SOP" : "新建 SOP", "保存模板", async (data) => {
    const checklist = data.checklist.split("\n").map((v) => v.trim()).filter(Boolean);
    if (!checklist.length) throw new Error("请填写至少一个步骤。");
    await persist([{ ...data, checklist, title: data.title.trim(), id: original?.id || crypto.randomUUID(),
      kind: "sop", group, day: today, updated: Date.now(), files: [] }]);
    refreshView();
  });
  field("title", "清单名称", "text", original?.title, true, true);
  field("priority", "优先级", priorities, original?.priority || "中");
  field("repeat", "完成后重复", repeatChoices, original?.repeat);
  field("checklist", "步骤（每行一项）", "textarea", original?.checklist?.join("\n"), true, true).rows = 7;
  recordDialog.showModal();
}

function startSop(item, id) {
  const project = projects.find((p) => p.id === id);
  const rules = project ? records.filter((r) => r.kind === "archive" && appliesTo(r, project) && !isRetired(r) &&
    (r.type === "硬性约束" || r.type === "打包流程")) : [];
  const checklist = [...rules.map((r) => "核对" + r.type + " · " + r.title), ...item.checklist];
  const text = rules.map((r) => r.title + "\n" + r.text).join("\n\n");
  const plan = section === "today" && pickedDay ? pickedDay : today;
  editTodo(null, { ...item, projectId: id, group, plan, checklist, text, tags: "SOP" }, project);
}

function sopPanel(selected, compact) {
  const panel = el("div", "stack");
  const target = selectBox("套用到项目", [["", "不关联项目"], ...todoProjectOptions()], selected);
  panel.append(target);
  const items = el("div", compact ? "stack" : "sop-grid");
  for (const item of sopList()) {
    const card = box(item.title, el("small", "", item.checklist.length + " 步 · " + item.repeat + " · " + item.priority + "优先级"));
    const steps = el("ol");
    for (const step of item.checklist) steps.append(el("li", "", step));
    const actions = el("div", "row-tools");
    actions.append(button("生成待办", () => {
      if (drawer.open) drawer.close();
      startSop(item, target.value);
    }, "primary"), button(item.id ? "编辑" : "另存模板", () => {
      if (drawer.open) drawer.close();
      editSop(item);
    }, "link-button"));
    if (item.id) actions.append(button("删除", () => {
      if (drawer.open) drawer.close();
      trash(item);
    }, "danger-link"));
    card.append(steps, actions);
    items.append(card);
  }
  panel.append(items);
  return panel;
}

function chooseSop(id = "") {
  showDrawer("启动 SOP", sopPanel(id, true));
}
function renderSops() {
  results.replaceChildren(sopPanel("", false));
}
