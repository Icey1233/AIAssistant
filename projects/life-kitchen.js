"use strict";

// These are suggestions, never a migration. The source key survives a rename.
const kitchenTasks = [
  ["close", "厨房收尾", "每日", /厨房收尾|饭后整理|饭后清理厨房/, null, true],
  ["fridge", "整理冰箱剩余食物", "周末", /整理冰箱$|清理冰箱$|剩菜|剩余食物/, "冰箱", true],
  ["hob", "清洁灶台及周围油污", "周末", /灶台|灶具/, null, true],
  ["sink", "清洁水槽和下水口", "周末", /水槽|下水口|洗菜池/, null, true],
  ["floor", "清洁厨房地面", "周末", /地面|拖地|拖厨房/, null, true],
  ["appliances", "擦拭厨房电器外部", "周末", /电器外|电器表面/],
  ["towel", "清洗擦手巾", "周末", /擦手巾|擦手毛巾/, "擦手巾"],
  ["window", "擦窗户", "双周", /窗户|窗玻璃/],
  ["panel", "擦拭防油墙贴", "双周", /墙贴|防油墙/, "防油墙贴"],
  ["rack", "清洁调料架和瓶身", "双周", /调料架|调味架|瓶身/],
  ["bin", "清洗厨房垃圾桶", "双周", /垃圾桶/],
  ["cool", "清洁冰箱内部", "每月", /冰箱内部|冰箱内壁|深度清洁冰箱/, "冰箱"],
  ["freeze", "整理冷冻食品", "每月", /冷冻|冻货/],
  ["pantry", "整理米面粮油和干货", "每月", /米面|粮油|干货/],
  ["doors", "擦拭橱柜门及把手", "每月", /柜门|把手/],
  ["tools", "检查刷具和清洁工具", "每月", /清洁工具|刷具/],
  ["kettle", "检查热水壶水垢", "每月", /水垢|水壶除垢/, "热水壶"],
  ["microwave", "清洁微波炉内部", "每月", /微波炉/, "微波炉"],
  ["fryer", "清洁空气炸锅", "每月", /空气炸锅/, "空气炸锅"],
  ["hood", "清理抽油烟机", "每季度", /油烟机/, "抽油烟机"],
  ["cupboard", "整理橱柜内部", "每季度", /橱柜内部|整理橱柜/],
  ["seasoning", "检查长期存放的食品和调味料", "每季度", /调味料|长期存放/],
];

function kitchenChoreSteps(item) {
  if (item.sourceKey !== "kitchen-task-close" && !(item.title === "厨房收尾" && lifeRoomNames(item).includes("厨房"))) return;
  return button("步骤", () => {
    const list = el("ol", "kitchen-steps");
    for (const step of ["清洗用过的餐具和锅具", "擦净灶台和操作台", "清理水槽和过滤网",
        "收好剩余食物", "处理垃圾，清理地面残渣"]) list.append(el("li", "", step));
    showDrawer("厨房收尾", list, el("small","","按需处理，收尾后勾一次完成。今天没用厨房，可以跳过本次。"));
  }, "life-link");
}

function kitchenTaskOptions(area) {
  const inRoom = r => lifeRoomNames(r).includes(area);
  const chores = lifeItems("chore").filter(inRoom);
  const stock = lifeItems("stock").filter(s => inRoom(s) && !s.wish && stockStatus(s) !== "empty");
  const missing = chores.filter(c => c.maintenanceId && c.cycle !== "暂停" && !stock.some(r => r.id === c.maintenanceId));
  const options = [];
  for (const [tag,title,cycle,similar,appliance,suggested] of kitchenTasks) {
    const key = "kitchen-task-" + tag;
    const match = stock.filter(s => s.title === appliance);
    const source = match.length === 1 ? match[0] : null;
    const prior = chores.find(c => c.sourceKey === key || similar.test(c.title));
    if (prior) continue;
    if (["kettle","microwave","fryer","panel"].includes(tag) && !source) continue;
    options.push({title,cycle,key,source,suggested});
  }
  return {options, missing};
}

function kitchenChoreTools(area) {
  const {options, missing} = kitchenTaskOptions(area);
  const tools = el("div","kitchen-chores");
  if (!options.length && !missing.length) return tools;
  const action = missing.length ? "查看维护建议 · " + missing.length + " 项关联有变化" : "选择厨房家务";
  tools.append(button(action, () => editKitchenTasks(area), "life-link"));
  const equipment = options.filter(s => s.source && s.source.stockType === "durable");
  if (equipment.length) tools.append(el("small", "", equipment.map(s=>s.source.title).slice(0,3).join("、") + "可关联维护"));
  return tools;
}

function editKitchenTasks(area) {
  requireLifeSpace();
  const {options, missing} = kitchenTaskOptions(area);
  const choices = [];
  beginDialog("厨房家务与电器维护", "保存所选安排", async () => {
    requireLifeSpace();
    const current = kitchenTaskOptions(area);
    const batch = [];
    for (const {entry, check, pause} of choices) {
      if (!check.checked) continue;
      if (pause) {
        if (!current.missing.some(row => row.id === entry.id)) throw new Error("关联物资有变化，请重新打开。");
        batch.push(roomUpdate(entry, {cycle:"暂停"}));
        continue;
      }
      const match = current.options.find(o => o.key === entry.key);
      if (!match || match.source?.id !== entry.source?.id) throw new Error("已有类似家务或物资有变化，请重新打开。");
      const data = {category:"chore",title:entry.title, cycle:entry.cycle, area, areas:[area], sourceKey:entry.key};
      if (entry.source) data.maintenanceId = entry.source.id;
      let id = "life:source:" + entry.key;
      // Re-adding a removed suggestion must preserve the old record in Trash.
      if (allRecords.some(r => r.id === id)) id = crypto.randomUUID();
      batch.push(newLifeRecord(data,id));
    }
    if (!batch.length) throw new Error("先勾选要添加或暂停的家务。");
    await persist(batch);
    refreshView();
  });
  recordFields.append(el("p", "full", "只添加勾选的项目。已有的类似家务已略过，检查物资由大扫除统一安排。"));
  const sectionTitle = title => recordFields.append(el("strong","full kitchen-task-title",title));
  if (missing.length) sectionTitle("关联物资已缺少或移出，可选择暂停");
  for (const entry of missing) {
    const check = field("pause-" + entry.id, "暂停 · " + entry.title, "checkbox", false, false, true);
    choices.push({entry,check,pause:true});
  }
  let period = "";
  for (const entry of options) {
    if (entry.cycle !== period) {
      period = entry.cycle;
      sectionTitle(period === "双周" ? "每两周 · 双周周末" : period);
    }
    const label = entry.title + (entry.source ? " · 关联" + entry.source.title : "");
    const check = field(entry.key, label, "checkbox", Boolean(entry.suggested), false, true);
    choices.push({entry,check});
  }
  recordDialog.showModal();
}
