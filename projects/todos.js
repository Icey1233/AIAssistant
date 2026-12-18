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

function editTodo(original) {
  const currentId = detailProject?.id || projectSelect.value;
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
      id: original?.id || crypto.randomUUID(), kind: "todo", day: original?.day || today,
      group: project?.group || original?.group || "personal", updated: Math.max(Date.now(), (original?.updated || 0) + 1),
      title: data.title.trim(), text: data.text.trim(), priority: data.priority, done: original?.done || false, links,
    };
    await persist([item]);
    if (!detailProject) {
      resetFilters();
      if (!links.some((link) => link.id === currentId)) projectSelect.value = "";
    }
    renderTodos();
  });
  field("title", "待办事项", "text", original?.title, true).placeholder = "例如：验证新版本启动耗时";
  field("priority", "优先级", priorities, original?.priority || "中", true);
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
  field("text", "备注（选填）", "textarea", original?.text, false, true);
  recordDialog.showModal();
}

async function changeTodo(item, remove = false) {
  if (remove && !await ask("删除待办？", "将从所有关联项目中删除「" + item.title + "」。", "确认删除", true)) return;
  const updated = Math.max(Date.now(), item.updated + 1);
  const next = remove
    ? { id: item.id, kind: "todo", group: item.group, day: item.day, removed: true, updated }
    : { ...item, done: !item.done, updated };
  try {
    await persist([next]);
  } catch (error) {
    message($("#notice"), error.message);
  }
  if (detailProject || section === "todos") renderTodos();
}

function todoCard(item) {
  const card = el("article", "paper todo-card" + (item.done ? " completed" : ""));
  const check = el("input");
  check.type = "checkbox";
  check.checked = item.done;
  check.setAttribute("aria-label", (item.done ? "重新打开" : "完成") + item.title);
  check.onchange = () => {
    check.disabled = true;
    changeTodo(item);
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
  const actions = el("div", "entry-actions");
  actions.append(button("编辑", () => editTodo(item)), button("删除", () => changeTodo(item, true)));
  card.append(check, body, actions);
  return card;
}

function renderTodos() {
  const host = detailProject ? $("#detail-todos") : results;
  const currentId = detailProject?.id || projectSelect.value;
  const descendantIds = new Set(currentId ? projectBranchIds(currentId) : []);
  const filterHost = detailProject ? $("#detail-todo-filters") : null;
  const state = detailProject ? filterHost.querySelector('[data-todo-filter="state"]').value : $("#kind-filter").value;
  const priority = detailProject ? filterHost.querySelector('[data-todo-filter="priority"]').value : $("#priority-filter").value;
  const query = detailProject ? "" : $("#record-search").value.trim().toLowerCase();
  const items = records.filter((item) => {
    if (item.kind !== "todo" || item.removed) return false;
    if (currentId && !item.links.some((link) => descendantIds.has(link.id))) return false;
    if (state && item.done !== (state === "已完成")) return false;
    if (priority && item.priority !== priority) return false;
    if (!query) return true;
    const names = item.links.map((link) => {
      const project = projects.find((p) => p.id === link.id);
      return project ? projectPath(project) : link.title;
    });
    return [item.title, item.text, ...names].join(" ").toLowerCase().includes(query);
  }).sort((a, b) => Number(a.done) - Number(b.done) ||
    priorities.indexOf(a.priority) - priorities.indexOf(b.priority) || b.updated - a.updated);
  if (detailProject) $("#todo-count").textContent = items.length;
  const cards = items.map((item) => {
    const card = todoCard(item);
    if (detailProject) card.classList.add("detail-todo");
    return card;
  });
  host.replaceChildren(...cards);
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
  for (const [value, label] of [["", "全部状态"], ["待完成", "待完成"], ["已完成", "已完成"]]) state.add(new Option(label, value));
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

const todoFilterIds = new WeakMap();
function bindDetailTodoFilters(host) {
  if (todoFilterIds.has(host)) return;
  const id = "detail-" + crypto.randomUUID();
  todoFilterIds.set(host, id);
  todoFilters(host, id);
}
