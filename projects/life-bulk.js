"use strict";

function lifeBulkTools(kind, defaults = {}) {
  const label = {stock:"物资", buy:"待买", chore:"家务"}[kind];
  const bar = el("div", "life-bulk-tools");
  const add = button("批量新增", () => openLifeBulkAdd(kind, defaults), "life-link");
  const edit = button("批量编辑", () => kind === "stock" ? openBulkStockEdit(defaults.area || "") :
    openLifeBatchEdit(kind, defaults.area || ""), "life-link");
  bar.setAttribute("role","group");
  bar.setAttribute("aria-label", label + "批量操作");
  bar.append(add, edit);
  return bar;
}

function batchName(text) {
  return text.normalize("NFKC").trim().toLowerCase();
}

// Only split outside parentheses so that names such as 电池（5号、7号） survive.
function splitLifeList(text, defaultArea = "") {
  const rows = [];
  let part = "", depth = 0, area = defaultArea.trim();
  const strip = value => value.trim().replace(/^(?:[-*•]\s+|\d+[.)、]\s+)/, "").trim();
  function flush() {
    const name = strip(part);
    part = "";
    if (!name) return;
    const title = name.replace(/[（(](?:非必[须需]|可选|未来添置)[）)]$/, "").trim();
    if (!title) throw Error("请填写物品或家务名称。");
    rows.push({title, area, wish: name !== title});
  }
  for (const char of text.replace(/^\s*\d+、\s*/gm, "")) {
    if ("（(".includes(char)) depth++;
    if ("）)".includes(char)) depth--;
    if (depth < 0 || depth && char === "\n") throw Error("有括号没有配对，请检查这一行。");
    if (!depth && /[：:]/.test(char)) {
      area = strip(part);
      if (!area) throw Error("请在冒号前填写房间名。");
      part = "";
    } else if (!depth && /[\n\r、，,。；;\t]/.test(char)) flush();
    else part += char;
  }
  if (depth) throw Error("有括号没有配对，请检查清单。");
  flush();
  if (!rows.length) throw Error("请先输入清单。");
  return rows;
}

function bulkInput(label, value = "", placeholder = "") {
  const input = el("input");
  input.type = "text";
  input.value = value;
  input.placeholder = placeholder;
  input.setAttribute("aria-label", label);
  return input;
}

function bulkRoomOptions() {
  const list = el("datalist");
  list.id = "bulk-rooms";
  list.append(...roomCatalog().map(room=>new Option(room.title, room.title)));
  return list;
}

const bulkChoreCycles = lifeCycles.filter(c=>c !== "指定多天");
function openLifeBulkAdd(kind, defaults = {}) {
  requireLifeSpace();
  const isStock = kind === "stock", isChore = kind === "chore";
  const heading = {stock:"物资",buy:"待买",chore:"家务"}[kind];
  let draft, staged;
  beginDialog("批量新增" + heading, "预览清单", async () => {
    requireLifeSpace();
    if (!draft) {
      const rows = splitLifeList(text.value, area.value);
      draft = buildDraft(rows);
      intro.hidden = true;
      area.parentElement.hidden = groupField.parentElement.hidden = text.parentElement.hidden = true;
      common.parentElement.hidden = true;
      inputBox.hidden = false;
      submit.textContent = "预览更改";
      recordDialog.scrollTop = 0;
      return false;
    }
    if (!staged) {
      staged = plan();
      if (!staged.changes.length) {
        staged = null;
        throw Error("没有需要新增或关联的项目。已有的同名项目会自动跳过。");
      }
      renderReview();
      return false;
    }
    // Recheck against the live inventory, including new same-name items.
    const current = plan();
    if (current.signature !== staged.signature) throw Error("清单有变化，请返回调整后重新预览。");
    await persist(current.changes);
    refreshView();
  });
  const submit = recordForm.querySelector('[type="submit"]');
  const intro = el("p","full bulk-help","逗号、顿号或换行分隔。可写多行房间名和清单，下一步能逐条校对。");
  recordFields.append(intro,bulkRoomOptions());
  const area = field("defaultRoom","默认房间","text", defaults.area || "");
  area.setAttribute("list","bulk-rooms");
  area.placeholder = "可留空";
  const groupField = field("defaultSection","默认分组","text",defaults.section || "");
  const common = field("bulkDefault",isChore?"默认周期":isStock?"默认物资类型":"待买来源",
    isChore ? bulkChoreCycles : isStock ? [["","按名称建议，未知留空"],...Object.entries(stockTypes)] :
      [["match","优先关联物品库"],["alone","独立待买"]], isChore?"周末":"", false,true);
  const text = field("bulkText","粘贴清单","textarea","",true,true);
  text.rows = 6;
  text.placeholder = isChore ? "卫生间：清洗浴巾、清理地漏\n书房：擦桌面" :
    "书房：抽纸，湿巾，键盘，鼠标\n客厅：抽纸、防烫垫";
  const inputBox = el("div", "full life-bulk");
  inputBox.hidden = true;
  const review = el("div","full life-bulk");
  review.hidden = true;
  recordFields.append(inputBox,review);
  function backToText() {
    draft = null;
    inputBox.hidden = true;
    for (const input of [area, groupField, common, text]) input.parentElement.hidden = false;
    intro.hidden = false;
    submit.textContent = "预览清单";
    message(editorError);
  }
  function buildDraft(rows) {
    const items = lifeItems(isChore ? "chore" : "stock");
    const top = el("div", "bulk-top");
    const summary = el("strong");
    const all = button("全选",()=>{for (const r of draft) r.pick.checked=true;count();},"life-link");
    const none = button("全不选",()=>{for (const r of draft) r.pick.checked=false;count();},"life-link");
    const count = ()=>{summary.textContent = "已选 " + draft.filter(r=>r.pick.checked).length + " / " + rows.length;};
    top.append(summary,all,none,button("返回粘贴",backToText,"life-link"));
    inputBox.replaceChildren(top, el("p","bulk-help",isStock?
      "同名可共用库存或单独新建。关联只增加房间，保留原有状态、分组和备注。" :
      isChore ? "同一房间已有同名家务会跳过。周期、房间和名称可逐条修改。" :
      "同一物资已在待买时会跳过。关联购买后库存同步更新。"));
    const result = [];
    for (const [index, row] of rows.entries()) {
      const food = !isChore && /^(厨房\s*)?食物清单$/.test(row.area);
      if (food) row.area = "厨房";
      const line = el("div","bulk-add-line");
      const key = String(index+1);
      const pick = el("input");
      pick.type="checkbox";
      pick.setAttribute("aria-label","选择第"+key+"项");
      pick.checked=true;
      pick.onchange=count;
      const name=bulkInput("名称 "+key,row.title,"名称");
      const place=bulkInput("房间 "+key,row.area,"未分房间");
      place.setAttribute("list","bulk-rooms");
      const section=bulkInput("分组 "+key,food ? "食物清单" : groupField.value.trim(),"分组");
      const type=selectBox("物资类型 "+key,[["","待定类型"],...Object.entries(stockTypes)],
        common.value || supplyTypeHint({title:row.title,area:row.area,section:section.value}));
      const state=selectBox("物资状态 "+key,[["","待设置"],["ready","已有"],["low","即将用完"],["empty","缺少"],["wish","未来添置"]],row.wish?"wish":"");
      const cycle=selectBox("周期 "+key,bulkChoreCycles,common.value);
      const choice=selectBox("处理方式 "+key,[],"");
      const info=el("small");
      line.append(pick,name,place,section);
      if (isStock) line.append(type,state);
      if (isChore) line.append(cycle);
      else line.append(choice);
      line.append(info);
      function status() {
        const linked = choice.value !== "new" && choice.value !== "separate";
        for (const input of [type,state,section]) input.disabled=linked;
        if (isChore) section.disabled=false;
      }
      function update() {
        const title = batchName(name.value);
        const room = place.value.trim();
        const matches = items.filter(s=>batchName(s.title)===title);
        const here = matches.filter(s=>room ? lifeRoomNames(s).includes(room) : !lifeRoomNames(s).length);
        const previous = result.slice(0,index).some(r=>batchName(r.name.value)===title);
        info.textContent = "";
        if (isChore) {
          if (here.length) info.textContent="该房间已有同名家务，将跳过";
          return;
        }
        const linked = matches.map(s=>["link:"+s.id, "关联 · " + (lifeRoomNames(s).join("、")||"未分房间") + " · " + stockLabel(s) + (s.place?" · "+s.place:"")]);
        const preferred = here.length===1 ? here[0] : matches.length===1 ? matches[0] : null;
        const actions = isStock ? [["new",previous ? "同名共用" : "新增"],["separate","单独新增"]] : [["new","独立待买"]];
        let value = "new";
        if (matches.length && (isStock || common.value==="match")) {
          value = preferred ? "link:"+preferred.id : "";
          if (isStock && (here.length || !room)) value="skip";
          if (!value) actions.unshift(["","请选择同名物资"]);
        }
        options(choice,[...linked,...actions.filter(([action])=>!(matches.length && isStock && action==="new")),["skip","跳过"]],value);
        if (matches.length) info.textContent = here.length && isStock ? "本房间已存在" : "已有同名记录，请核对关联";
        else if (previous) info.textContent="清单内同名，保存前会合并或去重";
        status();
      }
      name.oninput=place.oninput=update;
      choice.onchange=status;
      update();
      inputBox.append(line);
      result.push({pick,name,place,section,type,state,cycle,choice,items});
    }
    summary.textContent="已选 "+result.length+" / "+result.length;
    return result;
  }

  function plan() {
    const before = lifeItems(isChore ? "chore" : "stock");
    const purchases = lifeItems("buy").filter(p=>!p.checked);
    const changes=[], notes=[], links=new Map(), added=new Map();
    const selected = draft.filter(r=>r.pick.checked);
    const versions=[];
    for (const r of selected) {
      const title=r.name.value.trim(), area=r.place.value.trim(), section=r.section.value.trim();
      const key=batchName(title), action=r.choice.value;
      if (!title) throw Error("请填写勾选行的名称。");
      const same=before.filter(s=>batchName(s.title)===key);
      versions.push(same.map(s=>[s.id,s.updated]));
      const data={category:kind,title,area,areas:area?[area]:[],section};
      const skip=()=>notes.push(["跳过",title,area]);
      if (isChore) {
        if ([...same,...changes].some(c=>batchName(c.title)===key && (lifeRoomNames(c)[0]||"")===area)) {skip();continue;}
        changes.push(newLifeRecord({...data,cycle:r.cycle.value,rolling:rollingChoreCycles.includes(r.cycle.value)}));
        notes.push(["新增",title,area,r.cycle.value,section]);
        continue;
      }
      if (!action) throw Error("请为「"+title+"」选择要关联的记录或单独新增。");
      if (action==="skip") {skip();continue;}
      const link=action.startsWith("link:") && same.find(s=>s.id===action.slice(5));
      if (action.startsWith("link:") && !link) throw Error("「"+title+"」关联已变动，请返回粘贴后重新核对。");
      if (link && !r.items.some(old=>old.id===link.id&&old.updated===link.updated)) throw Error("「"+title+"」已变动，请返回粘贴重新预览。");
      if (!isStock) {
        if ([...purchases,...changes].some(p=>link ? p.stockId===link.id :
          batchName(p.title)===key && (lifeRoomNames(p)[0]||"")===area)) {skip();continue;}
        changes.push(link?newStockPurchase(link):newLifeRecord({...data,checked:false}));
        notes.push([link?"关联待买":"独立待买",title,link?lifeRoomNames(link).join("、"):area,link?link.section:section]);
        continue;
      }
      if (link) {
        const areas = links.get(link) || lifeRoomNames(link);
        if (!area||areas.includes(area)) {skip();continue;}
        links.set(link,[...areas,area]);
        continue;
      }
      if (action==="new" && same.length) throw Error("「"+title+"」已有同名物资，请返回粘贴重新核对。");
      if (action==="new" && added.has(key)) {
        const prior=added.get(key);
        if ((prior.stockType||"")!==r.type.value || (prior.stockState||"")!==(r.state.value==="wish"?"":r.state.value) ||
            prior.wish!==(r.state.value==="wish") || prior.section!==section) throw Error("「"+title+"」共用时请统一类型、分组和状态，或选择单独新增。");
        if (prior.areas.includes(area)||!area) {skip();continue;}
        prior.areas.push(area);
        prior.area=prior.areas[0];
        continue;
      }
      if (r.state.value==="low" && r.type.value!=="consumable") throw Error("「"+title+"」需先选择消耗品才能标记即将用完。");
      data.wish=r.state.value==="wish";
      if (r.type.value) data.stockType=r.type.value;
      if (r.state.value && !data.wish) data.stockState=r.state.value;
      if (data.stockState && !data.stockType) throw Error("请先选择「"+title+"」的物资类型。");
      const item=newLifeRecord(data);
      changes.push(item);
      if (action==="new") added.set(key,item);
    }
    if (isStock) {
      for (let item of [...changes]) {
        if (item.stockState) Object.assign(item,markSupplySeen(item));
        validateLife(item);
        const follow=supplyFollowUp(item);
        if (follow) changes.push(follow);
        notes.push(["新增",item.title,item.areas.join("、"),item.section,stockTypes[item.stockType]||"未分类型",stockLabel(item),
          follow ? (follow.kind==="todo"?"加入备菜":"加入待买") : ""]);
      }
      for (const [item,areas] of links) {
        changes.push(roomUpdate(item,{area:areas[0],areas}));
        notes.push(["关联",item.title,areas.join("、"),stockLabel(item)]);
      }
    }
    const count=notes.filter(n=>n[0]!=="跳过").length;
    return {changes,notes,count,signature:JSON.stringify([notes,versions])};
  }

  function renderReview() {
    inputBox.hidden = true;
    review.hidden = false;
    const back = button("返回调整", () => {
      staged=null;
      review.hidden=true;
      inputBox.hidden=false;
      message(editorError);
      submit.textContent="预览更改";
    }, "life-link");
    review.replaceChildren(back);
    for (const note of staged.notes) review.append(el("p","bulk-diff",note.filter(Boolean).join(" · ")));
    submit.textContent="确认保存 "+staged.count+" 项";
    recordDialog.scrollTop=0;
  }
  recordDialog.showModal();
  text.focus();
}

// Pending shopping and chores have different completion rules. This editor
// deliberately changes only descriptive fields and schedules, never check-ins.
function openLifeBatchEdit(kind, area = "") {
  requireLifeSpace();
  const chores = kind === "chore";
  const items = lifeItems(kind).filter(item => chores || !item.checked);
  const names = new Map(), chosen = new Set();
  let staged, visible;
  const describe = item => [item.title,lifeRoomNames(item).join("、")||"未分房间",item.section,chores ? lifeRepeatLabel(item) : item.note].filter(Boolean).join(" · ");
  beginDialog(chores ? "批量编辑家务" : "批量编辑待买", "预览更改", async () => {
    requireLifeSpace();
    if (staged) {
      const now = changes();
      if (now.length !== staged.length) throw Error("清单有变化，请重新预览。");
      await persist(now);
      refreshView();
      return;
    }
    const rows=changes();
    if (!rows.length) throw Error("请勾选需要编辑的项目，并至少修改一个字段。");
    staged=rows;
    body.hidden=true;
    view.hidden=false;
    view.replaceChildren(button("返回调整",()=>{
      staged=null;
      body.hidden=false;
      view.hidden=true;
      submit.textContent="预览更改";
      message(editorError);
    },"life-link"));
    for (const row of rows) {
      const old = items.find(s=>s.id===row.id);
      const diff=el("div","bulk-diff");
      diff.append(el("small","",describe(old)),el("strong","","改为 "+describe(row)));
      view.append(diff);
    }
    submit.textContent="确认保存 "+rows.length+" 项";
    recordDialog.scrollTop=0;
    return false;
  });
  const submit=recordForm.querySelector('[type="submit"]');
  const body=el("div","life-bulk full");
  const view=el("div","life-bulk full");
  view.hidden=true;
  const rooms = [...new Set(items.flatMap(i=>lifeRoomNames(i)))];
  if (area && !rooms.includes(area)) rooms.push(area);
  const scope=selectBox("筛选房间",[["","全部房间"],...rooms],area,render);
  const query=bulkInput("筛选名称","","搜索名称、房间、分组");
  query.oninput=render;
  const groupInput=bulkInput("修改分组","","新分组，留空不改");
  const roomInput=bulkInput("修改房间","","新房间，留空不改");
  roomInput.setAttribute("list","bulk-rooms");
  const cycle=selectBox("修改周期",[["","周期不变"],...bulkChoreCycles],"");
  const note=bulkInput("修改备注","","新备注，留空不改");
  const filter=el("div","bulk-top");
  const patch=el("div","bulk-top");
  const list=el("div");
  const counter=el("strong");
  filter.append(scope,query);
  patch.append(groupInput);
  if (chores) patch.append(roomInput,cycle);
  else patch.append(note);
  const actions=el("div","bulk-top");
  actions.append(counter,button("全选当前",()=>{for(const i of visible)chosen.add(i);render();},"life-link"),
    button("清空选择",()=>{chosen.clear();render();},"life-link"));
  body.append(el("p","bulk-help",chores ? "只改勾选的项目，保留历史、跳过和关联物资。切换周期时会清除原指定星期。" :
    "只编辑待买条目，不改物品库名称和已购历史。"),filter,patch,actions,list);
  recordFields.append(bulkRoomOptions(),body,view);
  function count(){counter.textContent="已选 "+chosen.size+" 项 · 当前 "+visible.length+" 项";}
  function render(){
    const q=batchName(query.value);
    visible=items.filter(i=>(!scope.value||lifeRoomNames(i).includes(scope.value))&&batchName(describe(i)).includes(q));
    list.replaceChildren();
    for (const item of visible) {
      const row=el("div","bulk-edit-line");
      const box=el("input");
      box.type="checkbox";
      box.checked=chosen.has(item);
      box.setAttribute("aria-label","选择 "+item.title);
      const name=bulkInput("编辑 "+item.title,names.get(item)??item.title);
      box.onchange=()=>{if(box.checked)chosen.add(item);else chosen.delete(item);count();};
      name.oninput=()=>{chosen.add(item);box.checked=true;names.set(item,name.value);count();};
      row.append(box,name,el("small","",describe(item)));
      list.append(row);
    }
    count();
    if (!visible.length) list.append(el("p","bulk-help","没有符合条件的项目。"));
  }
  function changes() {
    const out=[];
    for (const item of chosen) {
      const data={title:(names.get(item)??item.title).trim()};
      if(groupInput.value.trim())data.section=groupInput.value.trim();
      if(chores && roomInput.value.trim()) {
        data.area=roomInput.value.trim();
        data.areas=[data.area];
      }
      if(chores && cycle.value && cycle.value!==item.cycle) {
        if (item.replacementCheck && cycle.value!=="暂停" && !rollingChoreCycles.includes(cycle.value)) {
          throw Error("「"+item.title+"」是更换检查，请选择月度或更长周期，或暂停。");
        }
        Object.assign(data,{cycle:cycle.value,weekday:0,weekdays:[],
          rolling:rollingChoreCycles.includes(cycle.value) && (item.replacementCheck || (item.rolling ?? true))});
      }
      if(!chores && note.value.trim())data.note=note.value.trim();
      if(Object.keys(data).some(k=>JSON.stringify(item[k])!==JSON.stringify(data[k]))) out.push(roomUpdate(item,data));
    }
    const all=lifeItems(kind).filter(r=>chores||!r.checked);
    const changed=new Map(out.map(r=>[r.id,r]));
    const same=(a,b)=>batchName(a.title)===batchName(b.title) && (lifeRoomNames(a)[0]||"")===(lifeRoomNames(b)[0]||"");
    for (const row of out) {
      if (all.some(other=>other.id!==row.id && same(row,changed.get(other.id)||other) && !same(all.find(i=>i.id===row.id),other))) {
        throw Error("目标房间中有重名项目「"+row.title+"」，请更改名称或撤选。");
      }
    }
    return out;
  }
  render();
  recordDialog.showModal();
}
