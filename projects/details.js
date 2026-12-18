"use strict";

function projectHash(project) {
  return "#project/" + encodeURIComponent(project.id);
}

function projectLink(project) {
  const link = el("a", "", project.title);
  link.href = projectHash(project);
  return link;
}

function projectSummary(project, path) {
  const card = el("section", "paper project-summary " + project.group);
  const heading = el("div", "detail-heading");
  const name = el("div", "detail-name");
  name.append(el("h1", "", project.title), statusCell(project));
  if (project.description) name.append(el("p", "", project.description));
  const actions = el("div", "detail-actions");
  actions.append(button("编辑项目", () => edit(project)));
  if (path.length < 2) {
    const createChild = button("新建子项目", () => edit(null, project), "primary");
    createChild.prepend(icon("plus"));
    actions.append(createChild);
  }
  const mark = button("", () => editAvatar(project), "project avatar");
  mark.title = "更换项目头像";
  mark.setAttribute("aria-label", mark.title);
  mark.append(projectSymbol(project));
  heading.append(mark, name, actions);
  const facts = el("div", "detail-facts");
  for (const [label, value] of [
    ["归属", el("strong", "", groups[project.group])], ["开始日期", dateCell(project, "start")],
    ["截止日期", dateCell(project, "end")], ["进度", el("strong", "", project.progress + "%")],
  ]) {
    const pair = el("div");
    pair.append(el("small", "", label), value);
    if (label === "进度") {
      const meter = el("progress");
      meter.setAttribute("aria-label", "项目进度");
      meter.max = 100;
      meter.value = project.progress;
      pair.append(meter);
    }
    facts.append(pair);
  }
  card.append(heading, facts);
  const rules = rulesFor(project);
  if (rules.length) {
    const warning = el("div", "detail-rules");
    for (const rule of rules) {
      const link = button(rule.title, () => document.getElementById("detail-" + rule.id).scrollIntoView({ block: "center" }));
      link.prepend(icon("alert"));
      warning.append(link);
    }
    card.append(warning);
  }
  for (const [label, value] of [["下一步", project.step], ["备注", project.notes], ["完成日期", project.completedOn]]) {
    if (!value) continue;
    const line = el("div", "detail-line");
    line.append(el("small", "", label), el("span", "", value));
    card.append(line);
  }
  const children = projects.filter((p) => p.parentId === project.id).sort(compare);
  if (children.length) {
    const row = el("div", "child-links");
    row.append(el("small", "", "子项目"));
    for (const child of children) {
      const link = projectLink(child);
      link.prepend(projectSymbol(child));
      link.append(el("small", "", child.progress + "%"), icon("right"));
      row.append(link);
    }
    card.append(row);
  }
  return card;
}

function renderProjectDetail() {
  for (const url of attachmentUrls) URL.revokeObjectURL(url);
  attachmentUrls = [];
  const project = detailProject;
  const path = ancestors(project);
  const breadcrumbs = el("div", "breadcrumbs");
  const back = el("a", "", "项目概览");
  back.href = "#overview";
  back.prepend(icon("left"));
  breadcrumbs.append(back);
  for (const parent of path) breadcrumbs.append(icon("right"), projectLink(parent));
  breadcrumbs.append(icon("right"), el("span", "", project.title));

  const host = $("#project-detail");
  const menu = el("div", "detail-menu");
  const content = el("div", "detail-content");
  host.replaceChildren(breadcrumbs, projectSummary(project, path), menu, content);
  const related = records.filter((r) => r.group === project.group && r.projectId === project.id)
    .sort((a, b) => b.day.localeCompare(a.day) || (b.at || "").localeCompare(a.at || "") || b.updated - a.updated);

  function addSection(label, panel, count) {
    const jump = button(label, () => panel.scrollIntoView({ block: "start" }));
    const total = el("span", "", String(count));
    jump.append(total);
    menu.append(jump);
    content.append(panel);
    return total;
  }

  const tasks = el("section", "detail-section");
  const taskHeading = el("div", "detail-heading");
  const addTask = button("新建待办", () => editTodo(), "link-button");
  addTask.prepend(icon("plus"));
  taskHeading.append(el("h2", "", "项目待办"), addTask);
  const taskList = el("div", "entry-list");
  taskList.id = "detail-todos";
  const taskFilters = el("div", "todo-filters");
  taskFilters.id = "detail-todo-filters";
  bindDetailTodoFilters(taskFilters);
  tasks.append(taskHeading, taskFilters, taskList);
  addSection("待办", tasks, 0).id = "todo-count";
  renderTodos();
  for (const kind of ["logs", "feedback", "archive"]) {
    const entries = related.filter((r) => r.kind === kind);
    const panel = el("section", "detail-section");
    const heading = el("div", "detail-heading");
    const [title, , action] = sections[kind];
    const create = button(action, () => openEntry(kind), "link-button");
    create.prepend(icon("plus"));
    heading.append(el("h2", "", title), create);
    panel.append(heading);
    if (!entries.length) panel.append(el("p", "paper", "暂无" + title));
    for (const entry of entries) {
      const card = entryCard(entry);
      card.id = "detail-" + entry.id;
      panel.append(card);
    }
    addSection(title, panel, entries.length);
  }
  const library = renderLibrary();
  addSection("文档与附件", library, library.querySelectorAll(".material").length);
  const performance = el("section", "detail-section");
  performance.id = "detail-performance";
  addSection("性能数据", performance, 0).id = "sample-count";
  renderPerformance();
}
