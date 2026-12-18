"use strict";

const priorities = ["高", "中", "低"];

function validateTodo(item) {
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

function todoState(item) {
  return item.done ? "已完成" : item.state || "未开始";
}

function editTodo(original, source) {
  const currentId = source?.projectId || detailProject?.id || (section === "todos" ? projectSelect.value : "");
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
    const project = projects.find((p) => p.id === links[0]?.id);
    const item = {
      ...original, ...data, id: original?.id || crypto.randomUUID(), kind: "todo", day: original?.day || today,
      group: project?.group || original?.group || source?.group || "personal", updated: Math.max(Date.now(), (original?.updated || 0) + 1),
      title: data.title.trim(), text: data.text.trim(), links, files: pendingFiles,
      origin: original?.origin || (source?.kind === "feedback" ? source.id : ""),
      checklist: data.checklist.trim().split("\n").filter(Boolean),
      minutes: Number(data.minutes),
    };
    if (data.plan && data.due && data.plan > data.due) throw new Error("截止日期早于计划日期。");
    const batch = source?.kind === "inbox" ? [{ ...source, removed: true, updated: Date.now() }] : [];
    if (original?.plan !== item.plan || original?.due !== item.due) delete item.monthDay;
    await saveTodo(item, original, batch);
    if (!detailProject && section === "todos") resetFilters();
    refreshView();
  });
  field("title", "待办事项", "text", original?.title || source?.title, true, true);
  field("priority", "优先级", priorities, original?.priority || "中", true);
  field("state", "状态", todoStates.slice(1), original ? todoState(original) : "未开始");
  field("plan", "计划日期", "date", original?.plan);
  field("due", "截止日期", "date", original?.due);
  field("repeat", "完成后重复", ["不重复", "每天", "工作日", "每周", "每月"], original?.repeat);
  field("minutes", "已用时间（分钟）", "number", original?.minutes || 0).min = 0;
  field("contactId", "对接人", [["", "未指定"], ...colleagues().map((p) => [p.id, p.name + " " + p.role])],
    original?.contactId || source?.contactId, false, true);
  if (available.length) {
    choices.append(el("strong", "", "关联项目（可多选）"));
    for (const [id, title] of available) {
      const label = el("label", "check-field", title);
      const checkbox = el("input");
      checkbox.type = "checkbox";
      checkbox.value = id;
      checkbox.checked = selected.has(id);
      label.prepend(checkbox);
      choices.append(label);
    }
    recordFields.append(choices);
  }
  field("checklist", "检查清单（每行一项）", "textarea", original?.checklist?.join("\n"), false, true);
  field("text", "备注（选填）", "textarea", original?.text || source?.text, false, true);
  tagField(original || source);
  attachments(original?.files || (source?.kind === "inbox" ? source.files : []));
  recordDialog.showModal();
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
  return { ...item, id: crypto.randomUUID(), day: today, monthDay, plan: next,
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
    const owner = projects.find((p) => p.id === (feedback?.projectId || item.links[0]?.id));
    const common = { updated: Date.now(), group: owner?.group || item.group, day: today,
      projectId: owner?.id || feedback?.projectId || "", projectName: owner?.title || feedback?.projectName || "其他工作",
      todoId: item.id, text: "完成待办 · " + item.title };
    if (feedback) {
      batch.push({ ...common, kind: "follow", parent: item.origin, id: crypto.randomUUID(),
        state: historyFor(feedback).at(-1)?.state || feedback.state, at: new Date().toTimeString().slice(0, 5) });
    }
    if (!records.some((r) => r.kind === "logs" && r.todoId === item.id && r.day === today)) {
      batch.push({ ...common, kind: "logs", origin: item.origin, id: crypto.randomUUID(), include: true });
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

function todoStatusSelect(item) {
  const select = selectBox("待办状态", todoStates.slice(1), todoState(item), (value) => {
    select.disabled = true;
    changeTodo(item, value);
  });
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

function projectTodoList(project, items, depth) {
  const block = el("div", "project-todos");
  block.style.setProperty("--depth", depth);
  const pending = items.filter((item) => !item.done);
  const toggle = button("", () => {
    if (expandedTodos.has(project.id)) expandedTodos.delete(project.id);
    else expandedTodos.add(project.id);
    display();
  }, "todo-toggle");
  toggle.append(icon("right"), el("span", "", pending.length ? "待办 " + pending.length : "已完成 " + items.length));
  toggle.title = project.title + " · 全部待办（含子项目）";
  toggle.setAttribute("aria-label", project.title + " · " + pending.length + " 项未完成，共 " + items.length + " 项待办");
  const list = el("div", "project-task-list");
  function display() {
    const open = expandedTodos.has(project.id);
    toggle.setAttribute("aria-expanded", String(open));
    const shown = open ? items : pending.slice(0, 1);
    list.replaceChildren(...shown.map((item) => taskLine(item, open)));
  }
  block.append(toggle, list);
  display();
  return block;
}

function todoCard(item) {
  const card = el("article", "paper todo-card" + (item.done ? " completed" : ""));
  const check = el("input");
  check.type = "checkbox";
  check.checked = item.done;
  check.setAttribute("aria-label", (item.done ? "重新打开" : "完成") + item.title);
  check.onchange = () => {
    check.disabled = true;
    changeTodo(item, item.done ? "未开始" : "已完成");
  };
  const body = el("div", "todo-body");
  const title = el("div", "todo-name");
  const priority = el("span", "priority", item.priority + "优先级");
  priority.dataset.level = item.priority;
  title.append(el("strong", "", item.title), priority);
  body.append(title);
  if (item.text) body.append(el("p", "body-text", item.text));
  const links = el("div", "todo-links");
  for (const link of item.links) {
    const project = projects.find((p) => p.id === link.id);
    if (project) {
      const anchor = projectLink(project);
      anchor.textContent = projectPath(project);
      links.append(anchor);
    } else links.append(el("small", "", link.title + "（历史）"));
  }
  if (links.childElementCount) body.append(links);
  const meta = [item.plan && "计划 " + item.plan, item.due && "截止 " + item.due,
    colleagues().find((p) => p.id === item.contactId)?.name, item.repeat !== "不重复" && item.repeat,
    elapsed(item) && elapsed(item) + " 分钟", item.tags].filter(Boolean);
  if (meta.length) body.append(el("p", item.due && item.due < today && !item.done ? "overdue" : "", meta.join(" · ")));
  for (const [index, text] of (item.checklist || []).entries()) {
    const tick = el("input");
    tick.type = "checkbox";
    tick.checked = text.startsWith("✓ ");
    const line = el("label", "check-field", text.replace(/^✓ /, ""));
    tick.onchange = () => runAction(async () => {
      const checklist = [...item.checklist];
      checklist[index] = (tick.checked ? "✓ " : "") + text.replace(/^✓ /, "");
      await persist([{ ...item, checklist, updated: Date.now() }]);
    });
    line.prepend(tick);
    body.append(line);
  }
  const actions = el("div", "entry-actions");
  actions.append(todoStatusSelect(item));
  if (!item.done) actions.append(button(item.timer ? "停止计时" : "计时", () => runAction(async () => {
    await persist([{ ...item, minutes: elapsed(item), timer: item.timer ? null : Date.now(), updated: Date.now() }]);
  })));
  actions.append(button("编辑", () => editTodo(item)), button("详情", () => preview(item)), button("删除", () => trash(item)));
  card.append(check, body, actions);
  return card;
}

function renderTodos() {
  const host = detailProject ? $("#detail-todos") : results;
  const currentId = detailProject?.id || projectSelect.value;
  const descendantIds = detailProject ? detailIds() : projectBranchIds(currentId);
  const filterHost = detailProject ? $("#detail-todo-filters") : null;
  const state = detailProject ? filterHost.querySelector('[data-todo-filter="state"]').value : $("#kind-filter").value;
  const priority = detailProject ? filterHost.querySelector('[data-todo-filter="priority"]').value : $("#priority-filter").value;
  const query = detailProject ? "" : $("#record-search").value.trim().toLowerCase();
  const items = records.filter((item) => {
    if (item.kind !== "todo" || item.removed) return false;
    if (currentId && !item.links.some((link) => descendantIds.has(link.id))) return false;
    if (state === "待完成" ? item.done : state && todoState(item) !== state) return false;
    if (priority && item.priority !== priority) return false;
    if (!query) return true;
    const names = item.links.map((link) => {
      const project = projects.find((p) => p.id === link.id);
      return project ? projectPath(project) : link.title;
    });
    return [item.title, item.text, item.tags, item.checklist, ...names].join(" ").toLowerCase().includes(query);
  }).sort(compareTodos);
  if (detailProject) $("#todo-count").textContent = items.length;
  const bar = el("div", "row-tools");
  bar.append(el("small", "", [items.length + " 项", state, priority && priority + "优先级", query].filter(Boolean).join(" · ")),
    button(boardView ? "列表视图" : "看板视图", () => {
      boardView = !boardView;
      remember("board", boardView);
      renderTodos();
    }, "link-button"));
  host.replaceChildren(bar);
  if (!boardView) host.append(...items.map(todoCard));
  else {
    const board = el("div", "board");
    for (const stage of todoStates.slice(1)) {
      const column = el("div", "lane");
      const group = items.filter((item) => todoState(item) === stage);
      column.append(el("h3", "", stage + " · " + group.length));
      column.ondragover = (event) => event.preventDefault();
      column.ondrop = (event) => {
        event.preventDefault();
        const todo = items.find((r) => r.id === event.dataTransfer.getData("application/x-todo"));
        if (todo && todoState(todo) !== stage) changeTodo(todo, stage);
      };
      for (const item of group) {
        const card = todoCard(item);
        card.draggable = true;
        card.ondragstart = (event) => event.dataTransfer.setData("application/x-todo", item.id);
        column.append(card);
      }
      board.append(column);
    }
    host.append(board);
  }
  if (!items.length) host.append(el("p", "paper", query || state || priority ? "暂无匹配的待办" : "暂无待办"));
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
