"use strict";

// All edits stay in the dialog until a second, explicit confirmation. Retain
// the versions we opened so a sync or another tab cannot be overwritten.
function openSupplyAudit(area = "") {
  requireLifeSpace();
  const rows = lifeItems("stock").filter(r => !r.wish && (!area || lifeRoomNames(r).includes(area)));
  const drafts = new Map();
  const unconfirmed = r => !r.stockType || !stockStatus(r);
  const states = { ready:"已有", low:"即将用完", empty:"缺少", wish:"未来添置" };
  const title = area ? area + " · 集中盘点" : "集中盘点";
  let previewing = false;
  let changes;
  beginDialog(title, "预览更改", async () => {
    if (previewing) {
      await saveSupplyBatch(changes);
      return;
    }
    changes = [];
    for (const item of rows) {
      const draft = drafts.get(item.id);
      if (!draft) continue;
      const patch = {};
      if (draft.type && draft.type !== item.stockType) patch.stockType = draft.type;
      if (draft.state === "wish") patch.wish = true;
      else if (draft.state) patch.stockState = draft.state;
      if (draft.mode !== supplyModeOf(item)) patch.supplyMode = draft.mode;
      if (draft.type === "consumable" && (draft.cycle !== supplyCycleOf(item) || draft.customCycle)) patch.inspectCycle = draft.cycle;
      if (!patch.wish && (draft.state || item.stockState) === "low" && draft.type !== "consumable") throw new Error("「" + item.title + "」需要选消耗品才能标为即将用完。");
      if (!Object.keys(patch).length) continue;
      changes.push({item,patch});
    }
    if (!changes.length) throw new Error("请先勾选要盘点的物资并选择状态、类型或规则。");
    overview.replaceChildren();
    const summary = el("p", "", "仅保存下列 " + changes.length + " 项。其他物资、原备注和历史核对记录保持不变。");
    overview.append(summary, button("返回调整", () => setPreview(false), "life-link"));
    for (const {item,patch} of changes) {
      const next = {...item, ...patch};
      const notes = [next.wish ? states.wish : states[next.stockState] || "状态待设置", stockTypes[next.stockType] || "未分类型"];
      if (!next.wish) {
        notes.push(supplyModes[supplyModeOf(next)]);
        if (isRoomConsumable(next)) notes.push(supplyCycles[supplyCycleOf(next)]);
      }
      const queued = lifeItems("buy").some(r=>r.stockId === item.id && !r.checked);
      if (queued) notes.push("保留原待买");
      else if (pendingSupplyPrep(item)) notes.push("保留原备菜");
      else if (["low","empty"].includes(stockStatus(next)) &&
          (patch.stockState || supplyModeOf(item) !== supplyModeOf(next))) {
        if (supplyModeOf(next) === "regular") notes.push("加入待买");
        if (supplyModeOf(next) === "prep") notes.push("加入备菜");
      }
      const line = el("div", "audit-preview");
      line.append(el("strong","",item.title),el("small","", [lifeRoomNames(item).join("、"), ...notes].filter(Boolean).join(" · ")));
      overview.append(line);
    }
    setPreview(true);
    return false;
  });
  const submit = recordForm.querySelector('[type=submit]');
  const body = el("div","supply-audit full");
  const edit = el("div","audit-edit");
  const overview = el("div","audit-confirm");
  overview.hidden = true;
  body.append(edit, overview);
  recordFields.append(body);
  const dimensions = selectBox("盘点顺序", [["section","按分组"],["place","按存放位置"]],"section", ()=>{updateGroups(); draw();});
  const group = selectBox("盘点区域", [], "", draw);
  const scope = selectBox("盘点范围",[["new","待确认类型或状态"],["all","全部物资"],["due","本周待查"]],
    rows.some(unconfirmed) ? "new" : "all",draw);
  const query = el("input");
  query.type = "search";
  query.placeholder = "搜索物资";
  query.setAttribute("aria-label","搜索盘点物资");
  query.oninput = draw;
  const filters = el("div","audit-filters");
  filters.append(scope,query,dimensions,group);
  const tools = el("div","audit-tools");
  const counter = el("small");
  counter.setAttribute("role","status");
  const list = el("div","audit-list");
  const visible = () => rows.filter(item => (!group.value || groupName(item) === group.value) &&
    (scope.value === "all" || (scope.value === "new" ? unconfirmed(item) : needsInspection(item))) &&
    [item.title,item.section,item.place,...lifeRoomNames(item)].join(" ").includes(query.value.trim()));
  const groupName = item => item[dimensions.value] || (dimensions.value === "place" ? "未填位置" : "未分组");
  function updateGroups() {
    const names = [...new Set(rows.map(groupName))];
    options(group,[["","全部区域"],...names],"");
  }
  function setPreview(value) {
    previewing = value;
    edit.hidden = value;
    overview.hidden = !value;
    submit.textContent = value ? "确认保存 " + changes.length + " 项" : "预览更改";
    recordDialog.scrollTop = 0;
    message(editorError);
  }
  function draftFor(item) {
    return drafts.get(item.id) || {type:supplyTypeHint(item),state:"",
      mode:supplyModeOf(item),cycle:supplyCycleOf(item)};
  }
  function updateCounter() {
    counter.textContent = "当前 " + visible().length + " 项 · 共选 " + drafts.size + " 项";
    message(editorError);
  }
  function bulk(state, items = visible()) {
    for (const item of items) {
      if (state === null) drafts.delete(item.id);
      else {
        const draft = draftFor(item);
        if (state) draft.state = state;
        drafts.set(item.id,draft);
      }
    }
    draw();
  }
  tools.append(button("选中当前",()=>bulk(""),"life-link"),
    button("当前均已有",()=>bulk("ready"),"life-link"),
    button("当前均缺少",()=>bulk("empty"),"life-link"),
    button("撤回当前",()=>bulk(null),"life-link"));
  edit.append(el("p","","可按柜子逐组盘点。批量按钮只改当前筛选结果，取消勾选会撤回该行更改。"),filters,tools,counter,list);
  function draw() {
    list.replaceChildren();
    const byGroup = new Map();
    for (const item of visible()) {
      const name = groupName(item);
      if (!byGroup.has(name)) byGroup.set(name,[]);
      byGroup.get(name).push(item);
    }
    if (!byGroup.size) list.append(el("p","","这个范围内没有待盘点的物资。"));
    for (const [name,items] of byGroup) {
      const head = el("h3","",name + " · " + items.length);
      if (byGroup.size > 1) {
        const confirmGroup = button("本组均已有", () => bulk("ready",items), "life-link");
        confirmGroup.setAttribute("aria-label", name + " · 本组均已有");
        head.append(confirmGroup);
      }
      list.append(head);
      for (const item of items) {
        const draft = draftFor(item);
        const line = el("div","audit-line");
        const check = el("input");
        check.type = "checkbox";
        check.checked = drafts.has(item.id);
        check.setAttribute("aria-label","盘点 " + item.title);
        const label = el("label");
        label.append(check,el("strong","",item.title));
        const hint = [lifeRoomNames(item).join("、"), item.place, !item.stockType && draft.type && "建议" + stockTypes[draft.type]].filter(Boolean);
        if (hint.length) label.append(el("small","",hint.join(" · ")));
        const type = selectBox("类型 · " + item.title,[...(!item.stockType ? [["","未分类型"]] : []),...Object.entries(stockTypes)], draft.type);
        const current = stockStatus(item) ? "保持" + stockLabel(item) : "待设置";
        const state = selectBox("盘点状态 · " + item.title,[["",current],...Object.entries(states),["later","稍后处理"]],draft.state);
        const mode = selectBox("补充方式 · " + item.title,Object.entries(supplyModes),draft.mode);
        const cycle = selectBox("检查频率 · " + item.title,Object.entries(supplyCycles),draft.cycle);
        function adjust() {
          const consumes = type.value === "consumable";
          state.querySelector('[value=low]').disabled = !consumes;
          if (!consumes && state.value === "low") state.value = "";
          if (item.stockState === "low") state.querySelector('[value=""]').disabled = !consumes;
          mode.disabled = state.value === "wish";
          cycle.disabled = !consumes || mode.disabled;
        }
        function select() {
          adjust();
          check.checked = true;
          Object.assign(draft,{type:type.value, state:state.value, mode:mode.value, cycle:cycle.value});
          drafts.set(item.id,draft);
          updateCounter();
        }
        check.onchange = () => {
          if (check.checked) select();
          else { drafts.delete(item.id); draw(); }
        };
        type.onchange = mode.onchange = () => {
          if (!item.inspectCycle && !draft.customCycle) cycle.value = supplyCycleOf({...item, stockType:type.value, supplyMode:mode.value});
          select();
        };
        cycle.onchange = () => { draft.customCycle = true; select(); };
        state.onchange = () => {
          if (state.value === "later") { drafts.delete(item.id); draw(); }
          else select();
        };
        adjust();
        line.append(label,type,state,mode,cycle);
        list.append(line);
      }
    }
    updateCounter();
  }
  updateGroups();
  draw();
  recordDialog.showModal();
}
