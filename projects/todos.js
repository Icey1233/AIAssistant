"use strict";

const priorities = ["高", "中", "低"];

function validCompletionUrl(value) {
  if (typeof value !== "string" || !/^https?:\/\/\S+$/i.test(value)) return false;
  try {
    return Boolean(new URL(value).hostname);
  } catch {
    return false;
  }
}

function validateTodo(item) {
  const result = item.completion;
  if (result != null && (typeof result.text !== "string" || !Array.isArray(result.urls) ||
      !result.urls.every(validCompletionUrl) || !Number.isSafeInteger(result.updated) ||
      !Number.isInteger(result.fileCount) || result.fileCount < 0 || result.fileCount > item.files.length)) {
    throw new Error("待办完成情况格式错误");
  }
  if (!priorities.includes(item.priority) || typeof item.title !== "string" || !item.title.trim() ||
      typeof item.text !== "string" || typeof item.done !== "boolean" || !Array.isArray(item.links) ||
      !item.links.every((link) => typeof link.id === "string" && link.id && typeof link.title === "string") ||
      new Set(item.links.map((link) => link.id)).size !== item.links.length) {
    throw new Error("待办格式错误");
  }
}

function todoProjectOptions() {
  return projects.map((project) => [project.id, groups[project.group] + " · " + projectPath(project)]);
}

const todoStates = ["待完成", "未开始", "进行中", "等待反馈", "已完成"];
let boardView = preference("board", false);
let todoSort = preference("todoSort", "priority");

function todoState(item) {
  return item.done ? "已完成" : item.state || "未开始";
}

// Keep the original files first so backups, revisions and the file center use the same file list.
function todoFiles(item) {
  const files = item.files || [];
  const split = files.length - (item.completion?.fileCount || 0);
  return { original: files.slice(0, split), result: files.slice(split) };
}

function editCompletion(item, pasted = [], state = todoState(item)) {
  const files = todoFiles(item);
  const prior = item.completion;
  beginDialog("记录完成情况", "保存完成情况", async ({ text, urls, state }) => {
    const links = [...new Set(urls.split(/\r?\n/).map((line) => line.trim()).filter(Boolean))];
    if (!links.every(validCompletionUrl)) throw new Error("请每行填写一个完整的 http 或 https 链接。");
    const next = { ...item, state, files: [...files.original, ...pendingFiles] };
    if (text.trim() || links.length || pendingFiles.length) {
      next.completion = { text: text.trim(), urls: links, fileCount: pendingFiles.length, updated: Date.now() };
    } else if (prior) {
      delete next.completion;
    } else if (state === todoState(item)) {
      throw new Error("请填写说明、添加链接或上传附件。");
    }
    const fromDrawer = drawer.open;
    await saveTodo(next, item);
    refreshView();
    if (fromDrawer) {
      preview(records.find((record) => record.id === item.id));
      $("#drawer .todo-completion").scrollIntoView({ block: "nearest" });
    }
  });
  recordFields.append(el("strong", "full completion-title", item.title));
  const text = field("text", "处理结果", "textarea", prior?.text, false, true);
  text.placeholder = "做了什么、验证结果、还需要跟进什么…";
  text.rows = 4;
  const urls = field("urls", "相关链接（每行一个）", "textarea", prior?.urls.join("\n"), false, true);
  urls.rows = 2;
  urls.placeholder = "https://";
  field("state", "待办状态", todoStates.slice(1), state, false, true);
  attachments([...files.result, ...pasted], { hint: "拖入附件，或直接粘贴截图", thumbnails: true });
  text.oninput = urls.oninput = () => message(editorError);
  recordDialog.showModal();
  text.focus();
}

function completionPanel(item, editable) {
  const result = item.completion;
  const panel = el("section", "paper stack todo-completion");
  const header = el("div", "completion-heading");
  header.append(el("h2", "", "完成情况"));
  if (editable) header.append(button(result ? "编辑完成情况" : "＋ 记录完成情况", () => editCompletion(item), "link-button"));
  panel.append(header);
  if (!result) {
    panel.append(el("small", "", "可直接粘贴截图，或记录处理结果、链接和附件。"));
    return panel;
  }
  if (result.text) panel.append(el("p", "completion-text", result.text));
  for (const url of result.urls) {
    if (!validCompletionUrl(url)) continue;
    const link = el("a", "completion-url", url);
    link.href = url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.prepend(icon("globe"));
    panel.append(link);
  }
  addAttachments(panel, todoFiles(item).result, true);
  panel.append(el("small", "", "更新于 " + new Date(result.updated).toLocaleString("zh-CN")));
  return panel;
}

function editTodo(original, source, selectedProject) {
  const files = original ? todoFiles(original) : { original: source?.kind === "inbox" ? source.files : [], result: [] };
  const currentId = selectedProject?.id ?? source?.projectId ?? detailProject?.id ?? (section === "todos" ? projectSelect.value : "");
  const selected = new Set(original ? original.links.map((link) => link.id) : [currentId]);
  const choices = el("div", "full todo-projects");
  const available = todoProjectOptions();
  for (const link of original?.links || []) {
    if (!projects.some((p) => p.id === link.id)) available.push([link.id, link.title + "（历史）"]);
  }
  beginDialog(original ? "编辑待办" : "新建待办", "保存待办", async (data) => {
    const links = [...choices.querySelectorAll("input:checked")].map(({ value }) => {
      const project = projects.find((p) => p.id === value);
      if (project) return { id: value, title: project.title };
      const historical = original?.links.find((link) => link.id === value);
      if (!historical) throw new Error("关联项目已变更，请重新打开待办。");
      return historical;
    });
    const item = {
      ...original, ...data, id: original?.id || crypto.randomUUID(), kind: "todo", day: original?.day || today,
      group, updated: Math.max(Date.now(), (original?.updated || 0) + 1),
      title: data.title.trim(), text: data.text.trim(), links, files: [...pendingFiles, ...files.result],
      origin: original?.origin || (source?.kind === "feedback" ? source.id : ""),
      checklist: data.checklist.trim().split("\n").filter(Boolean),
      minutes: Number(data.minutes),
    };
    if (data.plan && data.due && data.plan > data.due && (data.plan !== original?.plan || data.due !== original?.due)) {
      throw new Error("截止日期早于计划日期。");
    }
    const batch = source?.kind === "inbox" ? [{ ...source, removed: true, updated: Date.now() }] : [];
    if (original?.plan !== item.plan || original?.due !== item.due) delete item.monthDay;
    await saveTodo(item, original, batch);
    if (!detailProject && section === "todos") resetFilters();
    refreshView();
  });
  const titleField = field("title", "待办事项", "text", original?.title || source?.title, true, true);
  titleField.placeholder = "这次要做什么？";
  field("priority", "优先级", priorities, original?.priority || source?.priority || "中", true);
  field("state", "状态", todoStates.slice(1), original ? todoState(original) : "未开始");
  field("plan", "计划日期", "date", original?.plan ?? source?.plan);
  field("due", "截止日期", "date", original?.due ?? source?.due);
  if (group === "personal") {
    field("pack", "随清单提醒", [["", "根据标题识别"], ["出门", "出门时"], ["回家", "回家时"], ["无", "不提醒"]], original?.pack, false, true);
  }
  field("repeat", "完成后重复", repeatChoices, original?.repeat || source?.repeat);
  field("minutes", "已用时间（分钟）", "number", original?.minutes || 0).min = 0;
  field("contactId", "对接人", [["", "未指定"], ...colleagues().map((p) => [p.id, p.name + " " + p.role])],
    original?.contactId || source?.contactId, false, true);
  if (available.length) {
    const count = el("small");
    const header = el("strong", "", "关联项目");
    header.append(count);
    choices.append(header);
    const projectList = el("div", "todo-project-list");
    if (available.length > 6) {
      const search = el("input");
      search.type = "search";
      search.placeholder = "搜索项目名称或路径";
      search.setAttribute("aria-label", search.placeholder);
      const empty = el("small", "", "没有匹配的项目");
      empty.hidden = true;
      search.oninput = () => {
        const query = search.value.trim().toLowerCase();
        for (const label of projectList.children) label.hidden = !label.textContent.toLowerCase().includes(query);
        empty.hidden = Boolean(projectList.querySelector("label:not([hidden])"));
      };
      search.onkeydown = (event) => {
        if (event.key === "Enter" && !event.isComposing) event.preventDefault();
      };
      choices.append(search, empty);
    }
    for (const [id, title] of available) {
      const label = el("label", "check-field", title);
      const checkbox = el("input");
      checkbox.type = "checkbox";
      checkbox.value = id;
      checkbox.checked = selected.has(id);
      label.prepend(checkbox);
      projectList.append(label);
    }
    choices.append(projectList);
    projectList.onchange = () => {
      count.textContent = "可多选 · 已选 " + projectList.querySelectorAll("input:checked").length;
    };
    projectList.onchange();
    recordFields.append(choices);
  }
  field("checklist", "检查清单（每行一项）", "textarea", (original || source)?.checklist?.join("\n"), false, true);
  field("text", "备注（选填）", "textarea", original?.text || source?.text, false, true);
  tagField(original || source);
  attachments(files.original);
  recordDialog.showModal();
  titleField.focus();
}

function nextOccurrence(item) {
  const anchor = item.plan || item.due || today;
  let next = addDays(anchor, item.repeat === "每周" ? 7 : 1);
  if (item.repeat === "工作日") {
    while ([0, 6].includes(new Date(next).getUTCDay())) next = addDays(next, 1);
  }
  const monthDay = item.monthDay || Number(anchor.slice(-2));
  if (item.repeat === "每月") {
    const first = monthStart(addDays(monthStart(anchor), 31));
    next = addDays(first, Math.min(monthDay, Number(monthEnd(first).slice(-2))) - 1);
  }
  const offset = (Date.parse(next) - Date.parse(anchor)) / dayMs;
  const { completion, ...template } = item;
  return { ...template, files: todoFiles(item).original, id: crypto.randomUUID(), day: today, monthDay, plan: next,
    due: item.due ? addDays(item.due, offset) : "", state: "未开始", done: false,
    minutes: 0, completed: "", nextId: "", checklist: (item.checklist || []).map((s) => s.replace(/^✓ /, "")) };
}

function elapsed(item) {
  return (item.minutes || 0) + (item.timer ? Math.max(0, Math.ceil((Date.now() - item.timer) / 60000)) : 0);
}

async function saveTodo(item, old, batch = []) {
  item.done = item.state === "已完成";
  item.updated = Date.now();
  if (!item.done) item.completed = "";
  if (item.done && !old?.done) {
    item.completed = today;
    item.minutes = elapsed(item);
    delete item.timer;
    if (item.repeat && item.repeat !== "不重复" && !item.nextId) {
      const next = nextOccurrence(item);
      batch.push(next);
      item.nextId = next.id;
    }
    const feedback = records.find((r) => r.id === item.origin);
    const owner = feedback ? projects.find((p) => p.id === feedback.projectId) :
      item.links.map((link) => projects.find((p) => p.id === link.id)).find(Boolean);
    const common = { updated: Date.now(), group: owner?.group || item.group, day: today,
      projectId: owner?.id || feedback?.projectId || "", projectName: owner?.title || feedback?.projectName || "未关联项目",
      todoId: item.id, text: "完成待办 · " + item.title };
    if (feedback) {
      batch.push({ ...common, kind: "follow", parent: item.origin, id: crypto.randomUUID(),
        state: historyFor(feedback).at(-1)?.state || feedback.state, at: new Date().toTimeString().slice(0, 5) });
    }
    if (!records.some((r) => r.kind === "logs" && r.todoId === item.id && r.day === today)) {
      batch.push({ ...common, kind: "logs", origin: item.origin, id: crypto.randomUUID(), include: true });
    }
  }
  if (item.prepStockId && item.group === "personal" && old && item.done !== old.done) {
    requireLifeSpace();
    if (records.find(r => r.id === item.id)?.updated !== old.updated) throw new Error("备菜待办已更新，请重新打开。");
    const stock = lifeItems("stock").find(r => r.id === item.prepStockId);
    if (stock && !stock.wish && supplyModeOf(stock) === "prep") {
      if (!item.done && pendingSupplyPrep(stock)) throw new Error("这件物资还有另一条待办，不能重复恢复。");
      const change = completedSupplyChange(stock, item, item.done);
      if (change) batch.push(change);
    }
  }
  await persist([item, ...batch]);
}

async function changeTodo(item, state) {
  try {
    await saveTodo({ ...item, state }, item);
    refreshView();
  } catch (error) {
    message($("#notice"), error.message);
    refreshView();
  }
}

// Saving rebuilds the list. Preserve the keyboard position, including within a checklist.
async function updateTodoControl(control, save) {
  const card = control.closest(".todo-card");
  const controls = "input, select, .todo-timer";
  const position = card && control.matches(":focus-visible") ? [...card.querySelectorAll(controls)].indexOf(control) : -1;
  control.disabled = true;
  try { await save(); }
  finally { control.disabled = false; }
  if (position < 0 || document.activeElement !== document.body) return;
  const host = detailProject ? $("#detail-todos") : results;
  if (!host || !host.querySelector(".todo-toolbar")) return;
  const updated = [...host.querySelectorAll(".todo-card")].find((node) => node.dataset.todo === card.dataset.todo);
  const next = updated?.querySelectorAll(controls)[position];
  const fallback = host.querySelector('.todo-lanes [aria-pressed="true"]');
  const target = [next, fallback, host.querySelector(".todo-toolbar select")].find((node) => node?.getClientRects().length);
  target?.focus({ preventScroll: true });
  target?.scrollIntoView({ block: "nearest" });
}

function todoStatusSelect(item) {
  const select = selectBox("待办状态", todoStates.slice(1), todoState(item), (value) =>
    updateTodoControl(select, () => changeTodo(item, value)));
  select.title = "修改待办状态 · " + item.title;
  return select;
}

function taskLine(item, showProjects = false) {
  const row = el("div", "task-line");
  const priority = el("span", "priority", item.priority);
  priority.dataset.level = item.priority;
  priority.title = item.priority + "优先级";
  const details = button("", () => preview(item), "task-title");
  details.title = item.title;
  const date = item.due ? "截止 " + item.due : item.plan ? "计划 " + item.plan : "";
  const late = !item.done && item.due && item.due < today;
  details.append(el("strong", "", item.title));
  const names = showProjects ? item.links.map((link) =>
    projects.find((p) => p.id === link.id)?.title || link.title).join("、") : "";
  const meta = [date, names].filter(Boolean).join(" · ");
  if (meta) details.append(el("small", late ? "overdue" : "", meta));
  if (item.done) row.classList.add("completed");
  const status = todoStatusSelect(item);
  status.setAttribute("aria-label", item.title + " · 待办状态");
  row.append(priority, details, status);
  return row;
}

function compareTodos(a, b) {
  return Number(a.done) - Number(b.done) ||
    priorities.indexOf(a.priority) - priorities.indexOf(b.priority) || b.updated - a.updated;
}

const expandedTodos = new Set();

function todosByProject() {
  const byProject = new Map();
  const parents = new Map(projects.map((p) => [p.id, p.parentId]));
  for (const todo of records.filter((r) => r.kind === "todo").sort(compareTodos)) {
    // One task can link to several descendants as well as their parent.
    const seen = new Set();
    for (const link of todo.links) {
      let id = link.id;
      while (parents.has(id) && !seen.has(id)) {
        seen.add(id);
        if (!byProject.has(id)) byProject.set(id, []);
        byProject.get(id).push(todo);
        id = parents.get(id);
      }
    }
  }
  return byProject;
}

function projectTodoList(project, items, depth, childTodos, includesChildren) {
  const block = el("div", "project-todos");
  block.style.setProperty("--depth", depth);
  const pending = items.filter((item) => !item.done);
  const toggle = button("", () => {
    if (expandedTodos.has(project.id)) expandedTodos.delete(project.id);
    else expandedTodos.add(project.id);
    display();
  }, "todo-toggle");
  const count = pending.length ? "未完成 " + pending.length + " / 共 " + items.length : "全部完成 " + items.length;
  toggle.append(icon("right"), el("span", "", count));
  if (includesChildren) toggle.append(el("small", "", "含子项目"));
  toggle.title = project.title + (includesChildren ? " · 全部待办（含子项目）" : " · 全部待办");
  toggle.setAttribute("aria-label", project.title + " · " + pending.length + " 项未完成，共 " + items.length + " 项待办");
  const list = el("div", "project-task-list");
  function display() {
    const open = expandedTodos.has(project.id);
    toggle.setAttribute("aria-expanded", String(open));
    // When the child rows are visible, preview a task unique to this row.
    const shown = open ? items : pending.filter(task => !childTodos.has(task)).slice(0, 1);
    list.replaceChildren(...shown.map((item) => taskLine(item, open)));
  }
  block.append(toggle, list);
  display();
  return block;
}

function appendChecklist(body, item) {
  for (const [index, text] of (item.checklist || []).entries()) {
    const tick = el("input");
    tick.type = "checkbox";
    tick.checked = text.startsWith("✓ ");
    const line = el("label", "check-field", text.replace(/^✓ /, ""));
    tick.onchange = () => updateTodoControl(tick, () => runAction(async () => {
      const checklist = [...item.checklist];
      checklist[index] = (tick.checked ? "✓ " : "") + text.replace(/^✓ /, "");
      try {
        await persist([{ ...item, checklist, updated: Date.now() }]);
      } catch (error) {
        tick.checked = !tick.checked;
        throw error;
      }
    }));
    line.prepend(tick);
    body.append(line);
  }
}

function todoFacts(item, people) {
  const facts = el("div", "todo-facts");
  const fact = (label, glyph, style = "") => {
    const node = el("span", style, label);
    if (glyph) node.prepend(icon(glyph));
    facts.append(node);
    return node;
  };
  const date = (day) => (day.slice(0, 4) === today.slice(0, 4) ? "" : day.slice(0, 4) + "年") + shortDay(day);
  if (item.plan && item.plan !== item.due) {
    const plan = item.plan === today ? "今天" : item.plan === addDays(today, 1) ? "明天" : date(item.plan);
    fact(plan + "计划", "clock").title = item.plan;
  }
  if (item.due) {
    const days = (Date.parse(item.due) - Date.parse(today)) / dayMs;
    const due = !item.done && days < 0 ? date(item.due) + " 截止 · 逾期 " + -days + " 天" :
      !item.done && days === 0 ? "今天截止" : !item.done && days === 1 ? "明天截止" : date(item.due) + " 截止";
    fact(due, "flag", !item.done && days < 0 ? "overdue" : !item.done && days === 0 ? "due-now" : "").title = item.due;
  }
  if (people.has(item.contactId)) fact(people.get(item.contactId), "person");
  if (item.repeat && item.repeat !== "不重复") fact(item.repeat + "重复");
  if (item.files?.length) fact(item.files.length + " 个附件", "document");
  if (item.timer) {
    const start = new Date(item.timer);
    const since = start.toLocaleDateString() === new Date().toLocaleDateString() ?
      start.toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit", hour12: false }) : start.toLocaleString("zh-CN");
    fact(since + " 开始计时", "activity", "running");
  } else if (item.minutes) fact(item.minutes + " 分钟", "activity");
  if (item.tags) fact(item.tags, "", "todo-tags").title = item.tags;
  return facts;
}

function todoSteps(item) {
  const steps = el("details", "todo-steps");
  const checked = item.checklist.filter((text) => text.startsWith("✓ ")).length;
  const summary = el("summary", "", "检查清单");
  summary.prepend(icon("right"));
  summary.append(el("span", "", checked + " / " + item.checklist.length));
  steps.append(summary);
  steps.open = expandedSteps.has(item.id);
  steps.ontoggle = () => {
    if (steps.open) expandedSteps.add(item.id);
    else expandedSteps.delete(item.id);
  };
  appendChecklist(steps, item);
  return steps;
}

function todoCard(item, projectInfo, people) {
  const card = el("article", "paper todo-card" + (item.done ? " completed" : ""));
  card.dataset.todo = item.id;
  card.dataset.stage = todoState(item);
  const check = el("input", "todo-tick");
  check.type = "checkbox";
  check.checked = item.done;
  check.setAttribute("aria-label", (item.done ? "重新打开" : "完成") + item.title);
  check.onchange = () => updateTodoControl(check, () => changeTodo(item, item.done ? "未开始" : "已完成"));
  const body = el("div", "todo-body");
  const title = el("div", "todo-name");
  const show = button("", () => preview(item), "todo-open");
  show.title = item.title;
  show.append(el("strong", "", item.title));
  const priority = el("span", "priority", item.priority + "优先级");
  priority.dataset.level = item.priority;
  title.append(show, priority);
  body.append(title);
  if (item.text) {
    const note = button(item.text, () => preview(item), "todo-note");
    note.title = "查看完整备注";
    body.append(note);
  }
  const meta = el("div", "todo-meta");
  const links = el("div", "todo-links");
  for (const link of item.links) {
    const info = projectInfo.get(link.id);
    const anchor = info ? projectLink(info.project) : el("small");
    anchor.title = info ? info.path : link.title + "（历史）";
    if (info) {
      anchor.replaceChildren(icon("folder"), el("span", "", info.name));
      anchor.setAttribute("aria-label", info.path);
    } else anchor.append(el("span", "", anchor.title));
    links.append(anchor);
  }
  if (links.childElementCount) meta.append(links);
  const facts = todoFacts(item, people);
  if (facts.childElementCount) meta.append(facts);
  if (meta.childElementCount) body.append(meta);
  if (item.checklist?.length) body.append(todoSteps(item));

  const actions = el("div", "todo-actions");
  const state = todoStatusSelect(item);
  state.setAttribute("aria-label", item.title + " · 待办状态");
  actions.append(state);
  if (group === "company") actions.append(button("接着做", () => engineering.open(item), "todo-resume"));
  if (!item.done) {
    const timer = button("", () => updateTodoControl(timer, () => runAction(() =>
      persist([{ ...item, minutes: elapsed(item), timer: item.timer ? null : Date.now(), updated: Date.now() }]))), "todo-timer");
    timer.title = item.timer ? "停止计时" : "开始计时";
    timer.setAttribute("aria-label", timer.title);
    timer.setAttribute("aria-pressed", String(Boolean(item.timer)));
    timer.append(icon("activity"), el("span", "", item.timer ? "停止计时" : "计时"));
    actions.append(timer);
  }
  const other = el("div", "todo-other");
  other.hidden = true;
  other.append(button("编辑", () => editTodo(item)), button("完成情况", () => editCompletion(item)),
    button("详情", () => preview(item)), button("删除", () => trash(item), "danger-link"));
  const more = button("", () => {
    other.hidden = !other.hidden;
    more.setAttribute("aria-expanded", String(!other.hidden));
    if (!other.hidden) other.scrollIntoView({ block: "nearest" });
  }, "todo-more");
  more.title = "更多操作";
  more.setAttribute("aria-label", "更多操作 · " + item.title);
  more.setAttribute("aria-expanded", "false");
  more.append(icon("dots"));
  card.onkeydown = (event) => {
    if (event.key === "Escape" && !other.hidden) {
      more.click();
      more.focus();
    }
  };
  actions.append(more);
  card.append(check, body, actions, other);
  return card;
}

function todoToolbar(items) {
  const bar = el("div", "todo-toolbar");
  const total = el("div", "todo-total");
  total.setAttribute("role", "status");
  const done = items.filter((item) => item.done).length;
  const meter = el("progress");
  meter.max = items.length || 1;
  meter.value = done;
  meter.setAttribute("aria-hidden", "true");
  if (items.length) total.append(el("span", "", "已完成"), el("strong", "", done + " / " + items.length), meter);
  else total.textContent = "0 项";
  const sort = selectBox("待办排序", [["priority", "按优先级"], ["due", "按截止日期"], ["recent", "最近更新"]], todoSort, (value) => {
    todoSort = value;
    remember("todoSort", value);
    renderTodos();
    $(".todo-toolbar select").focus({ preventScroll: true });
  });
  const views = el("div", "switch");
  views.setAttribute("role", "group");
  views.setAttribute("aria-label", "待办视图");
  for (const [board, name, glyph] of [[false, "列表", "list"], [true, "看板", "grid"]]) {
    const view = button(name, () => {
      if (boardView === board) return;
      boardView = board;
      remember("board", boardView);
      renderTodos();
      $('.todo-toolbar [aria-pressed="true"]').focus({ preventScroll: true });
    });
    view.title = name + "视图";
    view.setAttribute("aria-label", view.title);
    view.setAttribute("aria-pressed", String(boardView === board));
    view.prepend(icon(glyph));
    views.append(view);
  }
  bar.append(total, sort, views);
  return bar;
}

function todoBoard(items, cardFor, preferredStage) {
  const board = el("div", "board");
  const tabs = el("div", "todo-lanes");
  tabs.setAttribute("role", "group");
  tabs.setAttribute("aria-label", "看板分栏");
  const stages = todoStates.slice(1);
  const active = items.some((item) => todoState(item) === preferredStage) ? preferredStage :
    stages.find((stage) => items.some((item) => todoState(item) === stage));
  board.append(tabs);
  let dragged = null;
  function select(stage) {
    for (const tab of tabs.children) tab.setAttribute("aria-pressed", String(tab.dataset.stage === stage));
    for (const lane of board.querySelectorAll(".lane")) lane.classList.toggle("selected", lane.dataset.stage === stage);
  }
  for (const stage of stages) {
    const column = el("section", "lane");
    column.dataset.stage = stage;
    const tasks = items.filter((item) => todoState(item) === stage);
    const tab = button(stage, () => select(stage));
    tab.dataset.stage = stage;
    tab.append(el("span", "", tasks.length));
    tabs.append(tab);
    const heading = el("h3", "", stage);
    heading.append(el("span", "", tasks.length));
    column.append(heading);
    column.ondragover = (event) => {
      if (!dragged || todoState(dragged) === stage) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = "move";
      column.classList.add("dropping");
    };
    column.ondragleave = (event) => {
      if (!column.contains(event.relatedTarget)) column.classList.remove("dropping");
    };
    column.ondrop = (event) => {
      if (!dragged) return;
      event.preventDefault();
      column.classList.remove("dropping");
      if (todoState(dragged) !== stage) changeTodo(dragged, stage);
    };
    for (const item of tasks) {
      const card = cardFor(item);
      card.draggable = true;
      card.ondragstart = (event) => {
        if (event.target !== card) return;
        dragged = item;
        event.dataTransfer.setData("application/x-todo", item.id);
        event.dataTransfer.effectAllowed = "move";
        card.classList.add("dragging");
      };
      card.ondragend = () => {
        dragged = null;
        card.classList.remove("dragging");
        for (const target of board.querySelectorAll(".dropping")) target.classList.remove("dropping");
      };
      column.append(card);
    }
    if (!tasks.length) column.append(el("p", "lane-empty", "暂无待办"));
    board.append(column);
  }
  select(active);
  return board;
}

function renderTodos() {
  const host = detailProject ? $("#detail-todos") : results;
  const currentId = detailProject?.id || projectSelect.value;
  const descendantIds = detailProject ? detailIds() : projectBranchIds(currentId);
  const filterHost = detailProject ? $("#detail-todo-filters") : null;
  const stateFilter = detailProject ? filterHost.querySelector('[data-todo-filter="state"]') : $("#kind-filter");
  if (!detailProject) addDeadlineFilters(stateFilter);
  const state = stateFilter.value;
  const priorityFilter = detailProject ? filterHost.querySelector('[data-todo-filter="priority"]') : $("#priority-filter");
  const priority = priorityFilter.value;
  const searchInput = detailProject ? filterHost.querySelector("input") : $("#record-search");
  const query = searchInput.value.trim().toLowerCase();
  const terms = query.split(/\s+/);
  const names = new Map();
  for (const project of projects) names.set(project.title, (names.get(project.title) || 0) + 1);
  const projectInfo = new Map(projects.map((project) => {
    const path = projectPath(project);
    return [project.id, { project, path, name: names.get(project.title) > 1 ? path : project.title }];
  }));
  const people = new Map(colleagues().map((person) => [person.id, person.name]));
  const items = records.filter((item) => {
    if (item.kind !== "todo" || item.removed) return false;
    if (currentId && !item.links.some((link) => descendantIds.has(link.id))) return false;
    if (priority && item.priority !== priority) return false;
    if (state === "逾期") {
      if (item.done || !item.due || item.due >= today) return false;
    } else if (state === "今天到期") {
      if (item.done || item.due !== today) return false;
    } else if (state === "未设期限") {
      if (item.done || item.due) return false;
    } else if (state === "待完成" ? item.done : state && todoState(item) !== state) return false;
    if (!query) return true;
    const paths = item.links.map((link) => projectInfo.get(link.id)?.path || link.title);
    const text = [searchable(item), ...paths, people.get(item.contactId), item.plan, item.due].join(" ").toLowerCase();
    return terms.every((term) => text.includes(term));
  }).sort((a, b) => {
    const order = todoSort === "due" ? (a.due || "z").localeCompare(b.due || "z") :
      todoSort === "recent" ? b.updated - a.updated : 0;
    return Number(a.done) - Number(b.done) || order || compareTodos(a, b);
  });
  if (detailProject) $("#todo-count").textContent = items.length;
  const lane = host.querySelector(".lane.selected")?.dataset.stage || host.dataset.stage;
  const cardFor = (item) => todoCard(item, projectInfo, people);
  host.replaceChildren(todoToolbar(items));
  if (!items.length) {
    const filtered = state || priority || query || (!detailProject && currentId);
    const empty = el("section", "paper todo-empty");
    const reset = () => {
      if (!detailProject) return $("#clear-filters").click();
      stateFilter.value = priorityFilter.value = searchInput.value = "";
      renderTodos();
    };
    empty.append(icon(filtered ? "search" : "check"), el("h2", "", filtered ? "没有匹配的待办" : "还没有待办"),
      filtered ? button("清除筛选", reset, "link-button") : button("新建待办", () => editTodo(), "link-button"));
    host.append(empty);
  } else if (boardView) host.append(todoBoard(items, cardFor, lane));
  else {
    const list = el("div", "todo-list");
    list.append(...items.map(cardFor));
    host.append(list);
  }
}

function addDeadlineFilters(select) {
  if (select.querySelector("optgroup")) return;
  const dates = el("optgroup");
  dates.label = "未完成的待办";
  for (const filter of ["今天到期", "逾期", "未设期限"]) dates.append(new Option(filter, filter));
  select.append(dates);
}

function projectBranchIds(rootId) {
  const ids = new Set([rootId]);
  const parents = [rootId];
  while (parents.length) {
    const parent = parents.shift();
    for (const project of projects) {
      if (project.parentId === parent && !ids.has(project.id)) {
        ids.add(project.id);
        parents.push(project.id);
      }
    }
  }
  return ids;
}

function todoFilters(host, idPrefix) {
  host.replaceChildren();
  const state = el("select");
  state.dataset.todoFilter = "state";
  state.setAttribute("aria-label", "筛选待办状态");
  for (const [value, label] of [["", "全部状态"], ...todoStates.map((s) => [s, s])]) state.add(new Option(label, value));
  addDeadlineFilters(state);
  const priority = el("select");
  priority.dataset.todoFilter = "priority";
  priority.setAttribute("aria-label", "筛选待办优先级");
  for (const [value, label] of [["", "全部优先级"], ...priorities.map((name) => [name, name + "优先级"])]) {
    priority.add(new Option(label, value));
  }
  state.id = idPrefix + "-state";
  priority.id = idPrefix + "-priority";
  state.onchange = priority.onchange = renderTodos;
  host.append(state, priority);
}
