"use strict";

const lifePages = ["rooms", "cleaning", "checkins", "house", "packing", "pantry", "wallet", "looks", "english", "shelf", "principles", "routines", "meals", "cats", "fitness"];
const lifeNavigation = [
  ["日常", ["today", "home", "生活手帐"], ["checkins", "chart", "打卡记录"],
    ["todos", "check", "生活待办"], ["calendar", "clock", "生活日历", "", "新建待办"],
    ["inbox", "pencil", "随手记", "", "记一件事"]],
  ["生活", ["meals", "meals", "一周饮食", "", "添加菜谱"], ["cats", "cats", "猫咪档案", "", "添加猫咪"],
    ["looks", "looks", "穿搭·妆发·配饰", "", "常用模板"], ["fitness", "fitness", "健身专区", "", "写健身计划"]],
  ["居家与出行", ["rooms", "grid", "我的家"], ["cleaning", "broom", "全屋大扫除"],
    ["packing", "bag", "出门与回家", "", "添加物品"], ["pantry", "box", "物品与采购"],
    ["house", "list", "家务轮值", "", "添加家务"], ["routines", "activity", "日常作息", "", "添加作息"],
    ["sop", "list", "常用流程", "", "新建 SOP"]],
  ["我的空间", ["wallet", "wallet", "卡包", "", "添加卡片"], ["english", "english", "英语学习", "", "记进度"], ["shelf", "book", "书架", "", "添加书籍"], ["logs", "document", "生活日记"],
    ["knowledge", "folder", "笔记库", "", "写笔记"], ["principles", "compass", "生活准则", "", "添加准则"]],
  ["更多", ["overview", "folder", "个人项目"], ["resources", "globe", "常用资源"], ["files", "archive", "附件中心"],
    ["trash", "trash", "回收站"], ["settings", "device", "偏好与连接"]],
];


let selectedPack = "";
let packedDay = "";
let lifeDraft = { text: "", kind: "inbox" };
let lifeSaved = null;
let showSchedule = false;
let allRoutines = false;
let lifeChoice = "";
let houseFilter = "今天";
let lifeUndo;
let lifeImportStatus = "";
const lifeOpen = new Set();
function resetLifeView() {
  for (const key of lifePages) delete sections[key];
  houseFilter = "今天";
  selectedPack = "";
  packReceipt = packRequest = "";
  lifeUndo = null;
  lifeImportStatus = "";
  lifeOpen.clear();
  showSchedule = false;
  allRoutines = false;
  lifeChoice = "";
  resetPrinciples();
  resetMeals();
  resetCats();
  resetFitness();
  resetWallet();
  resetEnglish();
  lookWeek = "";
  resetCheckins();
  roomFocus = cleaningFocus = null;
  lifeDraft = { text: "", kind: "inbox" };
  lifeSaved = null;
  packedDay = "";
  stockView.category = "stock";
  stockView.rooms.clear();
  stockView.showPurchased = false;
  Object.assign(stockView.stock, { area: "", section: "", query: "", scope: "", unchecked: false });
  Object.assign(stockView.buy, { area: "", section: "", query: "" });
}

function sampleLife() {
  if (demo && localPreview && workspaceUrl.searchParams.get("room") === "bathroom") return sampleBathroom();
  return [
    {category:"room", title:"厨房", note:"演示数据 · 可试用补货、备菜和盘点，刷新后恢复示例。"},
    {category:"chore", area:"厨房", cycle:"每日", title:"厨房收尾"},
    {category:"chore", area:"厨房", cycle:"周末", title:"整理冰箱"},
    ...["牛奶","面包","鸡蛋","肉末","冰块","香叶"].map(title => ({
      category:"stock", title, area:"厨房", section:"食物清单", stockType:"consumable", useFirst:title === "面包",
      stockState:"ready", place:["牛奶","鸡蛋"].includes(title) ? "冷藏区" : "",
    })),
    ...["洗洁精","垃圾袋","厨房纸"].map(title => ({
      category:"stock", title, area:"厨房", section:"清洁用品", stockType:"consumable",
    })),
    {category:"stock",area:"厨房",title:"热水壶",section:"厨房电器",stockType:"durable",stockState:"ready"},
    {category:"routine",section:"晨光",time:"08:00",title:"散步，顺路带早餐"},
    {category:"routine",section:"傍晚",time:"18:00",title:"给阳台的植物浇水"},
    {category:"routine",section:"睡前",time:"22:30",title:"写两句日记"},
    {category:"chore",cycle:"周末",section:"阳台",title:"整理花盆"},
    {category:"stock",area:"阳台",section:"园艺",title:"小铲子",place:"木架第二层"},
    {category:"check",section:"去公园",title:"野餐垫"},
    {category:"check",section:"去公园",title:"水杯"},
    {category:"buy",title:"鲜花"},
    {category:"book",title:"小王子",reading:true,bookPage:28,bookPages:96},
    {category:"rule",title:"想添一件新东西，先看看家里有没有能用的。",section:"购物"},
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
    if (rollingChore(item)) return lifeWeek(day).monday;
    return Math.floor(monthIndex(day) / longCycles[item.cycle]);
  }
  if (["每周","周末","单周","双周"].includes(item.cycle)) return lifeWeek(day).monday;
  return day;
}
function lifeMarked(item, day) {
  if (isFitnessRoutine(item) && fitnessLog(day)) return day;
  const period = lifePeriod(item, day);
  return item.marks?.find(d => lifePeriod(item, item.earlyMarks?.includes(d) ? choreTargetDay(item, d) : d) === period);
}
function standardLifeDay(day) {
  return lifeWeek(day).weekday <= 5 ? "正常上班" : "休息日";
}

function lifeDayMode(day) {
  return daySettings(day).mode || standardLifeDay(day);
}

function dayMatches(type, day) {
  if (!type) return true;
  if (type === "次日上班") return lifeDayMode(addDays(day, 1)) !== "休息日";
  const mode = lifeDayMode(day);
  if (type === "上班后的休息日") return mode === "休息日" && lifeDayMode(addDays(day, -1)) !== "休息日";
  if (type === "上班日") return mode !== "休息日";
  if (type === "非晚归日") return mode !== "加班晚归";
  return type === mode;
}

function dayModeControl(day) {
  const normal = standardLifeDay(day);
  const choices = lifeDayModes.map(mode => [mode, mode === normal ? mode + " · 默认" : mode]);
  const select = selectBox("仅调整" + shortDay(day) + "的作息", choices, lifeDayMode(day), mode => {
    select.disabled = true;
    runAction(async () => {
      requireLifeSpace();
      await updateLifeDay(day, { mode: mode === normal ? "" : mode });
    }).finally(() => {
      select.disabled = false;
      select.value = lifeDayMode(day);
    });
  });
  select.title = "只改这一天，其他日期按原计划";
  select.className = "life-day-mode";
  return select;
}

function baseLifeDue(item, day) {
  if (item.onDay && item.onDay !== day) return false;
  if (item.cycle === "暂停" || !dayMatches(item.dayType, day)) return false;
  const { weekday, number } = lifeWeek(day);
  if (item.cycle === "手动") return false;
  if (item.cycle === "指定多天") return item.weekdays.includes(weekday);
  if (item.cycle === "工作日") return lifeDayMode(day) !== "休息日";
  if (item.weekday && item.weekday !== weekday) return false;
  if (item.cycle === "周末") return weekday > 5;
  if (item.cycle === "单周" || item.cycle === "双周") {
    if ((number % 2 === 1) !== (item.cycle === "单周")) return false;
    return item.weekday || weekday >= 6;
  }
  if (item.cycle === "每月1号") return day.endsWith("-01");
  if (rollingChore(item)) {
    const beforeWeek = addDays(lifeWeek(day).monday, -1);
    return day >= rollingChoreDue(item, beforeWeek);
  }
  if (Object.hasOwn(longCycles, item.cycle)) {
    const saturday = addDays(day, 6 - weekday);
    return weekday >= 6 && monthStart(saturday) === monthStart(day) && Number(saturday.slice(-2)) <= 7 &&
      monthIndex(day) % longCycles[item.cycle] === 0;
  }
  return true;
}
function lifeRepeatLabel(item) {
  if (item.cycle === "指定多天") return "每周" + item.weekdays.map(n => "一二三四五六日"[n - 1]).join("、");
  const week = item.weekday ? "周" + "一二三四五六日"[item.weekday - 1] : "";
  return [item.cycle, week].filter(Boolean).join(" · ");
}
function lifeCycleLabel(item) {
  const repeat = item.cycle === "每日" && item.dayType ? "" : lifeRepeatLabel(item);
  const route = { gym: "健身日", direct: "非健身日", rain: "下雨", training: "跟随健身计划" };
  return [item.onDay, route[item.route], item.dayType, repeat, item.area, item.section].filter(Boolean).join(" · ");
}

function lifeToggle(item, day, done) {
  if (item.replacementCheck && done) return openReplacementCheck(item, day);
  const target = choreTargetDay(item, day);
  const previous = lifeMarked(item, target);
  const patch = withoutLifeMark(item, previous);
  if (done) {
    if (patch.marks.includes(day)) throw new Error("这天已记录了另一周期的完成情况，请换一天确认。");
    patch.marks.push(day);
    if (target !== day) patch.earlyMarks = [...(patch.earlyMarks || item.earlyMarks || []), day];
  }
  if (done && choreSkipped(item, day)) {
    patch.skips = withoutChoreSkip(item, day);
  }
  return lifeUpdate(item, patch);
}

function completeTogether(list, day, backfill = false) {
  const pending = list.filter(r => !r.replacementCheck && (backfill ? !r.marks?.includes(day) : !lifeMarked(r, day)));
  if (!pending.length) return;
  return runAction(async () => {
    requireLifeSpace();
    if (pending.some(item => records.find(r => r.id === item.id)?.updated !== item.updated)) {
      throw new Error("打卡记录已变化，请刷新后再试。");
    }
    const updates = pending.map(item => ({ ...item, updated: Math.max(Date.now(),item.updated+1),
      marks: [...(item.marks || []),day] }));
    await persist(updates);
    if (group === "personal") lifeUndo = { day, updates, page: section, pack: selectedPack, backfill };
  });
}

function lifeUndoButton(day) {
  if (!lifeUndo || lifeUndo.day !== day || lifeUndo.page !== section) return "";
  if (section === "packing" && lifeUndo.pack !== selectedPack) return "";
  const { updates, backfill } = lifeUndo;
  const label = backfill ? shortDay(day) + " 已补 " : "已确认 ";
  const undo = button(label + updates.length + " 项 · 撤销", () => runAction(async () => {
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
  const purchase = item.category === "buy";
  const completed = purchase ? item.checked : Boolean(roomChoreMarked(item, day));
  const mark = el("input");
  mark.type = "checkbox";
  mark.checked = completed;
  if (isFitnessRoutine(item) && fitnessLog(day)) {
    mark.disabled = true;
    mark.title = "已记录训练，可在健身专区中修改";
  }
  mark.setAttribute("aria-label", (completed ? "取消完成 " : "完成 ") + item.title);
  mark.onchange = async () => {
    mark.disabled = true;
    try {
      if (purchase) await lifeUpdate(item, { checked: mark.checked });
      else await lifeToggle(item, day, mark.checked);
    } catch (error) {
      mark.checked = !mark.checked;
      mark.disabled = false;
      message($("#notice"), error.message);
    }
  };
  if (!item.replacementCheck) row.append(mark);
  const edit = button("", () => lifeEdit(item), "life-name");
  edit.title = "编辑 " + item.title;
  edit.append(el("span", "", item.title));
  const sub = [caption, washNote(item, day, new Date().toTimeString().slice(0, 5)), item.note].filter(Boolean).join(" · ");
  if (sub) edit.append(el("small", "", sub));
  row.append(edit);
  if (item.replacementCheck) row.append(replacementAction(item, day));
  if (item.related) row.append(button("清单", () => openPack(item.related, day), "life-link"));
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
      throw new Error("请选择生活清单文件，或粘贴完整的 JSON 内容。");
    }
    if (rows?.format === "life-adjust-v1") {
      const count = await applyLifeAdjustments(rows);
      lifeImportStatus = count ? "已调整 " + count + " 条生活记录。" : "这份调整已经生效。";
    } else {
      const count = await lifeImport(rows);
      lifeImportStatus = count ? "已导入 " + count + " 条生活记录。" : "清单已经导入过了。";
    }
    refreshView();
  });
  recordFields.append(el("p", "full", "普通清单只新增记录。作息调整文件会核对原值，再更新对应项目。"));
  const source = field("source", "从文件导入", "file", "", false, true);
  source.accept = ".json,.txt";
  const payload = field("payload", "生活清单 JSON", "textarea", "", false, true);
  payload.rows = 6;
  source.onchange = () => { payload.disabled = source.files.length > 0; };
  recordDialog.showModal();
}

function openPack(name, day = today) {
  packedDay = day === today ? "" : day;
  selectedPack = name;
  location.hash = "packing";
}
// A link can only append the exact pre-approved batch. Never accept arbitrary URL writes.
const approvedPackDigest = "1bbc047ce01436834722708fe64e1c948f2e1bf822ab92c53e3d5bac154500a0";
let packReceipt = "";
async function applyPackRequest(session) {
  const payload = packRequest;
  if (!payload || demo || group !== "personal" || section !== "packing" || !activeLogin(session)) return;
  if (payload.length > 4096 || await cloudDigest(encoder.encode(payload)) !== approvedPackDigest) {
    packRequest = "";
    packReceipt = "链接不完整或无效，未更改清单。";
    if (group === "personal" && section === "packing") renderPacking();
    return;
  }
  if (packRequest !== payload || !activeLogin(session) || group !== "personal" || section !== "packing") return;
  const bytes = Uint8Array.from(atob(payload.replaceAll("-", "+").replaceAll("_", "/")), c => c.charCodeAt(0));
  const [, name, ...titles] = JSON.parse(new TextDecoder().decode(bytes));
  const list = lifeItems("check").filter(r => r.section === name);
  let count = 0;
  if (!list.length) {
    packReceipt = "同步后没有找到原清单，未添加物品。";
  } else {
    const existing = new Set(list.filter(item => !item.onDay).map(item => item.title.trim()));
    const batch = titles.map((title, i) => ({
      title, section: name, category: "check", dayType: "上班日", cycle: "每日",
      sourceKey: "pack-" + approvedPackDigest + "-" + i,
    })).filter(row => !existing.has(row.title));
    count = await lifeImport(batch);
    if (group !== "personal" || !activeLogin(session)) return;
    selectedPack = name;
    packReceipt = count ? "已加入「" + name + "」" + count + " 项，上班日显示。" : "清单已处理，未重复添加。";
  }
  packRequest = "";
  if (section === "packing") renderPacking();
  return count;
}

function renderPacking() {
  const items = lifeItems("check");
  const names = [...new Set(items.map(r => r.section || "其他"))];
  if (!names.includes(selectedPack)) selectedPack = names[0] || "";
  const main = el("section", "life-page");
  if (packRequest || packReceipt) {
    const paused = packRequest && cloudStatus.startsWith("同步暂停");
    const status = el("p", "paper", paused ? cloudStatus : packRequest ? "同步后将自动加入清单，请稍候…" : packReceipt);
    if (paused) status.append(button("重试", () => syncCloud(), "life-link"));
    status.setAttribute("role", "status");
    main.append(status);
  }
  const day = packedDay || today;
  if (packedDay) main.append(button("回到今天", () => {
    packedDay = "";
    renderPacking();
  }, "life-link"));
  const tabs = el("div", "life-tabs");
  for (const name of names) {
    const tab = button(name, () => { selectedPack = name; renderPacking(); });
    tab.setAttribute("aria-pressed", String(name === selectedPack));
    tabs.append(tab);
  }
  main.append(tabs, packControls(day));
  const list = items.filter(r => (r.section || "其他") === selectedPack);
  const due = list.filter(item => lifeDue(item.cycle === "手动" ? { ...item, cycle: "每日" } : item, day));
  const left = due.filter(r => !lifeMarked(r,day));
  main.append(lifeHeading(shortDay(day) + (left.length ? " · 还差 " + left.length + " 件" : due.length ? " · 已备齐" : list.length ? " · 今天无需准备" : " · 新建一份清单"),
    "＋ 加到这份清单", () => lifeEdit({category:"check",section:selectedPack})));
  if (left.length) main.append(button("全部备齐",()=>completeTogether(left,day),"primary"));
  main.append(lifeUndoButton(day));
  main.append(...due.map(item => lifeRow(item, day)));
  main.append(...packTasks(day));
  const later = list.filter(item => !due.includes(item));
  if (later.length) main.append(lifeGroup("later-" + selectedPack, "其他日期", later.map(item =>
    button(item.title + " · " + lifeCycleLabel(item), () => lifeEdit(item), "life-link"))));
  if (left.length < due.length) main.append(button("重置本次勾选", async () => {
    if (!await ask("重置这份清单？", selectedPack + " · 仅清除本期勾选。", "重置")) return;
    await runAction(async () => {
      await persist(due.filter(item => lifeMarked(item, day)).map(item => ({
        ...item, marks: item.marks.filter(d => d !== lifeMarked(item, day)), updated: Date.now()
      })));
      lifeUndo = null;
    });
  }, "life-link"));
  results.replaceChildren(main);
}

function renderPantry() {
  results.replaceChildren(lifeStock(lifeItems("stock","buy")));
}

function renderHouse() {
  const day = pickedDay || today;
  const { monday, number } = lifeWeek(day);
  const main = el("section","life-page");
  const heading = lifeHeading("第 " + number + " 周 · " + (number % 2 ? "单周" : "双周"));
  const links = el("div", "chore-links");
  links.append(button("我的家", () => openRoom(null), "life-link"),
    button("全屋大扫除", () => { location.hash = "cleaning"; }, "life-link"),
    button("回到今天", () => goDay(today), "life-link"));
  heading.append(links);
  main.append(heading, lifeBulkTools("chore"));
  main.append(weekStrip());
  const tabs = el("div","life-tabs");
  for (const name of ["今天","本周","全部周期"]) {
    const tab = button(name === "今天" && pickedDay ? shortDay(day) : name, () => { houseFilter = name; renderHouse(); });
    tab.setAttribute("aria-pressed", String(houseFilter === name));
    tabs.append(tab);
  }
  main.append(tabs);
  const days = houseFilter === "本周" ? Array.from({length:7},(_,i)=>addDays(monday,i)) : [day];
  const groups = new Map();
  for (const item of lifeItems("chore")) {
    if (houseFilter === "本周" && dailyChoreCycles.includes(item.cycle)) {
      for (const date of days.filter(d => choreSlot(item, d))) {
        const key = shortDay(date) + " · 周" + "一二三四五六日"[lifeWeek(date).weekday - 1];
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(roomChoreRow(item, date, true));
      }
      continue;
    }
    if (houseFilter !== "全部周期" && !days.some(d => choreSlot(item, d))) continue;
    const key = houseFilter === "全部周期" ? item.cycle : item.section || lifeRoomNames(item)[0] || "家务";
    if (!groups.has(key)) groups.set(key,[]);
    groups.get(key).push(roomChoreRow(item, day, true));
  }
  if (!groups.size) main.append(el("p","","这段时间没有轮到的家务。"));
  for (const [key,rows] of groups) main.append(lifeGroup("house-"+key,key,rows,houseFilter !== "全部周期"));
  main.append(el("p","life-foot","每周从周一开始。周末任务可在本周提前完成。长期家务可选择固定周期或从上次完成起算，跳过不计为完成。"));
  results.replaceChildren(main);
}

function byLifeTime(a, b) {
  return (a.time || "24:00").localeCompare(b.time || "24:00");
}

function renderRoutines() {
  const page = el("section", "life-page routine-list");
  const items = lifeItems("routine").sort(byLifeTime);
  const day = pickedDay || today;
  const heading = lifeHeading(allRoutines ? "全部作息" : shortDay(day) + " · 周" + "一二三四五六日"[lifeWeek(day).weekday - 1],
    allRoutines ? "按日期看" : "全部规则", () => {
      allRoutines = !allRoutines;
      renderRoutines();
    });
  if (!allRoutines) heading.firstChild.after(dayModeControl(day));
  page.append(heading);
  if (!allRoutines) {
    page.append(weekStrip(), planBar(day));
    if (day <= today) page.append(lifeUndoButton(day), checkinStrip(day));
    if (pickedDay) page.append(button("回到今天", () => goDay(today), "life-link"));
  }
  function entry(item) {
    const row = button("", () => lifeEdit(item), "routine-edit");
    const text = el("span");
    text.append(el("strong", "", item.title), el("small", "", [lifeCycleLabel(item), !allRoutines && washNote(item, day, new Date().toTimeString().slice(0, 5))].filter(Boolean).join(" · ")));
    row.append(el("time", "", [item.time || "随时", item.endTime].filter(Boolean).join(" – ")), text, icon("right"));
    return row;
  }
  const visible = items.filter(item => allRoutines ? !["手动", "暂停"].includes(item.cycle) : lifeDue(item, day));
  if (!visible.length) page.append(el("p", "", "这天没有固定作息。"));
  page.append(...visible.map(entry));
  const optional = items.filter(item => item.cycle === "手动" && (allRoutines || dayMatches(item.dayType, day)));
  if (optional.length) page.append(lifeGroup("optional", "有空再做", optional.map(entry)));
  const paused = items.filter(item => item.cycle === "暂停");
  if (allRoutines && paused.length) page.append(lifeGroup("paused", "已暂停", paused.map(entry)));
  results.replaceChildren(page);
}

function lifeSchedule(items, day) {
  const panel = el("section", "life-schedule");
  panel.append(lifeHeading("全天作息", "管理作息", () => { location.hash = "routines"; }));
  const groups = new Map();
  for (const item of items) {
    const key = item.section || "其他";
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  }
  if (!groups.size) panel.append(el("p", "", "这天没有固定作息。"));
  for (const [key, entries] of groups) {
    const rows = entries.map(item => {
      const line = lifeRow(item, day);
      line.prepend(el("time", "", item.time || "随时"));
      if (item.route === "training") line.append(button("记录", () => editFitness(day), "life-link"));
      if (!lifeMarked(item, day) && item.route !== "gym") line.append(planAction(item, day));
      return line;
    });
    const count = entries.filter(r => lifeMarked(r, day)).length;
    const fold = lifeGroup("period-" + key, key, rows);
    if (count < entries.length) fold.append(button("整段完成", () => completeTogether(entries, day), "life-link"));
    fold.querySelector("summary small").textContent = count + " / " + rows.length;
    panel.append(fold);
  }
  const optional = lifeItems("routine").filter(r => r.cycle === "手动" && dayMatches(r.dayType, day));
  if (optional.length) panel.append(lifeGroup("daily-optional", "有空再做", optional.map(item => lifeRow(item, day))));
  return panel;
}

// Timed routines without an end stop taking priority at the next time slot.
function lifeSuggestions(plan, tasks, chores, clock) {
  const currentStart = plan.findLast(item => item.time && item.time <= clock)?.time;
  const due = item => !lifeMarked(item, today);
  const active = plan.filter(item => due(item) && item.time && item.time <= clock &&
    (item.endTime ? clock < item.endTime : item.time === currentStart));
  const later = plan.filter(item => due(item) && item.time > clock);
  const minutes = time => Number(time.slice(0, 2)) * 60 + Number(time.slice(-2));
  const soon = later.filter(item => minutes(item.time) - minutes(clock) <= 15);
  const ready = chores.filter(item => due(item) && !item.time);
  const scheduled = chores.filter(item => due(item) && item.time && item.time <= clock && (!item.endTime || item.endTime > clock));
  const timed = chores.filter(item => due(item) && item.time > clock);
  const urgent = tasks.filter(task => taskRank(task) <= 2);
  const planned = tasks.filter(task => taskRank(task) === 3);
  const mode = lifeDayMode(today);
  const atHome = mode === "休息日" || (mode === "正常上班" && clock >= "19:00");
  const flexible = plan.filter(item => due(item) && !item.time);
  const queue = [...active, ...scheduled, ...urgent, ...soon, ...planned];
  if (atHome && clock >= "08:00" && clock < "21:30") queue.push(...ready);
  queue.push(...[...later, ...timed].sort(byLifeTime), ...flexible, ...tasks);
  return [...new Set(queue)];
}

function focusCaption(item, clock) {
  if (item.kind === "todo") {
    if (item.due && item.due <= today) return item.due === today ? "今天截止" : shortDay(item.due) + " 已到期";
    if (item.timer || item.state === "进行中") return "正在进行";
    return item.priority === "高" ? "优先处理" : "生活待办";
  }
  const time = [item.time, item.endTime].filter(Boolean).join(" – ");
  if (item.time > clock) return "接下来　" + time;
  if (item.category === "chore") return "今天的家务";
  return time ? "现在　" + time : "有空时";
}

function lifeNote(item) {
  return (item.kind === "todo" ? item.text : item.note)?.trim();
}

function lifeHero(day, queue, item, clock) {
  const banner = el("header", "life-hero");
  const pic = el("img", "day-print");
  pic.src = "./lake.jpg";
  pic.alt = "";
  const caption = el("div", "life-caption");
  const date = new Intl.DateTimeFormat("zh-CN", {
    month: "long", day: "numeric", weekday: "long", timeZone: "UTC"
  }).format(new Date(day));
  const actions = el("div", "row-tools");
  const heading = el("h1");
  const stamp = el("small", "", date);
  caption.append(stamp, heading);
  if (item) {
    stamp.append(el("span", "", focusCaption(item, clock)));
    const inspect = button(item.title, () => preview(item));
    inspect.title = "查看详情";
    heading.append(inspect);
    const note = [washNote(item, day, clock), lifeNote(item)].filter(Boolean).join(" · ");
    if (note) caption.append(button(note, () => preview(item), "life-focus-note"));
    const done = button(item.replacementCheck ? "检查" : "完成", async () => {
      if (item.replacementCheck) return openReplacementCheck(item, day);
      done.disabled = true;
      lifeChoice = "";
      if (item.kind === "todo") {
        lifeUndo = null;
        await changeTodo(item, "已完成");
      } else await completeTogether([item], today);
      done.disabled = false;
    }, "primary");
    done.prepend(icon("check"));
    actions.append(done);
    if (item.related) actions.append(button("打开清单", () => openPack(item.related)));
    if (item.route === "training") actions.append(button("记录训练", () => editFitness(day)));
    if (item.kind === "life" && item.route !== "gym") actions.append(planAction(item, day));
    if (queue.length > 1) actions.append(button("换一件", () => {
      lifeChoice = queue[(queue.indexOf(item) + 1) % queue.length].id;
      renderLife();
    }));
  } else if (pickedDay) {
    heading.textContent = shortDay(day) + "的安排";
    actions.append(button("回到今天", () => goDay(today), "primary"),
      button("添加待办", () => editTodo(null, { plan: day })));
  } else {
    heading.textContent = "接下来，自由安排";
    actions.append(button("写日记", () => openEntry("logs"), "primary"),
      button("添加待办", () => editTodo(null, { plan: today })));
  }
  caption.append(actions);
  banner.append(pic, caption);
  return banner;
}

function lifeCapture(day) {
  const form = el("form", "life-capture");
  const hints = { inbox: "突然想到的事，先记下来", todo: "想在" + shortDay(day) + "做什么？", buy: "还缺什么？" };
  const type = selectBox("记录类型", [["inbox", "随手记"], ["todo", "待办"], ["buy", "待买"]], lifeDraft.kind, value => {
    lifeDraft.kind = value;
    input.placeholder = hints[value];
    input.focus();
  });
  const input = el("input");
  input.placeholder = hints[lifeDraft.kind];
  input.setAttribute("aria-label", "快速记录内容");
  input.autocomplete = "off";
  input.value = lifeDraft.text;
  input.required = true;
  input.oninput = () => {
    lifeDraft.text = input.value;
    input.setCustomValidity("");
  };
  const save = el("button", "primary", "记下");
  save.type = "submit";
  form.append(type, input, save);
  form.onsubmit = async event => {
    event.preventDefault();
    const title = input.value.trim();
    if (!title) {
      input.setCustomValidity("请先填写内容");
      input.reportValidity();
      return;
    }
    requireLifeSpace();
    const kind = type.value;
    const entry = { id: crypto.randomUUID(), group, kind, day: today, updated: Date.now(), files: [], title, text: title };
    save.disabled = type.disabled = input.disabled = true;
    try {
      if (kind === "todo") {
        await saveTodo({ ...entry, text: "", state: "未开始", priority: "中", plan: day, links: [], repeat: "不重复" });
      } else if (kind === "buy") {
        // Never guess between separately configured supplies with the same name.
        const matches = lifeItems("stock").filter(r => r.title.trim().toLowerCase() === title.toLowerCase());
        if (matches.length > 1) {
          lifeEdit({ category: "buy", title });
          recordDialog.addEventListener("close", () => {
            if (recordDialog.returnValue === "saved" && lifeDraft.text.trim() === title && group === "personal") {
              lifeDraft = { text: "", kind };
              if (section === "today") renderLife();
            }
          }, {once:true});
          return;
        }
        const existing = lifeItems("buy").find(r => !r.checked && r.title === title);
        if (existing) {
          input.setCustomValidity("已经在待买清单里了");
          input.disabled = false;
          input.reportValidity();
          return;
        }
        if (matches.length) entry.id = (await lifeBuy(matches[0])).id;
        else await persist([newLifeRecord({ category: "buy", title }, entry.id)]);
      } else await persist([entry]);
      if (group !== "personal") return;
      lifeDraft = { text: "", kind };
      lifeSaved = entry.id;
      if (section === "today") renderLife();
    } catch (error) {
      message($("#notice"), error.message);
    } finally {
      save.disabled = type.disabled = input.disabled = false;
    }
  };
  return form;
}

function lifeTimeline(day, plan, tasks, chores, current, clock) {
  const panel = el("aside", "life-timeline");
  const title = pickedDay ? "当天安排" : "稍后";
  const heading = lifeHeading(title, showSchedule ? "收起全天" : "全天作息", () => {
    showSchedule = !showSchedule;
    renderLife();
  });
  heading.firstChild.after(dayModeControl(day));
  heading.querySelector("button").setAttribute("aria-expanded", String(showSchedule));
  panel.append(heading);
  const later = [...plan, ...chores].filter(item => item !== current && item.time &&
    !lifeMarked(item, day) && (pickedDay || item.time >= clock || item.endTime > clock)).sort(byLifeTime);
  const slots = new Map();
  for (const item of later) {
    if (!slots.has(item.time)) slots.set(item.time, []);
    slots.get(item.time).push(item);
  }
  const next = [...slots.values(), ...tasks.filter(item => item !== current).map(item => [item])].slice(0, 3);
  if (!next.length) {
    const tomorrow = addDays(day, 1);
    const first = lifeItems("routine").filter(item => item.time && lifeDue(item, tomorrow)).sort(byLifeTime)[0];
    if (first && !pickedDay) {
      panel.append(button("明天 " + first.time + "　" + first.title, () => goDay(tomorrow), "life-next-day"));
    } else panel.append(el("p", "", "接下来没有定时安排。"));
  }
  for (const items of next) {
    const item = items[0];
    const row = button("", () => {
      if (items.length === 1) return preview(item);
      const list = el("div", "stack");
      for (const entry of items) {
        list.append(summaryRow(entry));
        if (entry.replacementCheck) list.append(replacementAction(entry, day));
      }
      const plain = items.filter(entry => !entry.replacementCheck);
      if (plain.length) list.append(button(plain.length === items.length ? "完成这个时段" : "完成其余 " + plain.length + " 项",
        () => completeTogether(plain, day), "primary"));
      showDrawer(shortDay(day) + "　" + item.time, list);
    }, "life-next");
    const label = el("span", "life-next-label");
    label.append(el("span", "", item.title));
    const note = [washNote(item, day, clock), lifeNote(item)].filter(Boolean).join(" · ");
    if (note) label.append(el("span", "life-next-note", note));
    row.append(el("time", "", item.time || "待办"), label);
    if (items.length > 1) row.append(el("small", "", "另 " + (items.length - 1) + " 件"));
    panel.append(row);
  }
  return panel;
}

function openShopping() {
  stockView.category = "buy";
  Object.assign(stockView.buy, { area: "", section: "", query: "" });
  location.hash = "pantry";
}

function lifeOverview(day, tasks, chores) {
  const overview = el("section", "life-overview");
  const shopping = lifeItems("buy").filter(item => !item.checked);
  const pending = chores.filter(item => !lifeMarked(item, day));
  const openHouse = () => {
    houseFilter = "今天";
    location.hash = "house";
  };
  const lists = [
    ["生活待办", tasks, "没有要赶的事", () => { location.hash = "todos"; }, () => editTodo(null, { plan: day })],
    ["家务", pending, "这天没有待做的家务", openHouse, () => lifeEdit({ category: "chore" })],
    ["待买", shopping, "没有要补的东西", openShopping, () => lifeEdit({ category: "buy" })],
  ];
  for (const [label, items, empty, open, add] of lists) {
    const column = el("section", "life-column");
    const header = el("div", "life-heading");
    const title = button("", open, "life-list-title");
    title.append(el("h2", "", label), el("small", "", items.length), icon("right"));
    const create = button("", add, "life-plus");
    create.setAttribute("aria-label", "添加" + label);
    create.title = "添加" + label;
    create.append(icon("plus"));
    header.append(title, create);
    column.append(header);
    if (!items.length) column.append(el("p", "", empty));
    for (const item of items.slice(0, 3)) {
      if (item.kind === "todo") {
        const row = el("div", "life-line");
        const tick = button("", () => changeTodo(item, "已完成"), "day-check");
        tick.setAttribute("aria-label", "完成 " + item.title);
        const inspect = button("", () => preview(item), "life-name");
        inspect.append(el("span", "", item.title));
        if (item.due || item.priority === "高") {
          const detail = item.due ? shortDay(item.due) + " 截止" : "高优先级";
          inspect.append(el("small", item.due && item.due < today ? "overdue" : "", detail));
        }
        row.append(tick, inspect);
        column.append(row);
      } else column.append(lifeRow(item, day, item.time));
    }
    if (items.length > 3) column.append(button("还有 " + (items.length - 3) + " 项", open, "life-link"));
    if (items === tasks) {
      const done = records.filter(r => r.kind === "todo" && r.done && r.completed === day);
      if (done.length) column.append(lifeGroup("done", "已完成", done.map(item => {
        const reopen = button("重新打开", () => changeTodo(item, "未开始"), "life-link");
        const row = el("div", "life-line");
        row.append(button(item.title, () => preview(item), "life-name"), reopen);
        return row;
      })));
    }
    overview.append(column);
  }
  return overview;
}

function lifeShortcuts(day, hour) {
  const shortcuts = el("div", "life-shortcuts");
  function add(label, glyph, action) {
    const control = button(label, action);
    control.prepend(icon(glyph));
    shortcuts.append(control);
  }
  const checklists = [...new Set(lifeItems("check").map(r => r.section).filter(Boolean))];
  const best = checklists.find(name => hour >= 18 ? /明日|睡前|明天/.test(name) : /通勤|出门/.test(name));
  add(best || "随身清单", "bag", () => openPack(best, day));
  add("我的家", "grid", () => openRoom(null));
  add("物资补货", "box", quickRestock);
  add("找东西", "search", () => {
    stockView.category = "stock";
    Object.assign(stockView.stock, { area: "", section: "", query: "", scope: "", unchecked: false });
    location.hash = "pantry";
  });
  add("写日记", "pencil", () => openEntry("logs", null, { day }));
  if (!pickedDay) add(hour >= 18 ? "晚间复盘" : "安排今天", "spark", () => launchBrief(hour >= 18 ? "wrap" : "plan"));
  return shortcuts;
}

function homeNotice(symbol, title, detail, action) {
  const line = button("", action, "home-notice");
  line.append(icon(symbol), el("strong", "", title), el("span", "", detail), icon("right"));
  return line;
}

function homeNotices(day) {
  const host = el("section", "home-notices");
  const cards = el("div", "home-wallet-notices");
  host.append(el("h2", "", "今日通知"), cards);
  fitnessHomeNotices(host, day);
  walletHomeNotices(cards, day).catch(() => {
    if (cards.isConnected && group === "personal" && section === "today" && activeLogin(cloudSession)) {
      cards.append(homeNotice("wallet", "暂时无法读取到期提醒", "查看卡包", () => { location.hash = "wallet"; }));
    }
  });
  return host;
}

function renderLife() {
  const day = pickedDay || today;
  const now = new Date();
  const clock = now.toTimeString().slice(0, 5);
  if (clock !== lifeClock) {
    lifeClock = clock;
    lifeChoice = "";
  }
  const plan = lifeItems("routine").filter(r => lifeDue(r, day)).sort(byLifeTime);
  const chores = lifeItems("chore").filter(r => lifeDue(r, day)).sort(byLifeTime);
  const tasks = plannedTasks().filter(r => pickedDay ? r.plan === day || r.due === day : taskRank(r) < 5);
  const queue = pickedDay ? [] : lifeSuggestions(plan, daySettings(day).low ? [] : tasks, chores, clock);
  const wrap = el("section", "life-home");
  if (day === today) wrap.append(homeNotices(day));
  const current = queue.find(item => item.id === lifeChoice) || queue[0];
  const lead = el("div", "life-lead");
  lead.append(lifeHero(day, queue, current, clock), lifeTimeline(day, plan, tasks, chores, current, clock));
  wrap.append(lead);
  const undo = lifeUndoButton(day);
  if (undo) wrap.append(undo);
  if (day <= today) wrap.append(checkinStrip(day));
  wrap.append(planBar(day), weekStrip());
  if (showSchedule) wrap.append(lifeSchedule(plan, day));
  wrap.append(lifeDigest(day), lookPreview(day, clock), lifeOverview(day, tasks, chores), lifeCapture(day));
  const saved = records.find(r => r.id === lifeSaved);
  if (saved) {
    const label = saved.kind === "todo" ? "已添加待办" : saved.kind === "life" ? "已加入待买" : "已保存随手记";
    const receipt = button(label + " · 查看", () => preview(saved), "life-link");
    receipt.setAttribute("aria-live", "polite");
    wrap.append(receipt);
  }
  wrap.append(lifeShortcuts(day, now.getHours()));
  const footer = el("div", "life-footer");
  footer.append(button("导入生活清单", lifeImportDialog, "life-link"));
  if (lifeImportStatus) {
    const status = el("span", "life-link", lifeImportStatus);
    status.setAttribute("role", "status");
    footer.append(status);
  }
  const count = records.filter(r => r.kind === "life").length;
  if (count) footer.append(el("small", "", "生活资料共 " + count + " 条"));
  wrap.append(footer);
  results.replaceChildren(wrap);
}

let lifeClock = "";
setInterval(() => {
  if (group !== "personal" || document.hidden || $("dialog[open]") || document.activeElement.matches("input,textarea,select")) return;
  const clock = new Date().toTimeString().slice(0, 5);
  if (lifeClock === clock) return;
  if (section === "today" && !pickedDay) renderLife();
  if (section === "checkins") renderCheckins();
  if (section === "routines" && !pickedDay && !allRoutines) renderRoutines();
}, 30000);
