"use strict";

function projectHash(project) {
  return "#project/" + encodeURIComponent(project.id);
}

function projectLink(project) {
  const link = el("a", "", project.title);
  link.href = projectHash(project);
  return link;
}

function projectText(value, name) {
  const block = el("details", "project-text");
  block.dataset.text = name;
  block.open = Boolean($('#project-detail .project-text[data-text="' + name + '"][open]'));
  const toggle = el("summary");
  toggle.setAttribute("aria-label", "展开或收起项目" + name);
  toggle.append(el("span", "", value.replace(/\s+/g, " ")), icon("down"));
  block.append(toggle, el("span", "", value));
  return block;
}

function projectSummary(project, path) {
  const card = el("section", "paper project-summary " + project.group);
  const heading = el("div", "detail-heading");
  const name = el("div", "detail-name");
  name.append(el("h1", "", project.title), statusCell(project));
  if (project.description) name.append(project.description.length > 60 ?
    projectText(project.description, "描述") : el("p", "", project.description));
  const actions = el("div", "detail-actions");
  actions.append(button("管理", () => manageProject(project)), button("编辑项目", () => edit(project)));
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
    ["截止日期", dateCell(project, "end", deadline(project))], ["进度", progressButton(project)],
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
      const link = button((rule.projectId !== project.id ? projectLabel(rule) + " · " : "") + rule.title, () => preview(rule));
      link.prepend(icon("alert"));
      warning.append(link);
    }
    card.append(warning);
  }
  for (const [label, value] of [["标签", project.tags], ["下一步", project.step], ["备注", project.notes], ["完成日期", project.completedOn]]) {
    if (!value) continue;
    const line = el("div", "detail-line");
    line.append(el("small", "", label));
    const text = String(value);
    if (text.length > 68 || text.split("\n").length > 3) line.append(projectText(text, label));
    else line.append(el("span", "", value));
    card.append(line);
  }
  const children = projects.filter((p) => p.parentId === project.id).sort(compare);
  if (children.length) {
    const row = el("div", "child-links");
    row.append(el("small", "", "子项目"));
    for (const child of children) {
      const link = projectLink(child);
      link.title = child.title;
      link.replaceChildren(projectSymbol(child), el("span", "", child.title), el("small", "", child.progress + "%"), icon("right"));
      row.append(link);
    }
    card.append(row);
  }
  return card;
}

let detailTodoFilters = [];
function renderProjectDetail() {
  for (const url of attachmentUrls) URL.revokeObjectURL(url);
  attachmentUrls = [];
  const project = detailProject;
  const oldMenu = $("#project-detail .detail-menu");
  if (!oldMenu) detailTodoFilters = [];
  else if ($("#detail-todo-filters")) detailTodoFilters = all("#detail-todo-filters select, #detail-todo-filters input").map((s) => s.value);
  const previousScroll = oldMenu?.scrollLeft || 0;
  const previousStage = $("#detail-todos .lane.selected")?.dataset.stage;
  const path = ancestors(project);
  const breadcrumbs = el("div", "breadcrumbs");
  const back = el("a", "", "项目概览");
  back.href = "#overview";
  back.prepend(icon("left"));
  breadcrumbs.append(back);
  for (const parent of path) {
    const link = projectLink(parent);
    link.title = parent.title;
    breadcrumbs.append(icon("right"), link);
  }
  const current = el("span", "", project.title);
  current.title = project.title;
  breadcrumbs.append(icon("right"), current);

  const host = $("#project-detail");
  const range = selectBox("汇总范围", [["all", "包含所有子项目"], ["own", "仅本项目"]], includeChildren ? "all" : "own", (value) => {
    includeChildren = value === "all";
    renderProjectDetail();
  });
  if (projects.some((p) => p.parentId === project.id)) breadcrumbs.append(range);
  const bar = el("div", "detail-bar");
  const menu = el("div", "detail-menu");
  menu.setAttribute("role", "group");
  menu.setAttribute("aria-label", "项目栏目");
  bar.append(menu);
  const content = el("div", "detail-content");
  host.replaceChildren(breadcrumbs, projectSummary(project, path), bar, content);
  const ids = detailIds();
  const related = records.filter((r) => inDetail(r, ids) || (r.kind === "archive" && appliesTo(r, project) && !isRetired(r)))
    .sort((a, b) => b.updated - a.updated);
  const kinds = { "总览": "", "待办": "todo", [sections.logs[0]]: "logs", "反馈记录": "feedback", "项目档案": "archive",
    "文档与附件": "document", "性能数据": "sample", "版本": "release", "技术环境": "environment", "Git 记录": "commit", "知识库": "knowledge", "动态": "timeline" };
  function switchTab(name) {
    const top = content.getBoundingClientRect().top;
    const pinned = top <= $(".site").offsetHeight + bar.offsetHeight + 26;
    detailTab = name;
    renderProjectDetail();
    const next = host.querySelector(".detail-content");
    if (pinned || top > window.innerHeight - 295 || next.getBoundingClientRect().top > window.innerHeight - 295) {
      next.scrollIntoView({ block: "start" });
    }
    host.querySelector('.detail-menu [aria-pressed="true"]')?.focus({ preventScroll: true });
  }
  const pick = el("label", "detail-picker");
  pick.title = "切换项目栏目";
  pick.append(icon("list"), selectBox("切换项目栏目", Object.keys(kinds), detailTab, switchTab));
  bar.append(pick);
  for (const [name, kind] of Object.entries(kinds)) {
    const jump = button(name, () => switchTab(name));
    jump.setAttribute("aria-pressed", String(detailTab === name));
    if (kind && kind !== "timeline") {
      const count = el("span", "", String(related.filter((r) => kind === "document" ? r.kind === kind || r.files?.length : r.kind === kind).length));
      if (kind === "todo") count.id = "todo-count";
      if (kind === "sample") count.id = "sample-count";
      jump.append(count);
    }
    menu.append(jump);
  }
  const kind = kinds[detailTab];
  const items = related.filter((r) => r.kind === kind);
  const heading = el("div", "detail-heading");
  heading.append(el("h2", "", detailTab));
  if (kind === "todo") {
    const filters = el("div", "todo-filters");
    filters.id = "detail-todo-filters";
    todoFilters(filters, "detail");
    const query = el("label", "search");
    const input = el("input");
    input.type = "search";
    input.placeholder = "搜索项目待办";
    input.setAttribute("aria-label", input.placeholder);
    input.oninput = renderTodos;
    query.append(icon("search"), input);
    filters.append(query);
    filters.querySelectorAll("select, input").forEach((field, index) => { field.value = detailTodoFilters[index] || ""; });
    const host = el("div", "entry-list");
    host.id = "detail-todos";
    if (previousStage) host.dataset.stage = previousStage;
    heading.append(filters, button("新建待办", () => editTodo(), "primary"));
    content.append(heading, host);
    renderTodos();
  } else if (kind === "document") content.append(renderLibrary());
  else if (kind === "sample") {
    content.id = "detail-performance";
    renderPerformance();
  } else if (["logs", "archive", "feedback"].includes(kind)) {
    heading.append(button(sections[kind][2], () => openEntry(kind), "primary"));
    content.append(heading, ...items.map(entryCard));
    if (!items.length) content.append(el("p", "paper", "暂无" + detailTab));
  } else if (kind === "timeline") {
    const events = [...related.filter((r) => types[r.kind]),
      ...storedRecords.filter((r) => r.removed && (ids.has(r.projectId) || r.links?.some((p) => ids.has(p.id))))
        .map((r) => ({ ...r, title: "已移入回收站 · " + headingOf(r) })),
      ...projects.filter((p) => ids.has(p.id)).flatMap((p) => [p, ...(p.history || []).filter((v) => v.group === group)]),
      ...storedRecords.filter((r) => r.kind === "revision" && related.some((i) => i.id === r.revisionOf)).map((r) => ({ ...r.snapshot, files: r.files }))];
    const list = box("项目动态");
    for (const event of events.sort((a, b) => b.updated - a.updated)) {
      list.append(el("small", "", new Date(event.updated).toLocaleString()), summaryRow(event, () =>
        showDrawer("当时的记录", infoBlock(event))));
    }
    content.append(list);
  } else if (kind) {
    if (kind === "commit") heading.append(button("导入 Git 记录", importGit, "primary"));
    else heading.append(button("新增" + detailTab, () => workEntry(kind), "primary"));
    if (kind === "environment") heading.append(button("读取 Unity 工程", importUnity, "link-button"));
    content.append(heading);
    if (!items.length) content.append(el("p", "paper", "暂无" + detailTab));
    for (const entry of items) {
      const card = box(headingOf(entry), el("small", "", projectLabel(entry) + " · " + entry.day), infoBlock(entry));
      card.append(button("详情与历史", () => preview(entry), "link-button"));
      content.append(card);
    }
  } else {
    const grid = el("div", "dashboard project-dashboard");
    const people = colleagues().map((person) => ({ person, count: related.filter((r) =>
      r.contactId === person.id || (!r.contactId && r.person === person.name)).length }))
      .filter((p) => p.count).sort((a, b) => b.count - a.count).slice(0, 5);
    const pending = related.filter((r) => r.kind === "todo" && !r.done);
    const tasks = box("未完成待办");
    if (pending.length) {
      for (const item of pending.slice(0, 6)) tasks.append(summaryRow(item));
    } else tasks.append(el("p", "", "暂无记录"));
    tasks.append(button("＋ 添加待办", () => editTodo(null, null, project), "primary"));
    const main = el("div", "stack");
    const side = el("div", "stack");
    const feedback = related.filter(unresolved);
    const follow = listPanel("待跟进反馈", feedback.slice(0, 6));
    if (pending.length > 6) tasks.append(button("全部待办", () => switchTab("待办"), "link-button"));
    if (feedback.length > 6) follow.append(button("全部反馈", () => switchTab("反馈记录"), "link-button"));
    if (group === "company") side.append(engineering.projectPanel(project, related));
    main.append(tasks, follow);
    side.append(listPanel("最近更新", related.filter((r) => types[r.kind]).slice(0, 6)),
      listPanel("常用联系人", people.map((p) => p.person)));
    grid.append(main, side);
    content.append(grid);
  }
  // Measure only after filling the page. Measuring the empty container resets scroll on long lists.
  const active = menu.querySelector('[aria-pressed="true"]');
  if (active) {
    const left = active.offsetLeft;
    const right = left + active.offsetWidth;
    menu.scrollLeft = left < previousScroll || right > previousScroll + menu.clientWidth ?
      (left + right - menu.clientWidth) / 2 : previousScroll;
  }
}

let detailTab = "总览";
let includeChildren = true;
function detailIds() {
  return includeChildren ? projectBranchIds(detailProject.id) : new Set([detailProject.id]);
}
function inDetail(item, ids = detailIds()) {
  if (item.kind === "todo") return item.links.some((link) => ids.has(link.id));
  return ids.has(item.projectId) && item.group === group;
}
function appliesTo(rule, project) {
  if (rule.group !== project.group) return false;
  if (rule.projectId === project.id) return true;
  const path = [...ancestors(project), project];
  const owner = path.findIndex((p) => p.id === rule.projectId);
  return owner >= 0 && rule.inherit !== false && !path.slice(owner + 1).some((p) => rule.exclude?.includes(p.id));
}
function ruleEditor(rule) {
  beginDialog("更正档案", "保存修改", async (data) => {
    const exclude = all("#record-fields [name=exception]:checked").map((input) => input.value);
    delete data.exception;
    await persist([{ ...rule, ...data, inherit: Boolean(data.inherit), exclude, files: pendingFiles, updated: Date.now() }]);
    refreshView();
  });
  field("title", "标题", "text", rule.title, true, true);
  field("text", "具体约定", "textarea", rule.text, true, true);
  field("basis", "依据", "text", rule.basis, false, true);
  field("inherit", "适用于下级项目", "checkbox", rule.inherit !== false, false, true);
  for (const id of projectBranchIds(rule.projectId)) {
    if (id === rule.projectId) continue;
    const name = projectPath(projects.find((p) => p.id === id));
    field("exception", "排除该分支 · " + name, "checkbox", rule.exclude?.includes(id), false, true).value = id;
  }
  tagField(rule);
  attachments(rule.files);
  recordDialog.showModal();
}
function manageProject(project) {
  const actions = el("div", "row-tools");
  for (const [key, label] of [["pin", "置顶"], ["favorite", "收藏"], ["archived", "归档"]]) {
    actions.append(button((project[key] ? "取消" : "") + label, async () => {
      if (await saveProject(project, { ...project, [key]: !project[key] }, $("#notice"))) showSection();
    }, "link-button"));
  }
  actions.append(button("保存为模板", () => {
    drawer.close();
    workEntry("template", null, { text: project.notes, step: project.step, tags: project.tags });
  }));
  showDrawer(project.title, actions, revisionPanel(project));
}
