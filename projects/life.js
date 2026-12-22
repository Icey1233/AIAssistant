"use strict";

const lifePages = ["house", "packing", "pantry", "shelf"];
const lifeNavigation = [
  ["日常", ["today", "activity", "生活手帐"], ["house", "timeline", "家务轮值", "", "添加家务"],
    ["packing", "list", "随身清单", "", "添加物品"], ["pantry", "box", "物品与采购"],
    ["shelf", "document", "书架与守则", "", "添加书籍"]],
  ["安排", ["todos", "check", "生活待办"], ["calendar", "clock", "生活日历", "", "新建待办"],
    ["logs", "document", "生活日志"], ["inbox", "archive", "收件箱", "", "随手记"],
    ["sop", "list", "SOP 清单", "", "新建 SOP"]],
  ["收藏", ["overview", "folder", "个人项目"], ["knowledge", "spark", "笔记库", "", "写笔记"],
    ["resources", "globe", "常用资源"], ["files", "folder", "附件中心"], ["trash", "archive", "回收站"],
    ["settings", "device", "偏好与连接"]],
];

let selectedPack = "";
let houseFilter = "本周";
let lifeUndo;
let lifeImportStatus = "";
const lifeOpen = new Set();
function resetLifeView() {
  for (const key of lifePages) delete sections[key];
  houseFilter = "本周";
  selectedPack = "";
  lifeUndo = null;
  lifeImportStatus = "";
  lifeOpen.clear();
}

function sampleLife() {
  return [
    {category:"routine",section:"晨光",time:"08:00",title:"散步，顺路带早餐"},
    {category:"routine",section:"傍晚",time:"18:00",title:"给阳台的植物浇水"},
    {category:"routine",section:"睡前",time:"22:30",title:"写两句日记"},
    {category:"chore",cycle:"周末",section:"阳台",title:"整理花盆"},
    {category:"stock",area:"阳台",section:"园艺",title:"小铲子",place:"木架第二层"},
    {category:"check",section:"去公园",title:"野餐垫"},
    {category:"check",section:"去公园",title:"水杯"},
    {category:"buy",title:"鲜花"},
    {category:"book",title:"小王子"},
  ].map(item=>newLifeRecord(item));
}
function lifeItems(...categories) {
  return records.filter(r => r.kind === "life" && categories.includes(r.category))
    .sort((a,b) => (a.order ?? a.updated) - (b.order ?? b.updated));
}

function lifeWeek(day) {
  const weekday = new Date(day).getUTCDay() || 7;
  const monday = addDays(day, 1 - weekday);
  const year = addDays(monday, 3).slice(0, 4);
  const number = Math.floor((Date.parse(addDays(monday, 3)) - Date.parse(year + "-01-01")) / (7 * dayMs)) + 1;
  return { weekday, monday, number };
}

const longCycles = { 每月: 1, 每月1号: 1, 首个周末: 1, 每季度: 3, 每半年: 6, 每年: 12, 每两年: 24 };
function monthIndex(day) {
  return Number(day.slice(0,4)) * 12 + Number(day.slice(5,7)) - 1;
}
function lifePeriod(item, day) {
  if (Object.hasOwn(longCycles, item.cycle)) {
    return Math.floor(monthIndex(day) / longCycles[item.cycle]);
  }
  if (["每周","周末","单周","双周"].includes(item.cycle)) return lifeWeek(day).monday;
  return day;
}
function lifeMarked(item, day) {
  const period = lifePeriod(item, day);
  return item.marks?.find(d => lifePeriod(item, d) === period);
}
function lifeDue(item, day) {
  const { weekday, number } = lifeWeek(day);
  if (item.cycle === "手动") return false;
  if (item.weekday && item.weekday !== weekday) return false;
  if (item.cycle === "周末") return weekday > 5;
  if (item.cycle === "单周" || item.cycle === "双周") {
    if ((number % 2 === 1) !== (item.cycle === "单周")) return false;
    return item.weekday || weekday >= 6;
  }
  if (item.cycle === "每月1号") return day.endsWith("-01");
  if (Object.hasOwn(longCycles, item.cycle)) {
    const saturday = addDays(day, 6 - weekday);
    return weekday >= 6 && monthStart(saturday) === monthStart(day) && Number(saturday.slice(-2)) <= 7 &&
      monthIndex(day) % longCycles[item.cycle] === 0;
  }
  return true;
}
function lifeCycleLabel(item) {
  const week = item.weekday ? "周" + "一二三四五六日"[item.weekday - 1] : "";
  return [item.cycle, week, item.area, item.section].filter(Boolean).join(" · ");
}

function lifeToggle(item, day, done) {
  const previous = lifeMarked(item, day);
  const marks = (item.marks || []).filter(d => d !== previous);
  if (done) marks.push(day);
  return lifeUpdate(item, { marks });
}

function completeTogether(list, day) {
  const pending = list.filter(r => !lifeMarked(r,day));
  return runAction(async () => {
    requireLifeSpace();
    const updates = pending.map(item => ({ ...item, updated: Math.max(Date.now(),item.updated+1),
      marks: [...(item.marks || []),day] }));
    await persist(updates);
    if (group === "personal") lifeUndo = { day, updates };
  });
}

function lifeUndoButton(day) {
  if (!lifeUndo || lifeUndo.day !== day) return "";
  const { updates } = lifeUndo;
  const undo = button("已确认 " + updates.length + " 项 · 撤销", () => runAction(async () => {
    requireLifeSpace();
    const batch = [];
    for (const prior of updates) {
      const current = records.find(r => r.id === prior.id);
      if (current && current.updated === prior.updated) batch.push({ ...current,
        marks: current.marks.filter(d => d !== day), updated: Date.now() });
    }
    if (batch.length) await persist(batch);
    lifeUndo = null;
  }),"life-link");
  return undo;
}
function lifeRow(item, day = today, caption = "") {
  const row = el("div", "life-line");
  const book = item.category === "book" || item.category === "buy";
  const completed = book ? item.checked : Boolean(lifeMarked(item,day));
  if (!["rule", "note"].includes(item.category)) {
    const mark = el("input");
    mark.type = "checkbox";
    mark.checked = completed;
    mark.setAttribute("aria-label", (completed ? "取消完成 " : "完成 ") + item.title);
    mark.onchange = async () => {
      mark.disabled = true;
      try {
        if (book) await lifeUpdate(item, { checked: mark.checked });
        else await lifeToggle(item, day, mark.checked);
      } catch (error) {
        mark.checked = !mark.checked;
        mark.disabled = false;
        message($("#notice"), error.message);
      }
    };
    row.append(mark);
  }
  const edit = button("", () => lifeEdit(item), "life-name");
  edit.title = "编辑 " + item.title;
  edit.append(el("span", "", item.title));
  const sub = [caption, item.note].filter(Boolean).join(" · ");
  if (sub) edit.append(el("small", "", sub));
  row.append(edit);
  if (item.related) row.append(button("清单", () => openPack(item.related), "life-link"));
  return row;
}

function lifeGroup(name, title, rows, open = false) {
  const group = el("details", "life-fold");
  const summary = el("summary");
  summary.append(icon("right"), el("strong", "", title), el("small", "", rows.length + " 项"));
  group.open = open ? !lifeOpen.has(name) : lifeOpen.has(name);
  group.ontoggle = () => {
    if (!group.isConnected) return;
    if (group.open !== open) lifeOpen.add(name);
    else lifeOpen.delete(name);
  };
  group.append(summary, ...rows);
  return group;
}
function lifeHeading(title, label, action) {
  const line = el("div", "life-heading");
  line.append(el("h2", "", title));
  if (label) line.append(button(label, action, "life-link"));
  return line;
}
function lifeImportDialog() {
  beginDialog("导入生活清单", "合并到生活", async data => {
    const text = data.source.name ? await data.source.text() : data.payload;
    let rows;
    try {
      rows = JSON.parse(text);
    } catch {
      throw new Error("请选择生活清单文件，或粘贴完整的 JSON 数组。");
    }
    const count = await lifeImport(rows);
    lifeImportStatus = count ? "已导入 " + count + " 条生活记录。" : "清单已经导入过了。";
    refreshView();
  });
  recordFields.append(el("p", "full", "选择清单文件或直接粘贴，已有来源编号的记录会跳过。"));
  const source = field("source", "从文件导入", "file", "", false, true);
  source.accept = ".json,.txt";
  const payload = field("payload", "生活清单 JSON", "textarea", "", false, true);
  payload.rows = 6;
  source.onchange = () => { payload.disabled = source.files.length > 0; };
  recordDialog.showModal();
}

function openPack(name) {
  selectedPack = name;
  location.hash = "packing";
}
function renderPacking() {
  const items = lifeItems("check");
  const names = [...new Set(items.map(r => r.section || "其他"))];
  if (!names.includes(selectedPack)) selectedPack = names[0] || "";
  const main = el("section", "life-page");
  const day = pickedDay || today;
  const tabs = el("div", "life-tabs");
  for (const name of names) {
    const tab = button(name, () => { selectedPack = name; renderPacking(); });
    tab.setAttribute("aria-pressed", String(name === selectedPack));
    tabs.append(tab);
  }
  main.append(tabs);
  const list = items.filter(r => (r.section || "其他") === selectedPack);
  const left = list.filter(r => !lifeMarked(r,day));
  main.append(lifeHeading(shortDay(day) + (left.length ? " · 还差 " + left.length + " 件" : list.length ? " · 已备齐" : " · 新建一份清单"),
    "＋ 加到这份清单", () => lifeEdit({category:"check",section:selectedPack})));
  if (left.length) main.append(button("全部备齐",()=>completeTogether(left,day),"primary"));
  main.append(lifeUndoButton(day));
  main.append(...list.map(item => lifeRow(item,day)));
  if (list.length) main.append(button("重置本次勾选", async () => {
    if (!await ask("重置这份清单？", selectedPack + " · 仅清除本期勾选。", "重置")) return;
    await runAction(() => persist(list.filter(item => lifeMarked(item,day)).map(item => ({
      ...item, marks: item.marks.filter(d => d !== lifeMarked(item,day)), updated: Date.now()
    }))));
  }, "life-link"));
  results.replaceChildren(main);
}

function renderPantry() {
  results.replaceChildren(lifeStock(lifeItems("stock","buy")));
}

function renderShelf() {
  const main = el("section","life-shelf");
  const shelf = el("section","life-page");
  const books = lifeItems("book");
  const notes = el("aside","life-page");
  shelf.append(lifeHeading("在读与想读"));
  const reading = books.filter(r => !r.checked);
  if (!reading.length) shelf.append(el("p","","想读的下一本书，随时可以加进来。"));
  for (const item of reading) shelf.append(lifeRow(item,today,item.section));
  const read = books.filter(r => r.checked);
  if (read.length) shelf.append(lifeGroup("books","已读完",read.map(r => lifeRow(r))));
  for (const type of ["rule","note"]) {
    notes.append(lifeHeading(lifeCategories[type],"＋ 新增",()=>lifeEdit({category:type})));
    notes.append(...lifeItems(type).map(r => lifeRow(r)));
  }
  main.append(shelf, notes);
  results.replaceChildren(main);
}
function renderHouse() {
  const day = pickedDay || today;
  const { monday, number } = lifeWeek(day);
  const main = el("section","life-page");
  main.append(lifeHeading("第 " + number + " 周 · " + (number % 2 ? "单周" : "双周"),
    "回到今天", () => goDay(today)));
  main.append(weekStrip());
  const tabs = el("div","life-tabs");
  for (const name of ["今天","本周","全部周期"]) {
    const tab = button(name, () => { houseFilter = name; renderHouse(); });
    tab.setAttribute("aria-pressed", String(houseFilter === name));
    tabs.append(tab);
  }
  main.append(tabs);
  const days = houseFilter === "本周" ? Array.from({length:7},(_,i)=>addDays(monday,i)) : [day];
  const groups = new Map();
  for (const item of lifeItems("chore")) {
    const first = days.find(d=>lifeDue(item,d));
    if (!first && houseFilter !== "全部周期") continue;
    const key = houseFilter === "全部周期" ? item.cycle : item.section || "家务";
    if (!groups.has(key)) groups.set(key,[]);
    const date = lifeDue(item,day) ? day : first || day;
    const label = lifeCycleLabel(item) + (date !== day ? " · " + shortDay(date) : "");
    groups.get(key).push(lifeRow(item,date,label));
  }
  if (!groups.size) main.append(el("p","","这段时间没有轮到的家务。"));
  for (const [key,rows] of groups) main.append(lifeGroup("house-"+key,key,rows,houseFilter !== "全部周期"));
  main.append(el("p","life-foot","按周一开始的自然周轮换。周末任务两天共用一次勾选，月度及更长周期默认在周期首月的第一个周末出现。"));
  results.replaceChildren(main);
}

function lifeHero(day, hour) {
  const banner = el("header", "life-hero");
  const pic = el("img", "day-print");
  pic.src = "./lake.jpg";
  pic.alt = "";
  const caption = el("div", "life-caption");
  const date = new Intl.DateTimeFormat("zh-CN", {month:"long",day:"numeric",weekday:"long",timeZone:"UTC"}).format(new Date(day));
  const greeting = hour < 5 ? "夜深了" : hour < 11 ? "早上好" : hour < 14 ? "中午好" : hour < 18 ? "下午好" : "晚上好";
  caption.append(el("small", "", date + "　·　第 " + lifeWeek(day).number + " 周"),
    el("h1", "", day === today ? greeting + "，猫死机" : shortDay(day) + "的安排"));
  const actions = el("div","row-tools");
  if (pickedDay) actions.append(button("回到今天", () => goDay(today), "primary"));
  else actions.append(button("写日记", () => openEntry("logs"), "primary"),
    button(hour >= 18 ? "晚间复盘" : "安排今天", () => launchBrief(hour >= 18 ? "wrap" : "plan")));
  caption.append(actions);
  banner.append(pic,caption);
  return banner;
}

function lifeSchedule(items, day, now) {
  const panel = el("section","life-schedule");
  const ordered = [...items].sort((a,b) => (a.time || "24:00").localeCompare(b.time || "24:00"));
  const byTime = new Map();
  for (const item of ordered) {
    const time = item.time || "";
    if (!byTime.has(time)) byTime.set(time,[]);
    byTime.get(time).push(item);
  }
  const times = [...byTime.keys()];
  const isCurrent = r => !lifeMarked(r,day) && (!r.endTime || r.endTime > now);
  const upcoming = times.find(t => t > now && byTime.get(t).some(isCurrent));
  const current = times.findLast(t => t && t <= now);
  const focus = current && byTime.get(current).some(isCurrent) ? current : upcoming;
  const title = focus && day === today ? (focus > now ? "接下来" : "现在") : "一天的节奏";
  panel.append(lifeHeading(title,"＋ 添加日程",()=>lifeEdit({category:"routine"})));
  panel.append(lifeUndoButton(day));
  if (focus && day === today) {
    const active = byTime.get(focus).filter(isCurrent);
    const first = active[0];
    const slot = el("div","life-focus");
    slot.append(el("time","", focus + (first.endTime ? " — " + first.endTime : "")), lifeRow(first,day));
    if (active.length > 1) {
      const more = lifeGroup("more-"+focus,"这个时段还有",active.slice(1).map(r=>lifeRow(r,day)));
      more.append(button("完成这个时段",()=>completeTogether(active,day),"life-link"));
      slot.append(more);
    }
    panel.append(slot);
  }
  if (!ordered.length) {
    panel.append(el("p","","添加一件想固定下来的小事，或导入已有清单。"));
    return panel;
  }
  const groups = new Map();
  for (const item of ordered) {
    const key = item.section || "其他";
    if (!groups.has(key)) groups.set(key,[]);
    groups.get(key).push(item);
  }
  const total = ordered.filter(r=>lifeMarked(r,day)).length;
  panel.append(el("p","life-total",total ? "已完成 " + total + " 件小事" : "全天安排"));
  for (const [key,entries] of groups) {
    const rows = entries.map(item => {
      const line = lifeRow(item,day);
      line.prepend(el("time","",item.time || "随时"));
      return line;
    });
    const count = entries.filter(r=>lifeMarked(r,day)).length;
    const fold = lifeGroup("period-"+key,key,rows);
    if (count < entries.length) fold.append(button("整段完成",()=>completeTogether(entries,day),"life-link"));
    fold.querySelector("summary small").textContent = count + " / " + rows.length;
    panel.append(fold);
  }
  return panel;
}

function lifeCompact(title, items, day, open, empty) {
  const block = el("section", "life-compact");
  block.append(lifeHeading(title, "全部", open));
  const remaining = items.filter(r=>r.category === "buy" ? !r.checked : !lifeMarked(r,day));
  if (!remaining.length) block.append(el("p","", empty));
  for (const item of remaining.slice(0,3)) block.append(lifeRow(item,day,item.category === "chore" ? item.section : ""));
  if (remaining.length > 3) block.append(button("还有 " + (remaining.length-3) + " 项", open, "life-link"));
  return block;
}

function renderLife() {
  const day = pickedDay || today;
  const now = new Date();
  const clock = now.toTimeString().slice(0,5);
  const wrap = el("section", "life-home");
  const grid = el("div","life-grid");
  const daily = el("div", "life-main");
  const side = el("aside","life-side");
  const plan = lifeItems("routine").filter(r=>lifeDue(r,day));
  const chores = lifeItems("chore").filter(r=>lifeDue(r,day));
  const buy = lifeItems("buy");
  const tasks = plannedTasks().filter(r=>pickedDay ? r.plan === day || r.due === day : taskRank(r) < 5);
  wrap.append(lifeHero(day,now.getHours()), weekStrip(),grid);
  grid.append(daily,side);
  daily.append(lifeSchedule(plan,day,clock));
  const todos = el("section","life-compact");
  todos.append(lifeHeading("要紧的事","＋ 添加待办",()=>editTodo(null,{plan:day})));
  if (!tasks.length) todos.append(el("p","","没有需要赶的事。"));
  todos.append(...tasks.slice(0,4).map(agendaItem));
  if (tasks.length > 4) todos.append(button("查看全部待办",()=>{location.hash="todos";},"life-link"));
  daily.append(todos);
  const shortcuts = el("div", "life-shortcuts");
  const goBuy = () => {
    stockView.category = "buy";
    Object.assign(stockView.buy, { area:"", section:"", query:"" });
    location.hash = "pantry";
  };
  const checklists = [...new Set(lifeItems("check").map(r=>r.section).filter(Boolean))];
  for (const name of checklists.slice(0,6)) {
    const control = button(name,()=>openPack(name));
    control.append(icon("right"));
    shortcuts.append(control);
  }
  if (shortcuts.childElementCount) side.append(lifeHeading("随手清点","全部",()=>openPack("")),shortcuts);
  side.append(lifeCompact(day === today ? "今天的家务" : shortDay(day) + "的家务", chores,day,()=>{
    houseFilter="今天";
    location.hash="house";
  },"这天的家务都安排好了。"));
  const shopping = lifeCompact("顺路带回家",buy,day,goBuy,"没有要补的东西。");
  shopping.append(button("＋ 记一件要买的",()=>lifeEdit({category:"buy"}),"life-link"));
  side.append(shopping);
  const books = lifeItems("book").filter(r=>!r.checked);
  if (books.length) {
    side.append(lifeHeading("床头书","书架",()=>{location.hash="shelf";}),lifeRow(books[0]));
  }
  const rules = lifeItems("rule");
  if (rules.length) {
    const rule = rules[Math.floor(Date.parse(day)/dayMs)%rules.length];
    const note = button(rule.title,()=>lifeEdit(rule),"life-rule");
    note.prepend(el("small","","生活守则"));
    side.append(note);
  }
  const footer = el("div","life-footer");
  footer.append(button("导入生活清单",lifeImportDialog,"life-link"));
  if (lifeImportStatus) {
    const status = el("span","life-link",lifeImportStatus);
    status.setAttribute("role","status");
    footer.append(status);
  }
  const count = records.filter(r => r.kind === "life").length;
  if (count) {
    footer.append(el("small","", "生活资料共 " + count + " 条"));
  }
  wrap.append(footer);
  results.replaceChildren(wrap);
}

let lifeClock = "";
setInterval(() => {
  if (group !== "personal" || section !== "today" || pickedDay || document.hidden || $("dialog[open]")) return;
  const now = new Date().toTimeString().slice(0,5);
  if (lifeClock !== now && !document.activeElement.matches("input,textarea,select")) {
    lifeClock = now;
    renderLife();
  }
}, 30000);
