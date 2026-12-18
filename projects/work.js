"use strict";

function unresolved(item) {
  return item.kind === "feedback" && !["已解决", "已搁置"].includes(historyFor(item).at(-1)?.state || item.state);
}
function dueDate(first) {
  return addDays(first, Math.min(Number(monthEnd(first).slice(-2)), submissionDay()) - 1);
}
function renderToday() {
  const open = records.filter((r) => r.kind === "todo" && !r.done).sort((a, b) =>
    (a.due || "z").localeCompare(b.due || "z") || priorities.indexOf(a.priority) - priorities.indexOf(b.priority));
  const focus = open.filter((r) => r.timer || (r.due && r.due <= today) || (r.plan && r.plan <= today) || r.priority === "高");
  const pending = records.filter(unresolved);
  const inbox = records.filter((r) => r.kind === "inbox");
  const strip = el("div", "dashboard");
  const next = dueDate(monthStart(today)) < today ? monthStart(addDays(monthStart(today), 31)) : monthStart(today);
  const date = dueDate(next);
  $("#section-hint").textContent = today + "　·　" + date + " 提交 " + Number(addDays(next, -1).slice(5, 7)) + " 月月报";
  const indicators = el("div", "indicators");
  for (const [label, value, target, glyph] of [
    ["未完成待办", open.length, "todos", "check"], ["待跟进反馈", pending.length, "feedback", "list"],
    ["待整理", inbox.length, "inbox", "archive"], ["今日已完成", records.filter((r) => r.done && r.completed === today).length, "stats", "activity"],
  ]) {
    const control = button("", () => { location.hash = target; }, "paper");
    control.append(icon(glyph), el("small", "", label), el("strong", "", value));
    indicators.append(control);
  }
  const tasks = box("今日优先");
  if (!focus.length) tasks.append(el("p", "", "今天没有到期或高优先级待办"));
  for (const item of focus) {
    const row = taskLine(item);
    row.classList.add("focus-task");
    tasks.append(row);
  }
  tasks.append(button("＋ 新建待办", () => editTodo(), "link-button"));
  const deadlines = projects.filter((p) => !p.archived && !ancestors(p).some((a) => a.archived) && deadline(p).type).sort(compare);
  if (!projects.length) tasks.prepend(button("创建第一个项目", () => edit(), "link-button"));
  strip.append(tasks, listPanel("7 天内到期与逾期", deadlines), listPanel("反馈跟进", pending.slice(0, 6)),
    dailyDrafts(), listPanel("已置顶与收藏", projects.filter((p) => p.pin || p.favorite).sort(compare)),
    listPanel("最近更新", records.filter((r) => types[r.kind]).sort((a,b) => b.updated - a.updated).slice(0, 6)));
  results.replaceChildren(indicators, strip);
}
// Keep unfinished edits across dashboard redraws and reloads of the same tab.
const draftKey = storageKey + ".dailyDrafts";
const draftEdits = new Map();
if (!demo) {
  try {
    for (const [key, draft] of JSON.parse(sessionStorage.getItem(draftKey) || "[]")) {
      if (draft.day === today) draftEdits.set(key, draft);
    }
  } catch {
    message($("#notice"), "无法读取暂存的日志草稿。");
  }
}

function storeDraftEdits() {
  if (demo) return;
  try {
    sessionStorage.setItem(draftKey, JSON.stringify([...draftEdits]));
  } catch {
    message($("#notice"), "暂存失败，请在离开页面前保存日志。");
  }
}

function draftEditor(key, entries) {
  const saved = draftEdits.get(key);
  const first = saved || entries[0];
  const added = entries.filter((r) => !saved?.activityIds.includes(r.id));
  const name = projectLabel(first);
  const seed = { day: today, projectId: first.projectId || "", group: first.group, projectName: name,
    activityIds: [...(saved?.activityIds || []), ...added.map((r) => r.id)] };
  const lines = added.map((r) => types[r.kind] + " · " + headingOf(r));
  const block = el("div", "daily-draft");
  const input = el("textarea");
  input.setAttribute("aria-label", name + " · 日志草稿");
  input.placeholder = "今天做了什么？";
  input.value = [saved?.text, ...lines].filter(Boolean).join("\n");
  input.rows = Math.min(7, Math.max(2, input.value.split("\n").length));
  const actions = el("div", "draft-actions");
  const more = button("补充详情", () => {
    scope.value = first.group;
    openEntry("logs", null, { ...seed, text: input.value });
  }, "link-button");
  const save = button("保存为日志", async () => {
    save.disabled = more.disabled = input.disabled = true;
    try {
      await persist([{ ...seed, kind: "logs", id: crypto.randomUUID(), updated: Date.now(),
        text: input.value.trim(), include: true, files: [] }]);
      draftEdits.delete(key);
      storeDraftEdits();
      if (section === "today") renderToday();
    } catch (error) {
      message($("#notice"), error.message);
      save.disabled = more.disabled = input.disabled = false;
    }
  }, "primary");
  save.disabled = !input.value.trim();
  input.oninput = () => {
    save.disabled = !input.value.trim();
    draftEdits.set(key, { ...seed, text: input.value });
    storeDraftEdits();
  };
  actions.append(more, save);
  block.append(el("strong", "", name), input, actions);
  return block;
}

function dailyDrafts() {
  const panel = box("今日日志草稿");
  const logs = records.filter((r) => r.kind === "logs");
  const submitted = new Set(logs.flatMap((r) => r.activityIds || []));
  const logged = new Set(logs.flatMap((r) => r.activityIds || [r.commitId, r.origin]));
  const byProject = new Map();
  // Automatic completion logs cover the source, but do not submit a user's draft.
  const before = draftEdits.size;
  for (const [key, draft] of draftEdits) {
    if (draft.day !== today || draft.activityIds.every((id) => submitted.has(id))) draftEdits.delete(key);
    else byProject.set(key, []);
  }
  if (before !== draftEdits.size) storeDraftEdits();
  for (const item of records) {
    if (item.day !== today || !["feedback", "follow", "release", "commit", "sample", "knowledge", "archive"].includes(item.kind) ||
      logged.has(item.id) || item.todoId) continue;
    const key = JSON.stringify([today, item.group, item.projectId || ""]);
    if (!byProject.has(key)) byProject.set(key, []);
    byProject.get(key).push(item);
  }
  for (const [key, entries] of byProject) panel.append(draftEditor(key, entries));
  if (!byProject.size) panel.append(el("p", "", "当天新增的反馈、进展、测试与版本记录会汇总到这里。"));
  panel.append(button("写日志", () => openEntry("logs"), "link-button"));
  return panel;
}
function quickCapture() {
  workEntry("inbox");
}
function workEntry(kind, original, seed = {}) {
  const base = original || seed;
  const title = { inbox: "随手记", knowledge: "技术问题", environment: "技术环境", template: "项目模板", release: "游戏版本" }[kind];
  beginDialog(title, "保存", async (data) => {
    const project = projects.find((p) => p.id === (data.projectId ?? base.projectId ?? detailProject?.id));
    const entry = { ...base, ...data, kind, group: project?.group || base.group || scope.value, projectName: project?.title,
      projectId: project?.id || "", id: original?.id || crypto.randomUUID(), updated: Date.now(), day: data.day || today, files: pendingFiles };
    if (kind === "inbox") entry.title = entry.text.trim().split("\n")[0].slice(0, 80);
    if (kind === "release") entry.title = entry.version + " · " + entry.channel + " · " + entry.state;
    if (kind === "environment") entry.title = "Unity " + entry.unity + " · " + entry.platform;
    await persist([entry]);
    refreshView();
  });
  if (kind === "inbox" || kind === "knowledge") {
    field("projectId", "关联项目", [["", "未指定"], ...todoProjectOptions()], base.projectId || detailProject?.id, false, true);
  }
  if (kind === "knowledge" || kind === "template") field("title", kind === "knowledge" ? "问题 / 现象" : "模板名称", "text", base.title, true, true);
  if (kind === "knowledge") field("cause", "原因和复现条件", "textarea", base.cause, false, true);
  if (kind === "template") {
    field("step", "默认下一步", "text", base.step, false, true).maxLength = 160;
    field("children", "默认子项目（每行一个）", "textarea", base.children, false, true);
  }
  if (kind === "release") {
    field("version", "版本号", "text", base.version, true);
    field("channel", "渠道", "text", base.channel, true);
    field("state", "发布状态", ["开发中", "测试中", "审核中", "已发布", "已回退"], base.state);
    field("day", "版本日期", "date", base.day || today, true);
  }
  if (kind === "environment") {
    field("unity", "Unity 版本", "text", base.unity, true);
    field("platform", "平台 / 渠道", "text", base.platform, true);
    field("sdk", "SDK 及版本", "text", base.sdk, false, true);
    field("packages", "包依赖", "textarea", base.packages, false, true);
  }
  const labels = { inbox: "快速记录", release: "更新说明", template: "默认备注", knowledge: "解决办法", environment: "构建配置与备注" };
  field("text", labels[kind], "textarea", base.text, ["inbox", "knowledge"].includes(kind), true).rows = 5;
  tagField(base);
  if (kind !== "template") attachments(base.files);
  recordDialog.showModal();
}
function inboxActions(item, actions) {
  for (const [kind, label] of [["todo", "待办"], ["logs", "日志"], ["feedback", "反馈"]]) {
    actions.append(button("转" + label, () => {
      drawer.close();
      if (kind === "todo") return editTodo(null, item);
      openEntry(kind, null, { group: item.group, projectId: item.projectId, title: item.title, text: item.text, files: item.files, tags: item.tags, inboxId: item.id });
    }, "link-button"));
  }
}
function collection(kind) {
  const input = el("input");
  input.type = "search";
  input.placeholder = "搜索内容、项目、文件名或标签";
  const list = el("div", "stack");
  input.oninput = () => {
    releaseUrls();
    list.replaceChildren();
    for (const item of records.filter((r) => r.kind === kind && matchesQuery(r, input.value)).sort((a,b) => b.updated - a.updated)) {
      const card = box(headingOf(item), el("small", "", [item.day, projectLabel(item), item.tags].filter(Boolean).join(" · ")));
      if (item.cause) card.append(el("p", "body-text", item.cause));
      if (item.text !== item.title) card.append(el("p", "body-text", item.text));
      addAttachments(card, item.files);
      const actions = el("div", "entry-actions");
      if (kind === "inbox") inboxActions(item, actions);
      actions.append(button("编辑", () => workEntry(kind, item)));
      recordActions(actions, item);
      card.append(actions);
      list.append(card);
    }
    if (!list.childElementCount) list.append(el("p", "paper", "暂无记录"));
  };
  input.oninput();
  results.replaceChildren(input, list);
}
$("#from-template").onclick = () => {
  const templates = records.filter((r) => r.kind === "template");
  const list = el("div", "stack");
  for (const item of templates) {
    const row = el("div", "row-tools");
    row.append(button(item.title, () => {
      drawer.close();
      beginDialog("使用模板 · " + item.title, "创建项目", async (data) => {
        const root = { ...data, step: item.step || "", notes: item.text || "", tags: item.tags || "", id: crypto.randomUUID(),
          status: "planned", start: today, end: "", progress: 0, updated: Date.now() };
        const children = (item.children || "").split("\n").map((s) => s.trim()).filter(Boolean).map((title) =>
          ({ ...root, title, notes: "", step: "", id: crypto.randomUUID(), parentId: root.id }));
        if (!await save((items) => [...items, root, ...children], editorError)) return false;
        reset();
        location.hash = projectHash(root);
      });
      field("title", "项目名称", "text", "", true);
      field("group", "项目归属", Object.entries(groups), scope.value);
      recordDialog.showModal();
    }, "link-button"), button("编辑", () => { drawer.close(); workEntry("template", item); }),
    button("删除", () => trash(item)));
    list.append(row);
  }
  list.append(button("新建模板", () => { drawer.close(); workEntry("template"); }, "primary"));
  showDrawer("项目模板", list);
};
let calendarMonth = monthStart(today);

function monthEvents(first) {
  const days = new Map();
  function add(day, kind, label, item) {
    if (!day || monthStart(day) !== first) return;
    if (!days.has(day)) days.set(day, []);
    days.get(day).push({ kind, label, item });
  }
  add(dueDate(first), "report", "月报");
  for (const project of projects) add(project.end, "due", "截止", project);
  for (const r of records) {
    if (r.kind === "todo") {
      if (r.plan === r.due) add(r.due, "due", "计划及截止", r);
      else {
        add(r.plan, "plan", "计划", r);
        add(r.due, "due", "截止", r);
      }
    } else if (["logs", "feedback", "release"].includes(r.kind)) {
      add(r.day, r.kind, types[r.kind], r);
    }
  }
  const order = ["report", "due", "plan", "release", "feedback", "logs"];
  for (const events of days.values()) {
    events.sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
  }
  return days;
}

function calendarEvent(event, day, full = false) {
  const { kind, label, item } = event;
  const title = item ? headingOf(item) : "提交上月月报";
  const control = button("", () => {
    if (item) return preview(item);
    drawer.close();
    period = "month";
    reportMonth.value = addDays(monthStart(day), -1).slice(0, 7);
    location.hash = "reports";
  }, "calendar-event");
  control.dataset.kind = kind;
  control.title = label + " · " + title;
  control.setAttribute("aria-label", control.title);
  const caption = !full && label === "计划及截止" ? "截止" : label;
  control.append(el("span", "", caption), el("strong", "", title));
  if (item?.done || item?.status === "done") control.classList.add("finished");
  if (full) {
    const context = item?.kind === "todo" ? todoState(item) : item?.projectId ? projectLabel(item) : "";
    if (context) control.append(el("small", "", context));
    control.append(icon("right"));
  }
  return control;
}

function calendarCell(day, events) {
  const cell = el("div", "calendar-day");
  if (day === today) cell.setAttribute("aria-current", "date");
  const dayNumber = String(Number(day.slice(-2)));
  const write = () => {
    drawer.close();
    openEntry("logs", null, { day });
  };
  function showDay() {
    const list = el("div", "stack day-agenda");
    if (!events.length) list.append(el("p", "", "当天暂无安排"));
    for (const event of events) list.append(calendarEvent(event, day, true));
    list.append(button("写日志", write, "primary"));
    showDrawer(day + " · " + events.length + " 项", list);
  }

  const heading = el("div", "calendar-day-head");
  const number = button(dayNumber, events.length ? showDay : write, "day-number");
  number.setAttribute("aria-label", day + (events.length ? "，查看 " + events.length + " 项" : "，写日志"));
  const create = button("", write, "add-day-log");
  create.title = day + " 写日志";
  create.setAttribute("aria-label", create.title);
  create.append(icon("plus"));
  heading.append(number, create);
  cell.append(heading);
  if (events.length) {
    const count = button(String(events.length), showDay, "day-count");
    count.setAttribute("aria-label", day + "，共 " + events.length + " 项");
    cell.append(count);
    for (const event of events.slice(0, 2)) cell.append(calendarEvent(event, day));
    if (events.length > 2) cell.append(button("另有 " + (events.length - 2) + " 项", showDay, "day-more"));
  }
  return cell;
}

function renderCalendar() {
  const controls = el("div", "calendar-controls");
  const input = el("input");
  input.type = "month";
  input.min = "0001-01";
  input.max = "9999-12";
  input.setAttribute("aria-label", "选择月份");
  input.value = calendarMonth.slice(0, 7);
  function switchMonth(day) {
    calendarMonth = monthStart(day);
    renderCalendar();
  }
  input.onchange = () => {
    if (input.value && input.validity.valid) switchMonth(input.value + "-01");
    else input.value = calendarMonth.slice(0, 7);
  };
  const prev = button("", () => switchMonth(addDays(calendarMonth, -1)));
  const next = button("", () => switchMonth(addDays(calendarMonth, 31)));
  prev.append(icon("left"));
  next.append(icon("right"));
  prev.setAttribute("aria-label", "上个月");
  next.setAttribute("aria-label", "下个月");
  prev.disabled = calendarMonth === "0001-01-01";
  next.disabled = calendarMonth === "9999-12-01";
  controls.append(prev, input, next, button("今天", () => switchMonth(today), "back-today"));

  const grid = el("div", "calendar");
  for (const weekday of "一二三四五六日") grid.append(el("span", "weekday", "周" + weekday));
  const offset = (new Date(calendarMonth).getUTCDay() + 6) % 7;
  const days = Number(monthEnd(calendarMonth).slice(-2));
  const events = monthEvents(calendarMonth);
  const size = Math.ceil((offset + days) / 7) * 7;
  for (let i = 0; i < size; i++) {
    if (i < offset || i >= offset + days) {
      grid.append(el("div", "calendar-padding"));
      continue;
    }
    const day = addDays(calendarMonth, i - offset);
    grid.append(calendarCell(day, events.get(day) || []));
  }
  const panel = el("section", "calendar-panel");
  panel.append(controls, grid);
  results.replaceChildren(panel);
}
function statistics() {
  const input = el("input");
  input.type = "month";
  input.value = today.slice(0, 7);
  const list = el("div", "dashboard");
  input.onchange = () => {
    const month = input.value;
    const items = records.filter((r) => (r.kind === "todo" ? r.completed || r.day : r.day).startsWith(month));
    const tasks = items.filter((r) => r.kind === "todo");
    const total = tasks.reduce((sum, task) => sum + elapsed(task), 0);
    list.replaceChildren(box("待办工时 · " + total + " 分钟", el("p", "", "按完成月统计，未完成按创建月。多项目待办只计一次。")),
      listPanel("已完成待办", tasks.filter((r) => r.done)), listPanel("本月反馈", items.filter((r) => r.kind === "feedback")),
      listPanel("本月日志", items.filter((r) => r.kind === "logs")));
    const chart = box("各项目投入 · 分钟");
    for (const p of projects) {
      const minutes = tasks.filter((t) => t.links[0]?.id === p.id).reduce((sum, task) => sum + elapsed(task), 0);
      if (!minutes) continue;
      const bar = el("progress");
      bar.max = total;
      bar.value = minutes;
      chart.append(el("small", "", projectPath(p) + " · " + minutes), bar);
    }
    chart.append(el("p", "", "多项目工时归首个关联项目。"));
    list.prepend(chart);
  };
  input.onchange();
  results.replaceChildren(input, list);
}
function fileCenter() {
  const input = el("input");
  input.type = "search";
  input.placeholder = "搜索文件名、项目、来源、标签";
  const grid = el("div", "resource-grid");
  input.oninput = () => {
    releaseUrls();
    grid.replaceChildren();
    for (const item of records.filter((r) => r.files?.length && matchesQuery(r, input.value)).sort((a,b) => b.updated - a.updated)) {
      const card = box(headingOf(item), summaryRow(item));
      addAttachments(card, item.files);
      for (const file of item.files.filter((file) => /^image\/(png|jpeg|webp|gif)$/.test(file.type))) {
        card.append(button("标注 / 打码 · " + file.name, () => annotate(file, ([copy]) => {
          const id = item.projectId || item.links?.[0]?.id;
          const project = projects.find((p) => p.id === id);
          runAction(() => persist([{ id: crypto.randomUUID(), kind: project ? "document" : "resource",
            title: copy.name, files: [copy], group: project?.group || item.group, day: today, updated: Date.now(),
            projectId: id || "", projectName: project?.title || item.projectName, type: "常用文档",
            url: "", text: "标注自 " + file.name, attachmentSource: item.id }]));
        }), "link-button"));
      }
      grid.append(card);
    }
    if (!grid.childElementCount) grid.append(el("p", "paper", "暂无匹配的附件"));
  };
  input.oninput();
  results.replaceChildren(input, grid);
}
