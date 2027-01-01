"use strict";

// Keep source keys stable across edits and imports. Match older hand-written
// chores in this room too, including paused and already completed chores.
const bathroomTasks = [
  // tag, title, cycle, existing title, maintenance target, supplies, replacement check
  ["close", "卫生间收尾", "每日", /卫生间收尾|浴室收尾|洗澡后整理|卫浴收尾/],
  ["toilet", "清洁马桶", "周末", /马桶(?!刷|垫|疏通)|刷厕所|刷洗坐便器/, null, ["马桶刷","洁厕灵"]],
  ["sink", "清洁洗手池和台面", "周末", /洗手池|洗手台|洗漱台|洗脸池|面盆|台盆/, null, ["抹布"]],
  ["mirror", "擦拭镜子", "周末", /镜子|镜面|浴室镜|擦镜/, null, ["抹布","刮水板"]],
  ["shower", "清洁淋浴区", "周末", /淋浴区|淋浴房(?!玻璃)/, null, ["浴室清洁剂","刮水板"]],
  ["drain", "清理地漏和毛发过滤网", "周末", /清理地漏|清洁地漏|洗地漏|疏通地漏|毛发过滤网|下水口的?头发/, "毛发过滤网", ["清洁手套"]],
  ["floor", "清洁卫生间地面", "周末", /地面|拖地|拖卫生间|刷地/, null, ["地刷","浴室清洁剂","刮水板"]],
  ["towel", "清洗擦手巾", "周末", /擦手巾|擦手毛巾/, "擦手巾"],
  ["bath-towel", "换洗浴巾", "周末", /浴巾/, "浴巾"],
  ["mat", "清洗浴室地垫", "周末", /地垫|防滑垫/, "浴室地垫"],
  ["robe", "换洗浴袍", "周末", /浴袍|浴衣/, "浴袍"],
  ["window", "擦窗户", "双周", /窗户|窗玻璃|擦窗/, null, ["抹布","刮水板"]],
  ["bin", "清洗卫生间垃圾桶", "双周", /垃圾桶/, "厕所垃圾桶", ["垃圾袋"]],
  ["slippers", "清洗浴室拖鞋", "双周", /浴室鞋|拖鞋/, "浴室拖鞋", ["鞋刷"]],
  ["brush", "清洁马桶刷及底座", "双周", /马桶刷/, "马桶刷"],
  ["glass", "清洁淋浴隔断和门轨", "双周", /淋浴.{0,3}玻璃|隔断|门轨/, null, ["刮水板","缝隙清洁刷"]],
  ["scale", "清理花洒和水龙头的水垢", "每月", /水垢|花洒除垢/],
  ["seal", "检查墙角和瓷砖缝隙", "每月", /墙角|玻璃胶|砖缝|除霉/],
  ["cabinet", "整理浴室柜内部", "每月", /浴室柜(?!.*受潮)|整理卫浴柜/],
  ["washer", "清洁洗衣机", "每月", /洗衣机|洗衣槽|洗衣桶/, "洗衣机", ["洗衣机清洗剂"]],
  ["comb", "清洗梳子和刷牙杯", "每月", /梳子|刷牙杯|牙杯/],
  ["odor", "检查地漏排水和异味", "每月", /异味|排水|检查地漏/],
  ["fan", "清洁排风扇和浴霸外部", "每季度", /排风扇|排气扇|浴霸/],
  ["pipe", "检查下水管和软管是否漏水", "每季度", /水管|软管|漏水/],
  ["damp", "检查浴室柜是否受潮", "每季度", /受潮/],
  ["sort", "整理长期不用的洗护用品", "每季度", /整理.*洗护|洗护用品.*清理/],
  ["toothbrush", "检查牙刷是否需要更换", "每季度", /牙刷(?!杯)/, "牙刷", [], true],
  ["filter", "检查花洒过滤件是否需要更换", "每月", /花洒.*(滤|芯)|过滤花洒/, "替换花洒过滤件", [], true],
  ["blade", "检查脱毛刀片是否需要更换", "每月", /脱毛刀片|剃毛刀片/, "脱毛刀片", [], true],
];

const bathroomExtras = [
  ["gloves","清洁手套","打扫工具"],
  ["plunger","马桶疏通器","打扫工具"],
  ["snake","下水道毛发疏通工具","打扫工具"],
  ["gap-brush","缝隙清洁刷","打扫工具"],
  ["mesh","洗衣网袋","衣物清洁"],
  ["stain","局部去污剂","衣物清洁","consumable"],
  ["blade","脱毛刀片","洗浴用品 / 清洁用品","consumable"],
  ["clipper","指甲剪","个人护理"],
];
const bathroomWishes = ["防滑垫","浴室拖鞋架","吹风机收纳架","浴袍挂钩","牙刷收纳架","防水手机支架","浴室除霉用品","洗衣机防震垫"];

const bathAliases = {
  "清洁手套":["橡胶清洁手套","橡胶手套","家务手套"],
  "马桶疏通器":["马桶搋子","皮搋子"],
  "下水道毛发疏通工具":["毛发疏通器","下水道疏通器"],
  "缝隙清洁刷":["缝隙刷"], "洗衣网袋":["洗衣袋","洗护网袋"],
  "局部去污剂":["衣领净"], "脱毛刀片":["备用脱毛刀片","剃毛刀片"], "指甲剪":["指甲刀"],
  "牙刷":["备用牙刷"], "替换花洒过滤件":["花洒过滤件","花洒滤芯","花洒替换滤芯"],
  "擦手巾":["擦手毛巾"], "浴室拖鞋":["浴室鞋","拖鞋"], "浴袍":["浴衣"],
  "厕所垃圾桶":["卫生间垃圾桶","垃圾桶"], "刮水板":["玻璃刮子"], "鞋刷":["刷鞋刷子"],
  "洁厕灵":["洁厕液"], "浴室清洁剂":["浴室清洁液"], "抹布":["清洁抹布"],
  "防滑垫":["浴室防滑垫","浴室地垫"], "浴室拖鞋架":["拖鞋架"], "吹风机收纳架":["吹风机架"],
  "牙刷收纳架":["牙刷架"], "浴室除霉用品":["除霉剂","除霉啫喱"]
};

function bathroomChoreSteps(item) {
  if (item.category !== "chore" || !lifeRoomNames(item).includes("卫生间")) return;
  const close = item.sourceKey === "bathroom-task-close" || bathroomTasks[0][3].test(item.title);
  if (!close && !/马桶|洁厕|淋浴|浴室清洁|消毒|清洁卫生间|刷厕所/.test(item.title)) return;
  return button(close ? "步骤" : "清洁提示", () => {
    if (!close) {
      showDrawer(item.title, el("p", "care-caution", "次氯酸钠等含氯消毒剂请按标签单独使用，保持通风，切勿与洁厕灵或其他清洁剂混用。"));
      return;
    }
    const list = el("ol", "bath-steps");
    for (const text of ["擦掉洗手池和台面的污渍", "清理地漏上的头发", "刮掉地面积水",
        "晾好浴巾和毛巾，保持通风", "需要时清理垃圾桶"]) list.append(el("li", "", text));
    showDrawer(item.title, list, el("small", "", "只做今天需要的步骤，收尾后勾一次即可。无需处理时可跳过本次。"));
  }, "life-link");
}

function bathroomChoreTools(area) {
  const tools = el("div", "bath-tools");
  tools.append(button("选择卫生间家务", () => editBathroomTasks(area), "life-link"),
    el("small", "", "换洗、定期检查与所需物资"));
  return tools;
}

function bathMatches(item, title) {
  const name = item.title.trim();
  return name === title || bathAliases[title]?.includes(name);
}

function bathroomTaskOptions(area, stock = lifeItems("stock")) {
  const inRoom = r => lifeRoomNames(r).includes(area);
  const chores = lifeItems("chore").filter(inRoom);
  const local = stock.filter(s => inRoom(s) && !s.wish);
  // An ambiguous match can be set explicitly in the regular chore editor.
  function only(title) {
    if (!title) return;
    const hits = local.filter(s => bathMatches(s, title));
    if (hits.length === 1) return hits[0];
  }
  const tasks = [], links = new Map();
  for (const [tag, title, cycle, similar, target, needs = [], replacement] of bathroomTasks) {
    const key = "bathroom-task-" + tag;
    const source = only(target);
    const required = needs.map(only).filter(Boolean);
    const same = chores.filter(c => c.sourceKey === key || c.title === title || similar.test(c.title) ||
      (replacement && c.replacementCheck && source && c.maintenanceId === source.id));
    if (same.length) {
      if (same.length !== 1 || same[0].cycle === "暂停") continue;
      const prior = same[0];
      if (!links.has(prior)) links.set(prior, {targets:new Set(), tools:new Set()});
      const {targets, tools} = links.get(prior);
      if (!prior.maintenanceId && source) targets.add(source);
      for (const item of required) if (!prior.requiredStockIds?.includes(item.id)) tools.add(item);
      continue;
    }
    if (target && !["drain","washer"].includes(tag) && (!source || (!replacement && stockStatus(source) === "empty"))) continue;
    tasks.push({key,title,cycle,source,required,replacement});
  }
  const changes = [];
  for (const [prior, {targets, tools}] of links) {
    const source = targets.size === 1 ? [...targets][0] : null;
    if (source || tools.size) changes.push({key:"bath-link-"+prior.id,title:prior.title,prior,source,required:[...tools]});
  }
  return [...changes, ...tasks];
}

function newBathRecord(data, area, sourceKey) {
  const id = "life:source:" + sourceKey;
  // Keep the original in the recycle bin when a suggestion is re-added.
  return newLifeRecord({...data, area, areas:[area], sourceKey},
    allRecords.some(r => r.id === id) ? crypto.randomUUID() : id);
}

function editBathroomTasks(area) {
  requireLifeSpace();
  const stock = lifeItems("stock");
  // A stock in a different room can become shared while this dialog is open.
  // Unrelated chores and other rooms' daily check-ins should not block saving.
  const versions = () => JSON.stringify(lifeItems("stock","chore","room")
    .filter(r => r.category === "stock" || (r.category === "room" ? r.title === area : lifeRoomNames(r).includes(area)))
    .map(r => [r.id,r.updated]));
  const initial = versions();
  const extras = [];
  let choices = [];
  beginDialog("卫生间家务与换洗", "保存所选安排", async () => {
    requireLifeSpace();
    if (initial !== versions()) throw new Error("物资或家务已变化，请重新打开后选择。");
    const batch = extras.filter(r => r.box.checked).map(r => r.item);
    for (const {entry, box, period} of choices) {
      if (!box.checked) continue;
      const {source, prior, required, key, title, replacement} = entry;
      const data = {};
      if (source) data.maintenanceId = source.id;
      if (required.length) data.requiredStockIds = [...(prior?.requiredStockIds || []), ...required.map(s => s.id)];
      if (prior) batch.push(roomUpdate(prior, data));
      else {
        if (replacement) Object.assign(data, {replacementCheck:true, rolling:true});
        batch.push(newBathRecord({...data, category:"chore", title, cycle:period.value}, area, key));
      }
    }
    if (!batch.length) throw new Error("请勾选要保存的家务、关联或物品。");
    await persist(batch);
    refreshView();
  });
  const body = el("div", "bath-plan full");
  const tasks = el("div", "bath-plan-groups");
  const actions = el("div", "bath-plan-actions");
  const selectedCount = el("small");
  selectedCount.setAttribute("role","status");
  function updateCount() {
    selectedCount.textContent = "已选 " + body.querySelectorAll("input:checked").length + " 项";
  }
  const routine = button("勾选每日和周末", () => {
    for (const {entry,box,period} of choices) {
      if (!entry.prior && ["每日","周末"].includes(period.value)) box.checked = true;
    }
    updateCount();
  }, "life-link");
  actions.append(selectedCount,routine,button("清空选择", () => {
    for (const box of body.querySelectorAll("input:checked")) box.checked = false;
    draw();
    updateCount();
  }, "life-link"));
  body.onchange = updateCount;
  const stockPanel = el("details", "bath-extras");
  stockPanel.append(el("summary", "", "按需补充物品"),
    el("p", "", "新增物品先留在待设置，已有物品只增加房间关联。不会自动加入待买。"));
  const wishPanel = el("details", "bath-extras");
  wishPanel.append(el("summary", "", "可选 · 未来添置"),
    el("p", "", "只记入心愿，决定购买时再加入待买。"));
  const selection = (parent, name, title, detail = "") => {
    const line = el("div","bath-line");
    const label = el("label","check-field");
    const text = el("span","",title);
    const box = el("input");
    box.type = "checkbox";
    box.name = name;
    box.setAttribute("aria-label", title);
    if (detail) text.append(el("small","",detail));
    label.append(box, text);
    line.append(label);
    parent.append(line);
    return box;
  };
  for (const [tag,title,section,stockType = "durable"] of bathroomExtras) {
    const key = "bathroom-stock-" + tag;
    const hits = stock.filter(s => s.sourceKey === key || bathMatches(s,title));
    if (hits.length > 1 || hits.some(s => lifeRoomNames(s).includes(area) || s.wish)) continue;
    const old = hits[0];
    const rooms = old && lifeRoomNames(old);
    const item = old ? roomUpdate(old,{area:rooms[0] || area,areas:[...rooms,area]}) :
      newBathRecord({category:"stock",title,section,stockType},area,key);
    const info = old ? "关联现有物品 · " + (rooms.join("、") || "未分房间") : "新增 · " + stockTypes[stockType];
    const box = selection(stockPanel,key,item.title,info);
    box.onchange = draw;
    extras.push({item,box});
  }
  for (const title of bathroomWishes) {
    const key = "bathroom-wish-" + title;
    if (stock.some(s => s.sourceKey === key || bathMatches(s,title))) continue;
    const stockType = title === "浴室除霉用品" ? "consumable" : "durable";
    const item = newBathRecord({category:"stock",title,section:"卫浴用品",stockType,wish:true},area,key);
    extras.push({item,box:selection(wishPanel,key,title)});
  }
  function draw() {
    const previous = new Map(choices.map(r => [r.entry.key,r]));
    tasks.replaceChildren();
    choices = [];
    const selected = extras.filter(r => r.box.checked).map(r => r.item);
    const next = stock.filter(r => !selected.some(s => s.id === r.id)).concat(selected);
    let current = "";
    for (const entry of bathroomTaskOptions(area,next)) {
      const {prior,replacement,key,source,required,title,cycle} = entry;
      const section = prior ? "为已有家务补充关联" : replacement ? "到期先检查" : cycle === "双周" ? "每两周" : cycle;
      if (current !== section) {
        tasks.append(el("strong","",section));
        if (replacement) tasks.append(el("p","","按用品说明调整检查周期。确认更换后才重新计时，买到备用品不算更换。"));
        if (prior) tasks.append(el("p","","保留原来的周期、打卡和跳过记录。"));
        current = section;
      }
      const details = [source && "关联" + source.title, required.length && "所需 " + required.map(s=>s.title).join("、")];
      const box = selection(tasks,key,title,details.filter(Boolean).join(" · "));
      const last = previous.get(key);
      box.checked = !!last?.box.checked;
      let period;
      if (!prior) {
        const periods = replacement ? rollingChoreCycles : ["每日","周末","双周",...rollingChoreCycles];
        period = selectBox("周期 · " + title, periods, last?.period.value || cycle, ()=>{box.checked = true;});
        box.parentElement.parentElement.append(period);
      }
      choices.push({entry,box,period});
    }
    if (!choices.length) tasks.append(el("p","","已有安排已覆盖推荐的家务。"));
    routine.hidden = !choices.some(r=>!r.entry.prior && ["每日","周末"].includes(r.period.value));
  }
  body.append(el("p", "", "只保存勾选的项目。相似家务、已暂停的安排和物资盘点都会自动略过。"));
  body.append(actions);
  if (stockPanel.querySelector("input")) body.append(stockPanel);
  if (wishPanel.querySelector("input")) body.append(wishPanel);
  body.append(tasks);
  recordFields.append(body);
  draw();
  updateCount();
  recordDialog.showModal();
}
