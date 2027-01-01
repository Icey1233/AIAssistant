"use strict";

// The selection stores the original IDs and draft names across filters. All
// other edits are opt-in. Preview and save use the same stock transition.
function bulkStockPatch(item, draftName, edits) {
  const title = draftName === item.title ? item.title : draftName.trim();
  const fail = reason => { throw new Error("「" + item.title + "」" + reason); };
  if (!title) fail("的名称不能为空。");
  const patch = {};
  if (title !== item.title) patch.title = title;
  for (const [key,value] of Object.entries(edits.values)) {
    if (value !== (item[key] ?? (key === "wish" ? false : ""))) patch[key] = value;
  }
  if (edits.roomAction) {
    const before = lifeRoomNames(item);
    const after = edits.roomAction === "add" ? [...new Set([...before,...edits.rooms])] :
      edits.roomAction === "remove" ? before.filter(name => !edits.rooms.includes(name)) : edits.rooms;
    if (before.length !== after.length || after.some(name => !before.includes(name))) {
      patch.areas = after;
      patch.area = after[0] || "";
    }
  }
  const next = {...item,...patch};
  if (edits.values.stockState && !next.stockType) fail("需要先选为消耗品或耐用品才能设置库存。");
  if (next.wish && (edits.values.stockState || edits.values.inspectCycle || edits.values.supplyMode)) {
    fail("为未来添置，请先改为常备物资或取消库存和补货设置。");
  }
  if (!next.wish && next.stockState === "low" && next.stockType !== "consumable") {
    fail("只有消耗品可以标为即将用完，请同时调整类型或库存。");
  }
  if (edits.values.inspectCycle && next.stockType !== "consumable") fail("需要先选为消耗品才能设置检查频率。");
  if (patch.supplyMode === "prep" && !kitchenSupply(next)) fail("只有厨房物资可以改为自己准备。");
  return patch;
}

function checkBulkStockNames(changes) {
  const nextById = new Map(changes.map(({item,patch}) => [item.id,{...item,...patch}]));
  const names = new Map();
  for (const item of lifeItems("stock")) {
    const next = nextById.get(item.id) || item;
    const key = batchName(next.title);
    const existing = names.get(key) || [];
    for (const other of existing) {
      // Existing, intentionally separate copies can keep their names. Reject
      // a new collision, including linking two copies to the same room.
      const overlapping = lifeRoomNames(next).filter(name => lifeRoomNames(other.next).includes(name));
      if (batchName(item.title) !== key || batchName(other.item.title) !== key ||
          overlapping.some(name => !lifeRoomNames(item).includes(name) || !lifeRoomNames(other.item).includes(name))) {
        throw new Error("「" + next.title + "」与另一件物资重名，请调整名称或房间。若要共用，请关联现有物资。");
      }
    }
    existing.push({item,next});
    names.set(key,existing);
  }
}

function bulkStockPreview(changes) {
  checkBulkStockNames(changes);
  const pending = new Map(lifeItems("buy").filter(r => r.stockId && !r.checked).map(r => [r.stockId,r]));
  return changes.map(({item,patch}) => {
    const next = supplyChange(item,patch);
    const linked = stockRelatedChange(item,next,Boolean(patch.stockState));
    const order = pending.get(item.id);
    const fields = [];
    const diff = (label, from, to) => {
      if (from !== to) fields.push(label + "　" + (from || "未设置") + " → " + (to || "未设置"));
    };
    const oldRooms = lifeRoomNames(item), newRooms = lifeRoomNames(next);
    const removed = oldRooms.filter(name => !newRooms.includes(name));
    diff("房间", oldRooms.join("、"), newRooms.join("、"));
    diff("类型", stockTypes[item.stockType], stockTypes[next.stockType]);
    diff("配置", item.wish ? "未来添置" : "常备", next.wish ? "未来添置" : "常备");
    diff("库存", stockLabel(item), stockLabel(next));
    for (const [key,label] of [["section","分组"],["place","位置"],["note","备注"]]) {
      if (key in patch) diff(label,item[key],next[key]);
    }
    if (item.useFirst && !next.useFirst) fields.push("取消优先吃掉");
    if ("supplyMode" in patch || supplyModeOf(next) !== supplyModeOf(item)) {
      fields.push("补充方式　" + supplyModes[supplyModeOf(next)]);
    }
    if (isRoomConsumable(next) && ("inspectCycle" in patch || !isRoomConsumable(item) || supplyCycleLabel(next) !== supplyCycleLabel(item))) {
      fields.push("检查频率　" + supplyCycleLabel(next));
    }
    if (inspectionDay(next) !== inspectionDay(item)) fields.push("记为本周已检查");
    const addsPurchase = linked?.category === "buy" && !order;
    let impact = "";
    if (addsPurchase) impact = "加入待买";
    else if (order) impact = linked ? "同步待买名称为「" + linked.title + "」" : "保留待买「" + order.title + "」";
    else if (linked?.kind === "todo") impact = "生成备菜待办「" + linked.title + "」";
    else if (pendingSupplyPrep(item)) impact = "保留原备菜待办";
    return {id:item.id, title:item.title, name:next.title, rooms:patch.areas ? "" : oldRooms.join("、") || "未分房间", fields, impact, addsPurchase,
      lostLink:removed.length > 0 && (!newRooms.length || oldRooms.length > 1)};
  });
}

function openBulkStockEdit(area = "") {
  requireLifeSpace();
  const items = lifeItems("stock");
  const rooms = roomCatalog().map(r => r.title);
  const selected = new Map();
  let preview, changes, confirmRooms;
  beginDialog("批量编辑物资", "预览更改", async () => {
    try {
      return await apply();
    } catch (error) {
      message(editorError,error.message);
      editorError.scrollIntoView({block:"nearest"});
      return false;
    }
  });
  async function apply() {
    requireLifeSpace();
    if (preview) {
      if (confirmRooms && !confirmRooms.checked) throw new Error("请先核对将解除的房间关联，或返回调整。");
      if (JSON.stringify(preview) !== JSON.stringify(bulkStockPreview(changes))) {
        throw new Error("待买或关联信息已变化，请返回重新预览。");
      }
      await saveSupplyBatch(changes);
      return;
    }
    if (!selected.size) throw new Error("请先勾选要编辑的物资。");
    const edits = readEdits();
    changes = items.filter(item => selected.has(item.id))
      .map(item => ({item,patch:bulkStockPatch(item,selected.get(item.id),edits)}))
      .filter(({patch}) => Object.keys(patch).length);
    if (!changes.length) throw new Error("所选物资没有变化，请改名或选择要修改的字段。");
    preview = bulkStockPreview(changes);
    showPreview();
    return false;
  }
  const submit = recordForm.querySelector('[type="submit"]');
  const body = el("div","full bulk-stock");
  const edit = el("div","bulk-stock-edit"), summary = el("div","bulk-stock-preview");
  summary.hidden = true;
  body.append(edit,summary);
  body.oninput = () => message(editorError);
  recordFields.append(body);

  const pick = el("section","bulk-stock-pick");
  const count = el("small");
  count.setAttribute("role","status");
  const query = el("input");
  query.type = "search";
  query.placeholder = "搜索名称、位置或备注";
  query.setAttribute("aria-label","搜索待编辑物资");
  const room = selectBox("筛选房间",[["","全部房间"],...rooms],area);
  const groupBox = selectBox("筛选分组",[],"");
  const scope = selectBox("筛选物资",[["","全部物资"], ...Object.entries(stockTypes), ["unset","待设置"],
    ["ready","已有"], ["low","即将用完"], ["empty","缺少 / 已用完"], ["wish","未来添置"],["selected","仅看已选"]],"");
  const filters = el("div","bulk-stock-filters");
  filters.append(room,groupBox,scope,query);
  const actions = el("div","bulk-stock-actions");
  const list = el("div","bulk-stock-list");
  pick.append(el("h3","","选择物资"),filters,actions,list);
  const inRoom = item => !room.value || lifeRoomNames(item).includes(room.value);
  function groups() {
    const values = new Set(items.filter(inRoom).map(item => item.section).filter(Boolean));
    options(groupBox,[["","全部分组"],...values],"");
  }
  let visible;
  function counter() {
    const hidden = selected.size - visible.filter(item => selected.has(item.id)).length;
    count.textContent = "当前 " + visible.length + " 项 · 已选 " + selected.size + " 项" + (hidden ? "（含筛选外 " + hidden + " 项）" : "");
    refreshModes();
  }
  function draw() {
    const words = batchName(query.value).split(/\s+/).filter(Boolean);
    visible = items.filter(item => {
      if (!inRoom(item) || (groupBox.value && groupBox.value !== item.section)) return false;
      if (scope.value === "selected" && !selected.has(item.id)) return false;
      if (scope.value === "wish" && !item.wish) return false;
      if (["ready","low","empty"].includes(scope.value) && stockStatus(item) !== scope.value) return false;
      if (scope.value === "unset" && item.stockType && (item.wish || stockStatus(item))) return false;
      if (Object.hasOwn(stockTypes,scope.value) && item.stockType !== scope.value) return false;
      const text = batchName([item.title,item.note,item.place,item.section,...lifeRoomNames(item)].join(" "));
      return words.every(word=>text.includes(word));
    });
    list.replaceChildren();
    if (!visible.length) list.append(el("p","","这个范围内没有物资。"));
    for (const item of visible) {
      const row = el("div","bulk-stock-item");
      const label = el("label","check-field");
      const check = el("input");
      check.type = "checkbox";
      check.checked = selected.has(item.id);
      check.setAttribute("aria-label","选择 " + item.title);
      const description = el("span");
      description.append(el("strong","",item.title),el("small","",[lifeRoomNames(item).join("、") || "未分房间",
        item.section, item.place, stockTypes[item.stockType] || "未分类型", stockLabel(item)].filter(Boolean).join(" · ")));
      label.append(check,description);
      const name = el("input");
      name.type = "text";
      name.value = selected.get(item.id) ?? item.title;
      name.setAttribute("aria-label","改名 " + item.title);
      name.oninput = () => { check.checked = true; selected.set(item.id,name.value); counter(); };
      check.onchange = () => {
        if (check.checked) selected.set(item.id,name.value);
        else {
          selected.delete(item.id);
          name.value = item.title;
          if (scope.value === "selected") draw();
        }
        counter();
      };
      row.append(label,name);
      list.append(row);
    }
    list.scrollTop = 0;
    counter();
  }
  actions.append(button("全选当前", () => {
    for (const item of visible) if (!selected.has(item.id)) selected.set(item.id,item.title);
    draw();
  },"life-link"),button("取消当前", () => {
    for (const item of visible) selected.delete(item.id);
    draw();
  },"life-link"),button("清空选择", () => { selected.clear(); draw(); },"life-link"),count);
  room.onchange = () => { groups(); draw(); };
  query.oninput = groupBox.onchange = scope.onchange = draw;

  const settings = el("section","bulk-stock-settings");
  const grid = el("div","bulk-stock-grid");
  settings.append(el("h3","","统一修改"),el("p","","只改已选物资。逐行改名会自动选中，取消勾选可撤回该行。"),grid);
  const fields = new Map();
  function choice(key,label,choices) {
    const wrap = el("label","",label);
    const select = selectBox(label,[["","保持原值"],...choices],"");
    wrap.append(select);
    grid.append(wrap);
    fields.set(key,select);
  }
  choice("stockType","物资类型",Object.entries(stockTypes));
  choice("stockState","库存状态",[["ready","已有"],["low","即将用完"],["empty","缺少 / 已用完"]]);
  choice("wish","配置",[["regular","常备物资"],["wish","未来添置"]]);
  choice("inspectCycle","检查频率",Object.entries(supplyCycles));
  choice("supplyMode","补充方式",Object.entries(supplyModes));
  function refreshModes() {
    const mode = fields.get("supplyMode");
    const kitchen = selected.size ? items.every(item=>!selected.has(item.id) || kitchenSupply(item)) : !room.value || room.value === "厨房";
    mode.querySelector('[value="prep"]').hidden = mode.value !== "prep" && !kitchen;
  }
  fields.get("supplyMode").onchange = refreshModes;
  const roomAction = selectBox("房间操作",[["","保持原值"],["add","增加房间"],["remove","移除房间"],["replace","替换全部房间"]],"");
  const actionLabel = el("label","","房间操作");
  actionLabel.append(roomAction);
  grid.append(actionLabel);
  const chooser = el("div","bulk-stock-rooms");
  const boxes = rooms.map(name=>{
    const label = el("label","check-field",name);
    const box = el("input");
    box.type = "checkbox";
    box.value = name;
    label.prepend(box);
    chooser.append(label);
    return box;
  });
  const extra = el("input");
  extra.type = "text";
  extra.placeholder = "或输入一个新房间";
  extra.setAttribute("aria-label","新房间名");
  chooser.append(extra);
  chooser.hidden = true;
  roomAction.onchange = () => {
    chooser.hidden = !roomAction.value;
    extra.hidden = roomAction.value === "remove";
  };
  grid.append(chooser);
  const textFields = new Map();
  for (const [key,label] of [["section","分组"],["place","存放位置"],["note","备注"]]) {
    const wrap = el("div","bulk-stock-text");
    const input = el(key === "note" ? "textarea" : "input");
    input.placeholder = "留空保持原值";
    input.setAttribute("aria-label",label);
    const clear = el("input");
    clear.type = "checkbox";
    clear.setAttribute("aria-label","清空" + label);
    clear.onchange = () => {input.disabled = clear.checked;};
    const remove = el("label","check-field","清空");
    remove.prepend(clear);
    wrap.append(el("span","",label),remove,input);
    grid.append(wrap);
    textFields.set(key,{input,clear});
  }
  function readEdits() {
    const values = {};
    for (const [key,field] of fields) {
      if (field.value) values[key] = key === "wish" ? field.value === "wish" : field.value;
    }
    for (const [key,{input,clear}] of textFields) {
      if (clear.checked) values[key] = "";
      else if (input.value.trim()) values[key] = input.value.trim();
    }
    const names = new Set(boxes.filter(box=>box.checked).map(box=>box.value));
    if (roomAction.value !== "remove" && extra.value.trim()) names.add(extra.value.trim());
    if (roomAction.value && !names.size) throw new Error("请先选择要操作的房间。");
    return {values,roomAction:roomAction.value,rooms:[...names]};
  }
  function showPreview() {
    edit.hidden = true;
    summary.hidden = false;
    summary.replaceChildren();
    const added = preview.filter(r => r.addsPurchase).length;
    const heading = el("div","bulk-stock-actions");
    heading.append(el("strong","","已选 " + selected.size + " 项 · 将修改 " + changes.length + " 项 · 新增待买 " + added + " 项"),
      button("返回调整",() => {
        preview = null;
        summary.hidden = true;
        edit.hidden = false;
        submit.textContent = "预览更改";
        message(editorError);
        recordDialog.scrollTop = 0;
      },"life-link"));
    summary.append(heading);
    confirmRooms = null;
    if (preview.some(r=>r.lostLink)) {
      const warn = el("label","check-field bulk-stock-warn","确认移除下列共用房间或最后一个房间的关联");
      confirmRooms = el("input");
      confirmRooms.type = "checkbox";
      warn.prepend(confirmRooms);
      summary.append(warn);
    }
    for (const row of preview) {
      const line = el("div","bulk-stock-change");
      line.append(el("strong","",row.title === row.name ? row.title : row.title + " → " + row.name));
      if (row.impact) line.append(el("span","",row.impact));
      if (row.rooms) line.append(el("small","",row.rooms));
      for (const field of row.fields) line.append(el("small","",field));
      if (row.lostLink) line.classList.add("bulk-stock-unlink");
      summary.append(line);
    }
    submit.textContent = "确认保存 " + changes.length + " 项";
    message(editorError);
    recordDialog.scrollTop = 0;
  }
  edit.append(pick,settings);
  groups();
  draw();
  recordDialog.showModal();
}
