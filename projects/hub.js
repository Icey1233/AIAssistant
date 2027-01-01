"use strict";

const drawer = $("#drawer");
const extraPages = {
  checkins: { render: renderCheckins },
  meals: { render: renderMeals, add: addMealRecipe },
  cats: { render: renderCats, add: () => editCat() },
  fitness: { render: renderFitness, add: () => editFitnessTask(fitnessDate || pickedDay || today) },
  house: { render: renderHouse, add: () => lifeEdit({ category: "chore" }) },
  rooms: { render: renderRooms },
  cleaning: { render: renderCleaning },
  pantry: { render: renderPantry },
  packing: { render: renderPacking, add: () => lifeEdit({ category: "check" }) },
  wallet: { render: renderWallet, add: () => editWalletCard() },
  looks: { render: renderLooks, add: editLookTemplate },
  english: { render: renderEnglish, add: () => editEnglish("log") },
  shelf: { render: renderShelf, add: () => lifeEdit({ category: "book" }) },
  principles: { render: renderPrinciples, add: addPrinciple },
  routines: { render: renderRoutines, add: () => lifeEdit({ category: "routine" }) },
  today: { render: renderToday, add: quickCapture },
  engineering: { render: engineering.render },
  inbox: { render: () => group === "personal" ? collection("inbox") : renderInbox(), add: quickCapture },
  calendar: { render: renderCalendar, add: () => editTodo() },
  sop: { render: renderSops, add: () => editSop() },
  knowledge: { render: () => collection("knowledge"), add: () => workEntry("knowledge") },
  files: { render: fileCenter },
  stats: { render: statistics },
  trash: { render: recycleBin },
  settings: { render: preferences },
};
const navigation = [
  ["日常", ["today", "sunrise", "今日工作台", "", "随手记"], ["inbox", "archive", "收件箱", "", "随手记"],
    ["todos", "check"], ["calendar", "clock", "工作日历", "", "新建待办"], ["sop", "list", "SOP 清单", "", "新建 SOP"]],
  ["项目", ["overview", "folder", "项目概览"], ["engineering", "branch", "工程与资料", "查询本机 Git 工作目录、分支和项目文档。"], ["feedback", "message"], ["archive", "box"], ["performance", "chart"],
    ["knowledge", "spark", "技术知识库", "按现象、原因、解决办法和标签检索。", "记录问题"]],
  ["记录", ["logs", "document"], ["reports", "timeline"], ["stats", "chart", "统计分析"]],
  ["资料", ["resources", "globe"], ["contacts", "person"], ["files", "folder", "附件中心"], ["trash", "trash", "回收站"], ["settings", "settings", "偏好与连接"]],
];

function navigationLinks() {
  return (group === "personal" ? lifeNavigation : navigation).map(([heading, ...links]) =>
    [heading, ...links.map(([key, glyph, label]) => [key, glyph, label || sections[key][0]])]);
}

function renderNavigation() {
  const personal = group === "personal";
  const menu = $(".modules");
  menu.replaceChildren();
  menu.setAttribute("aria-label", personal ? "生活空间" : "项目工作区");
  for (const [heading, ...links] of personal ? lifeNavigation : navigation) {
    menu.append(el("small", "", heading));
    for (const [key, glyph, title, hint = "", action = ""] of links) {
      if (extraPages[key] && title) sections[key] = [title, hint, action];
      const link = el("a");
      if (key === "settings" && isLocalTrial()) link.hidden = true;
      link.href = "#" + key;
      link.append(icon(glyph), el("span", "nav-label", title || sections[key][0]));
      if (key === "today") link.onclick = returnToday;
      if (key === "rooms") link.onclick = () => openRoom(null);
      menu.append(link);
    }
  }
  const skills = skillLink();
  skills.append(icon("external"));
  menu.append(skills);
  menu.scrollTop = 0;
  const mobile = $("#mobile-nav");
  const shortcuts = personal ? [
    ["today", "home", "手帐"], ["todos", "check", "待办"], ["checkins", "chart", "打卡"], ["calendar", "clock", "日历"],
  ] : [
    ["today", "sunrise", "今天"], ["todos", "check", "待办"], ["overview", "folder", "项目"], ["engineering", "branch", "工程"],
  ];
  mobile.replaceChildren();
  for (const [key, glyph, label] of shortcuts) {
    const link = el("a", "", label);
    link.href = "#" + key;
    link.prepend(icon(glyph));
    if (key === "today") link.onclick = returnToday;
    mobile.append(link);
  }
  const more = button("更多", () => {
    const grid = el("div", "life-menu");
    for (const [heading, ...links] of navigationLinks()) {
      grid.append(el("h3", "", heading));
      for (const [key, glyph, text] of links) {
        if ($('.modules a[href="#' + key + '"]').hidden) continue;
        const link = el("a", "", text);
        link.href = "#" + key;
        link.prepend(icon(glyph));
        if (section === key) link.setAttribute("aria-current", "page");
        link.onclick = () => { drawer.close(); if (key === "today") returnToday(); if (key === "rooms") openRoom(null); };
        grid.append(link);
      }
    }
    if (!isLocalTrial()) grid.append(skillLink());
    showDrawer(personal ? "生活导航" : "工作导航", grid);
  });
  more.prepend(icon("grid"));
  mobile.append(more);
}
function returnToday() {
  if (section === "today") {
    goDay(today);
    window.scrollTo(0, 0);
  } else pickedDay = "";
}
function isLocalTrial() {
  return typeof machineSnapshot !== "undefined";
}
function updateNavigation() {
  if (protectedWorkspace && !activeLogin(cloudSession)) return;
  $("#space-logout").hidden = !protectedWorkspace;
  const current = $(".modules [aria-current] .nav-label");
  const title = detailProject?.title || current?.textContent || "";
  $("#location-title").textContent = title;
  document.title = title + " · 猫死机" + (demo ? isLocalTrial() ? " · 本机试用" : " · 示例" : "");
  for (const link of all("#mobile-nav a")) {
    if (link.hash === "#" + section) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  $("#mobile-nav button").classList.toggle("selected", !$("#mobile-nav [aria-current]"));
  $(".site-links").open = false;
  document.documentElement.dataset.section = detailProject ? "project" : section;
  const active = current?.parentElement;
  if (active && active.offsetParent) {
    const menu = $(".modules");
    if (active.offsetTop < menu.scrollTop || active.offsetTop + active.offsetHeight > menu.scrollTop + menu.clientHeight) {
      menu.scrollTop = active.offsetTop - menu.clientHeight / 2;
    }
  }
}
function updateNavigationCounts() {
  const todos = $(".modules a[href='#todos']");
  if (!todos) return;
  const count = records.filter(item => item.kind === "todo" && !item.done).length;
  todos.dataset.count = count ? String(count) : "";
}
document.addEventListener("click", (event) => {
  if (!event.target.closest(".site-links")) $(".site-links").open = false;
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && $(".site-links").open) {
    $(".site-links").open = false;
    $(".site-links summary").focus();
  }
});
if (!navigator.platform.includes("Mac")) $("#find kbd").textContent = "Ctrl K";
if (isLocalTrial()) {
  $(".site-links").hidden = true;
  document.documentElement.classList.add("trial");
}
const types = {
  life: "生活",
  sop: "SOP",
  todo: "待办", contact: "同事", release: "版本", environment: "技术环境", commit: "Git 提交",
  report: "报告", follow: "反馈进展", retire: "失效", document: "文档", sample: "性能测试", resource: "资源",
  archive: "档案", logs: "日志", knowledge: "知识", inbox: "收件箱", feedback: "反馈", template: "项目模板",
};
function releaseUrls() {
  for (const url of attachmentUrls) URL.revokeObjectURL(url);
  attachmentUrls = [];
}
function refreshView() {
  if (drawer.open) drawer.close();
  if (detailProject) renderProjectDetail();
  else if (section === "overview") render();
  else if (section === "reports") renderReport();
  else renderSectionContent();
}
async function runAction(action) {
  try {
    await action();
    refreshView();
  } catch (error) {
    message($("#notice"), error.message);
  }
}
function selectBox(label, items, current, change) {
  const select = el("select");
  select.setAttribute("aria-label", label);
  options(select, items, current);
  if (change) select.onchange = () => change(select.value);
  return select;
}
function box(title, ...children) {
  const panel = el("section", "paper stack");
  panel.append(el("h2", "", title), ...children);
  return panel;
}
function tagField(item) {
  field("tags", "标签", "text", item?.tags, false, true).placeholder = "用逗号分隔，例如 启动, 微信";
}
function headingOf(item) {
  return item.title || item.name || item.text || item.version || types[item.kind] || "项目";
}
function searchable(item) {
  const fields = ["title", "text", "name", "role", "phone", "description", "tags", "person", "projectName", "day",
    "type", "category", "basis", "at", "state", "version", "cause", "result", "next", "blocker", "step", "notes",
    "url", "platform", "device", "scene", "note", "channel", "hash", "unity", "sdk", "checklist", "packages",
    "area", "areas", "place", "section", "time", "cycle", "marks", "author"];
  return [...fields.map((key) => item[key]), item.completion?.text, ...(item.completion?.urls || []),
    ...(item.files || []).map((f) => f.name),
    ...(item.links || []).map((p) => p.title), ...Object.keys(item.metrics || {})].join(" ").toLowerCase();
}
function matchesQuery(item, text) {
  const value = searchable(item);
  return text.trim().toLowerCase().split(/\s+/).every((word) => value.includes(word));
}
function summaryRow(item, action = () => preview(item)) {
  const row = button("", action, "summary-row");
  row.title = headingOf(item);
  const label = item.kind === "todo" ? item.priority + " · " + todoState(item) : types[item.kind] || "项目";
  const meta = item.kind === "life" ? [lifeRoomNames(item).join("、"), item.section, item.place, item.time].filter(Boolean) :
    [item.due || item.day || item.end || item.start, item.projectId && projectLabel(item), item.tags].filter(Boolean);
  row.append(el("span", "pill", item.kind === "life" ? lifeCategories[item.category] : label), el("strong", "", headingOf(item)), el("small", "", meta.join(" · ")), icon("right"));
  return row;
}
function listPanel(title, items, empty = "暂无记录") {
  const panel = box(title);
  if (!items.length) panel.append(el("p", "", empty));
  for (const item of items) panel.append(summaryRow(item));
  return panel;
}
function showDrawer(title, ...nodes) {
  drawer.onpaste = null;
  $("#drawer h2").textContent = title;
  $(".drawer-body").replaceChildren(...nodes);
  if (!drawer.open) drawer.showModal();
  drawer.scrollTop = 0;
}
function recordActions(host, item) {
  host.append(button("详情与历史", () => preview(item)));
}
function revisionPanel(item) {
  const history = item.kind ? storedRecords.filter((r) => r.kind === "revision" && r.revisionOf === item.id)
    .map((r) => ({ ...r.snapshot, files: r.files })) : (item.history || []).filter((p) => p.group === group);
  const container = el("div", "stack");
  for (const prior of [...history].sort((a, b) => b.updated - a.updated)) {
    const details = el("details");
    details.append(el("summary", "", new Date(prior.updated).toLocaleString() + " · " + headingOf(prior)));
    details.append(infoBlock(prior));
    container.append(details);
  }
  return box("修改历史 · " + history.length, container);
}
function infoBlock(item, editable = false) {
  const block = el("div", "stack");
  const labels = { title: "标题", description: "描述", text: "内容", role: "岗位", phone: "电话", name: "姓名",
    projectName: "所属项目", day: "日期", at: "时间", tags: "标签", person: "反馈人", source: "来源", type: "类型", state: "状态",
    priority: "优先级", plan: "计划", due: "截止", repeat: "重复", minutes: "分钟", result: "结果", next: "下一步",
    blocker: "卡点", step: "下一步", basis: "依据", version: "版本", channel: "渠道", time: "测试时间", device: "设备",
    scene: "场景", platform: "平台", note: "说明", notes: "备注", category: "分类", url: "链接", cause: "原因",
    hash: "提交", unity: "Unity", sdk: "SDK", packages: "依赖", start: "开始", end: "截止", progress: "进度 (%)",
    checklist: "清单", contactName: "联系人", author: "作者", status: "项目状态", inherit: "适用于下级", exclude: "例外项目" };
  if (item.kind === "life") Object.assign(labels, { time: "时间", endTime: "结束", area: "空间", section: "分组", place: "位置", dayType: "适用日", cycle: "周期", marks: "完成日期" });
  if (item.kind === "life" && item.category === "book") {
    block.append(el("strong", "", bookStatus(item)));
    Object.assign(labels, { bookPage: "已读页数", bookPages: "总页数", note: "读书笔记" });
  }
  if (item.kind === "logs" && group === "personal") {
    Object.assign(labels, { result: "开心的小事", blocker: "放不下的事", next: "明天想做的事" });
  }
  for (const [key, label] of Object.entries(labels)) {
    let value = item[key];
    if (key === "area" && item.kind === "life") value = lifeRoomNames(item).join("、");
    if (value == null || value === "" || (Array.isArray(value) && !value.length)) continue;
    if (key === "inherit") value = value ? "是" : "否";
    if (item.kind === "life" && key === "category") value = lifeCategories[value];
    if (item.kind === "life" && key === "cycle") value = lifeRepeatLabel(item);
    if (key === "status") value = statuses[value];
    if (key === "exclude") value = value.map((id) => projects.find((p) => p.id === id)?.title || id);
    block.append(el("p", "body-text", label + "　" + (Array.isArray(value) ? value.join("\n") : value)));
  }
  for (const [label, value] of Object.entries(item.metrics || {})) block.append(el("p", "", label + "　" + value));
  if (item.kind === "todo") {
    addAttachments(block, todoFiles(item).original, true);
    if (editable || item.completion) block.append(completionPanel(item, editable));
  } else addAttachments(block, item.files);
  return block;
}
function preview(item) {
  const actions = el("div", "row-tools");
  const current = item.kind === "feedback" ? { ...item, state: historyFor(item).at(-1)?.state || item.state } : item;
  const nodes = [actions, infoBlock(current, true)];
  const owner = item.kind ? projects.find((p) => p.id === item.projectId) : item;
  const links = item.links || (owner ? [owner] : []);
  for (const link of links) {
    const project = projects.find((p) => p.id === link.id);
    if (!project) continue;
    const anchor = projectLink(project);
    anchor.onclick = () => drawer.close();
    actions.append(anchor);
  }
  function action(text, open) {
    actions.append(button(text, () => {
      drawer.close();
      open();
    }, "link-button"));
  }
  if (!item.kind) actions.append(button("管理项目", () => manageProject(item), "link-button"));
  if (item.kind === "feedback") {
    action("编辑反馈", () => openEntry("feedback", item));
    action("转为待办", () => editTodo(null, item));
    action("补充进展", () => openEntry("follow", item));
  }
  if (item.kind === "follow") action("编辑进展", () => openEntry("follow", item));
  if (item.kind === "todo") action("编辑", () => editTodo(item));
  if (group === "company" && ["todo", "feedback"].includes(item.kind)) {
    action("接着做", () => engineering.open(item));
  }
  if (item.kind === "life" && item.category === "room") action("进入房间", () => openRoom(item.title));
  if (item.kind === "life") action("编辑", () => lifeEdit(item));
  if (item.kind === "contact") action("编辑", () => editContact(item));
  if (item.kind === "inbox") inboxActions(item, actions);
  if (item.kind === "commit") action("记日志", () => commitLog(item));
  if (["environment", "knowledge", "release"].includes(item.kind)) action("编辑", () => workEntry(item.kind, item));
  if (item.kind === "archive") action("编辑档案与范围", () => ruleEditor(item));
  if (item.kind === "logs" || item.kind === "document") action("编辑", () => openEntry(item.kind, item));
  if (item.kind === "sample") action("更正", () => correctSample(item));
  if (item.kind && !["follow", "retire"].includes(item.kind)) actions.append(button("移入回收站", () => trash(item), "danger-link"));
  const related = records.filter((r) => {
    if (r.id === item.id) return false;
    if (item.kind === "contact") return r.contactId === item.id || (!r.contactId && r.person === item.name && colleagues().filter((p) => p.name === item.name).length === 1);
    return [r.parent, r.origin, r.todoId, r.commitId, r.attachmentSource].includes(item.id) ||
      [item.parent, item.origin, item.todoId, item.commitId, item.contactId, item.attachmentSource].includes(r.id) ||
      r.sourceIds?.includes(item.id) || item.sourceIds?.includes(r.id);
  });
  if (related.length) nodes.push(listPanel("关联记录", related));
  nodes.push(revisionPanel(item));
  showDrawer(types[item.kind] || item.title, ...nodes);
  if (item.kind === "todo") {
    drawer.onpaste = (event) => {
      const files = event.clipboardData.files;
      if (!files.length) return;
      event.preventDefault();
      editCompletion(item, files);
    };
  }
}
async function trash(item) {
  if (item.kind === "life" && item.category === "room") return removeRoom(item);
  if (!await ask("移至回收站？", "「" + headingOf(item) + "」及附带文件可以在回收站恢复。", "移入回收站", true)) return;
  await runAction(() => persist([{ ...item, removed: true, updated: Date.now() }]));
}
function recycleBin() {
  results.replaceChildren();
  for (const item of [...projectStore.filter((p) => p.group === group), ...storedRecords].filter((r) => r.removed)) {
    const row = el("div", "paper row-tools");
    row.append(el("strong", "", headingOf(item)), el("small", "", new Date(item.updated).toLocaleString()));
    if (!item.kind || item.title || item.name || item.text || item.version) row.append(button("恢复", () => runAction(async () => {
      const restored = { ...item, removed: false, updated: Date.now() };
      if (item.kind === "life" && item.category === "room" && lifeItems("room").some(r => r.title === item.title)) {
        throw new Error("已有同名房间，请先更改现有房间的名称。");
      }
      if (item.kind === "life" && item.category === "buy" && item.stockId && !item.checked &&
          lifeItems("buy").some(r => r.stockId === item.stockId && !r.checked)) {
        throw new Error("这件物资已在待买清单中。");
      }
      if (item.kind) await persist([restored]);
      else {
        if (!projects.some((p) => p.id === item.parentId)) restored.parentId = "";
        await save((list) => {
          checkRevision(list, item);
          const restoredList = list.map((p) => p.id === item.id ? restored : p);
          for (const child of restoredList.filter((p) => !p.removed && p.formerParent === item.id && p.group === restored.group)) {
            const prior = child.parentId;
            child.parentId = item.id;
            if (ancestors(restored, restoredList).length > 0 && restoredList.some((p) => !p.removed && p.parentId === child.id)) {
              child.parentId = prior;
            }
            delete child.formerParent;
            child.updated = Math.max(Date.now(), child.updated + 1);
          }
          return restoredList;
        }, $("#notice"));
      }
    }), "link-button"));
    else row.append(el("small", "", "旧版删除记录仅保留标识"));
    results.append(row);
  }
  if (!results.childElementCount) results.append(box("回收站为空"));
}
function globalSearch() {
  const input = el("input");
  input.type = "search";
  input.placeholder = group === "personal" ? "搜索日记、书名、物品或页面" : "搜索项目、待办、分支、文件或页面";
  input.setAttribute("aria-label", input.placeholder);
  input.setAttribute("aria-describedby", "search-help");
  const notes = group === "company" ? engineering.handoffs() : [];
  const list = el("div", "stack search-results");
  const status = el("small", "search-summary");
  status.setAttribute("role", "status");
  const help = el("small", "search-keys", "↑ ↓ 选择　回车打开　Esc 关闭");
  help.id = "search-help";
  const bar = el("div", "search-header");
  bar.append(status, help);
  const pages = navigationLinks().flatMap(([, ...links]) => links)
    .filter(([key]) => !$('.modules a[href="#' + key + '"]').hidden);
  const items = [...projects, ...records.filter((r) => types[r.kind])].sort((a,b) => b.updated - a.updated);
  let selected;
  function point(node) {
    selected?.classList.remove("key-selected");
    selected = node;
    if (!selected) return;
    selected.classList.add("key-selected");
    selected.scrollIntoView({block:"nearest"});
  }
  function refresh() {
    const text = input.value.trim();
    const shown = text ? items.filter((item) => matchesQuery(item, text)) : items;
    const shortcuts = text ? pages.filter(([, , title]) => matchesQuery({title}, text)) : [];
    list.replaceChildren();
    selected = null;
    let index = 0;
    function more() {
      const slice = shown.slice(index, index + 40);
      list.append(...slice.map((r) => summaryRow(r)));
      index += slice.length;
      if (index < shown.length) {
        const next = button("加载更多", () => { const last = next.previousElementSibling; next.remove(); more(); point(last.nextElementSibling); });
        list.append(next);
      }
    }
    more();
    if (group === "company" && text) engineering.searchLink(list, text, notes);
    list.prepend(...shortcuts.map(([key, glyph, title]) => {
      const row = button("", () => {
        drawer.close();
        $('.modules a[href="#' + key + '"]').click();
      }, "page-result");
      row.append(icon(glyph), el("strong", "", title), el("small", "", "前往页面"), icon("right"));
      return row;
    }));
    status.textContent = (text ? "匹配记录 " : "最近更新 ") + shown.length + (shortcuts.length ? "　页面 " + shortcuts.length : "");
    if (!list.childElementCount) list.append(el("p", "", text ? "没有匹配项，试试更短的关键词。" : "输入页面名称即可跳转。"));
    list.scrollTop = 0;
  }
  input.oninput = refresh;
  input.onkeydown = (event) => {
    if (event.isComposing) return;
    if (event.key === "Escape") {
      event.preventDefault();
      drawer.close();
      return;
    }
    if (!["ArrowDown","ArrowUp","Enter"].includes(event.key)) return;
    const buttons = [...list.querySelectorAll("button:not(:disabled)")];
    if (!buttons.length) return;
    event.preventDefault();
    if (event.key === "Enter") {
      (selected || buttons[0]).click();
      return;
    }
    const index = buttons.indexOf(selected);
    const next = event.key === "ArrowDown" ? index + 1 : index <= 0 ? buttons.length - 1 : index - 1;
    point(buttons[next % buttons.length]);
  };
  refresh();
  showDrawer(group === "personal" ? "搜索生活空间" : "搜索工作空间", input, bar, list);
  input.focus();
}
function quickCreate() {
  const grid = el("div", "stack");
  if (group === "personal") {
    grid.classList.add("life-create");
    grid.append(button("随手记", () => { drawer.close(); quickCapture(); }),
      button("生活待办", () => { drawer.close(); editTodo(null, { plan: today }); }),
      button("写日记", () => { drawer.close(); openEntry("logs"); }),
      button("写笔记", () => { drawer.close(); workEntry("knowledge"); }));
    for (const category of ["room", "routine", "chore", "buy", "stock", "check", "book", "rule"]) {
      grid.append(button(lifeCategories[category], () => { drawer.close(); lifeEdit({ category }); }));
    }
    return showDrawer("快速创建", grid);
  }
  for (const [label, action] of [["随手记　⌘ /", quickCapture], ["待办", () => editTodo()], [sections.logs[0], () => openEntry("logs")],
    ["反馈", () => openEntry("feedback")], ["项目", () => edit()], ["知识", () => workEntry("knowledge")]]) {
    grid.append(button(label, () => { drawer.close(); action(); }));
  }
  showDrawer("快速创建", grid);
}
$("#space-logout").onclick = () => {
  $(".site-links").open = false;
  signOut();
};
$("#find").onclick = globalSearch;
$("#quick").onclick = quickCreate;
document.addEventListener("keydown", (event) => {
  if (!(event.metaKey || event.ctrlKey) || event.isComposing || $("dialog[open]")) return;
  const action = { k: globalSearch, "/": quickCapture, j: quickCreate }[event.key.toLowerCase()];
  if (action) { event.preventDefault(); action(); }
});
$("#sort-projects").value = preference("sort", "due");
$("#sort-projects").onchange = () => { remember("sort", $("#sort-projects").value); render(); };
$("#project-mode").onchange = revealMatches;
function applyAppearance() {
  document.documentElement.classList.toggle("night", preference("night", false));
  document.documentElement.classList.toggle("compact", preference("compact", false));
}
applyAppearance();
