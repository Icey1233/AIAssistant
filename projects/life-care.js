"use strict";

// A maintenance target and the supplies used for a job have separate roles.
// In particular, buying a spare never resets the date of the last replacement.
function choreSupplyFields(item, rolling) {
  const stock = lifeItems("stock").filter(s => !s.wish);
  const byId = new Map(stock.map(s => [s.id, s]));
  const area = recordFields.querySelector('[name="area"]');
  const cycle = recordFields.querySelector('[name="cycle"]');
  const selected = new Set(item.requiredStockIds || []);
  const target = field("maintenanceId", "关联维护物资", [], "", false, true);
  target.setAttribute("aria-label", "关联维护物资");
  const replace = field("replacementCheck", "到期先检查，确认更换后再计时", "checkbox", !!item.replacementCheck, false, true);
  const hint = el("small", "full care-hint", "适合牙刷、滤芯等。更换检查按月或更长周期安排，单纯买到备用品不计为更换。");
  const history = item.marks?.length && field("reuseHistory", "确认将原有的完成日期沿用为这件物品的更换日期", "checkbox", false, false, true);
  function checkHistory() {
    if (!history) return;
    const needed = replace.checked && (!item.replacementCheck || item.maintenanceId !== target.value);
    history.parentElement.hidden = !needed;
    history.checked = false;
  }
  target.onchange = checkHistory;
  const panel = el("details", "full care-picker");
  const summary = el("summary");
  const search = el("input");
  search.type = "search";
  search.placeholder = "搜索全屋物资";
  search.setAttribute("aria-label", search.placeholder);
  const list = el("div", "care-options");
  panel.append(summary, search, list);
  recordFields.append(hint, panel);
  const label = s => [s.title, lifeRoomNames(s).join("、"), s.place].filter(Boolean).join(" · ");
  const local = s => !area.value.trim() || lifeRoomNames(s).includes(area.value.trim());
  function targetChoices(id) {
    const rows = stock.filter(s => local(s) || s.id === id).map(s => [s.id, label(s)]);
    if (id && !byId.has(id)) rows.push([id, "原关联物资已移出"]);
    options(target, [["", "无"], ...rows], id);
  }
  function count() {
    summary.textContent = selected.size ? "家务所需物资 · " + selected.size + " 件" : "选择家务所需物资";
  }
  function draw() {
    count();
    list.replaceChildren();
    const q = search.value.toLowerCase().trim();
    const ids = new Set([...selected, ...stock.filter(s => local(s) || q).map(s => s.id)]);
    for (const id of ids) {
      const s = byId.get(id);
      const name = s ? label(s) : "原物资已移出 · 取消勾选可解除关联";
      if (q && !name.toLowerCase().includes(q)) continue;
      const wrap = el("label", "check-field");
      const box = el("input");
      box.type = "checkbox";
      box.checked = selected.has(id);
      box.onchange = () => {
        if (box.checked) selected.add(id);
        else selected.delete(id);
        count();
      };
      wrap.append(box, el("span", "", name));
      list.append(wrap);
    }
    if (!list.childElementCount) list.append(el("small", "", "没有匹配的物资，可以先在房间内添加。"));
  }
  function updateMode() {
    const checking = replace.checked;
    checkHistory();
    hint.hidden = !checking;
    target.required = checking;
    for (const opt of cycle.options) {
      opt.disabled = checking && !rollingChoreCycles.includes(opt.value) && opt.value !== "暂停";
    }
    if (checking && cycle.selectedOptions[0]?.disabled) cycle.value = "每季度";
    cycle.onchange();
    if (checking) {
      rolling.checked = true;
      rolling.disabled = true;
    }
  }
  replace.onchange = updateMode;
  cycle.addEventListener("change", () => {
    if (replace.checked) rolling.disabled = true;
  });
  area.addEventListener("input", () => {
    targetChoices(target.value);
    if (panel.open) draw();
  });
  search.oninput = draw;
  panel.ontoggle = () => { if (panel.open) draw(); };
  targetChoices(item.maintenanceId || "");
  count();
  updateMode();
  return data => {
    if (history && !history.parentElement.hidden && !history.checked) {
      throw Error("请确认是否沿用原打卡，或单独新增更换检查以保留原有历史。");
    }
    if (replace.checked && data.cycle !== "暂停") data.rolling = true;
    if (replace.checked || item.replacementCheck) data.replacementCheck = replace.checked;
    else delete data.replacementCheck;
    if (selected.size || item.requiredStockIds) data.requiredStockIds = [...selected];
    if (!data.maintenanceId && !item.maintenanceId) delete data.maintenanceId;
  };
}

function chorePreparation(chores) {
  const supplies = new Map();
  const byId = new Map(lifeItems("stock").map(item => [item.id, item]));
  const pending = lifeItems("buy").filter(p => !p.checked);
  const queued = new Set(pending.map(p => p.stockId));
  for (const task of chores) {
    for (const id of task.requiredStockIds || []) {
      const item = byId.get(id);
      if (!supplies.has(id)) {
        const state = !item || item.wish ? "需重新关联" : queued.has(id) ? "已在待买" :
          ({ ready:"已有", empty:"缺少", low:"快用完" }[stockStatus(item)] || "待确认");
        supplies.set(id, { item, state, tasks:[] });
      }
      supplies.get(id).tasks.push(task);
    }
  }
  return { rows:[...supplies.values()], pending };
}

function showChoreSupplies(chores) {
  const { rows, pending } = chorePreparation(chores);
  const body = el("section", "life-rooms care-drawer");
  const openBuy = () => { drawer.close(); openShopping(); };
  for (const { item, tasks, state } of rows) {
    const line = el("div", "care-needed");
    line.append(el("small", "", tasks.map(t => t.title).join("、") + " · " + state));
    if (state === "需重新关联") {
      for (const task of tasks) line.append(button("编辑关联 · " + task.title, () => {
        drawer.close();
        lifeEdit(task);
      }, "life-link"));
    } else line.append(stockItemRow(item, pending, openBuy));
    body.append(line);
  }
  if (rows.some(r => /次氯酸钠|含氯消毒剂|84消毒液/.test(r.item?.title))) {
    body.prepend(el("p", "care-caution", "含氯消毒剂请按标签单独使用并通风，不要与洁厕灵或其他清洁剂混用。"));
  }
  showDrawer("家务所需物资", body);
}

function appendChoreSupplies(row, item, day) {
  if (!item.requiredStockIds?.length || day !== today || roomChoreMarked(item, day) || choreSkipped(item, day)) return;
  const action = button("所需物资", () => showChoreSupplies([item]), "life-link");
  action.setAttribute("aria-label", item.title + " · 所需物资");
  row.classList.add("care-linked");
  row.append(action);
}

function appendRoomPreparation(parent, chores) {
  const todo = chores.filter(c => c.requiredStockIds?.length && !roomChoreMarked(c, today) && !choreSkipped(c, today));
  if (!todo.length) return;
  const { rows } = chorePreparation(todo);
  const attention = rows.filter(r => r.state !== "已有");
  const block = el("div", "care-preflight");
  const count = (name) => attention.filter(r => r.state === name).length;
  const summary = ["缺少", "快用完", "已在待买", "待确认", "需重新关联"]
    .filter(count).map(name => name + " " + count(name)).join(" · ");
  block.append(button("本周家务用具 · " + (summary || "已备齐"), () => showChoreSupplies(todo), "life-link"));
  for (const { item, tasks, state } of attention) {
    if (state === "待确认" || !item) continue;
    block.append(el("small", "", tasks.map(t => t.title).join("、") + " · " + item.title + " " + state));
  }
  parent.append(block);
}

// Isolated local preview only. These fixtures never enter a personal workspace.
function sampleBathroom() {
  const room = "卫生间";
  const add = (category, title, fields) => newLifeRecord({ category, title, area:room, ...fields });
  const supply = (title, section, stockType, stockState = "ready", more = {}) =>
    add("stock", title, {section, stockType, stockState, ...more});
  const brush = supply("牙刷", "口腔护理", "consumable");
  const towels = supply("浴巾", "洗浴用品", "durable");
  const cleaner = supply("洗衣机清洗剂", "衣物清洁", "consumable", "empty");
  const paper = supply("厕纸", "如厕用品", "consumable", "low");
  const tool = supply("马桶刷", "清洁用具", "durable");
  const gel = supply("洁厕灵", "清洁用具", "consumable");
  return [
    add("room", room, {note:"本地示例 · 可试用换洗、更换检查和补货，刷新后还原。"}),
    brush, towels, cleaner, paper, tool, gel,
    supply("湿厕纸", "如厕用品", "consumable"),
    supply("洗发水", "洗浴用品", "consumable"), supply("替换花洒过滤件", "洗浴用品", "consumable"),
    supply("垃圾袋", "清洁用具", "consumable", "ready", {areas:[room,"厨房"], inspections:[today]}),
    supply("马桶垫", "如厕用品", "durable", "", {wish:true, stockState:undefined}),
    add("buy", paper.title, {stockId:paper.id, checked:false}),
    add("chore", "卫生间收尾", {cycle:"每日", sourceKey:"bathroom-task-close"}),
    add("chore", "清洗浴巾", {cycle:"周末", maintenanceId:towels.id}),
    add("chore", "清洁马桶", {cycle:"周末", requiredStockIds:[tool.id,gel.id]}),
    add("chore", "清洁洗衣机", {cycle:"每月", rolling:true, requiredStockIds:[cleaner.id]}),
    add("chore", "检查牙刷是否需要更换", {cycle:"每季度", rolling:true, maintenanceId:brush.id, replacementCheck:true}),
  ];
}
