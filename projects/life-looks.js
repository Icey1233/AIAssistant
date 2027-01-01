"use strict";

let lookWeek = "";

function lookMonday(day) {
  const { monday, weekday } = lifeWeek(day);
  return weekday >= 6 ? addDays(monday, 7) : monday;
}

function lookFor(day) {
  return records.find(r => r.kind === "life" && r.category === "look" && r.onDay === day);
}

function validateLook(item) {
  if (!validDay(item.onDay) || item.id !== "look:" + item.onDay ||
      (item.outfit !== undefined && typeof item.outfit !== "string") || typeof item.hair !== "string" || typeof item.makeupStyle !== "string" ||
      !["随心", "不化妆", "化妆"].includes(item.makeup) || !Array.isArray(item.supplies) ||
      !item.supplies.every(s => typeof s?.id === "string" && (s.slot === undefined || typeof s.slot === "string") && typeof s.title === "string" && s.title.trim())) {
    throw new Error("请检查搭配日期、穿搭和用品。");
  }
  if (!item.outfit?.trim() && !item.hair && item.makeup === "随心" && !item.supplies.length && !item.note) {
    throw new Error("随意填一项就好，想留白也可以直接取消。");
  }
}

function lookText(item) {
  const style = item.makeup === "化妆" ? item.makeupStyle || "化妆" : item.makeup;
  return [item.outfit, item.hair, style === "随心" ? "" : style].filter(Boolean).join(" · ");
}

function lookSupplies(item) {
  const stock = new Map(lifeItems("stock").map(r => [r.id, r.title]));
  return item.supplies.map(s => (s.slot ? s.slot + " · " : "") + (stock.get(s.id) || s.title));
}

function lookDetails(item) {
  return [lookText(item), lookSupplies(item).join("、"), item.note].filter(Boolean).join(" · ");
}

function lookMorning(day, clock) {
  if (day !== today || clock < "05:00" || clock >= "12:00") return null;
  const item = lookFor(day);
  return item && preference("dismissedLook", "") !== day + ":" + item.updated ? item : null;
}

function washNote(item, day, clock) {
  if (item.category !== "routine" || (item.time && item.time >= "12:00") ||
      !/洗漱|洗脸|刷牙|洁面|晨间护肤|早间护肤|梳洗/.test(item.title) || /睡前|晚间|晚上/.test(item.title + (item.section || ""))) return "";
  const look = lookMorning(day, clock);
  return look ? "今日搭配 · " + lookDetails(look) : "";
}

function lookPreview(day, clock) {
  const board = el("section", "look-preview");
  const heading = el("header");
  const name = el("h2", "", "穿搭 · 妆发 · 配饰");
  name.prepend(icon("looks"));
  const weekly = button(day === today && lifeWeek(day).weekday >= 6 ? "安排下周" : "一周搭配", () => {
    lookWeek = day === today ? lookMonday(day) : lifeWeek(day).monday;
    location.hash = "looks";
  }, "life-link");
  weekly.append(icon("right"));
  heading.append(name, weekly);
  const morning = lookMorning(day, clock);
  const days = el("div", "look-preview-days");
  for (const date of [day, addDays(day, 1)]) {
    const item = lookFor(date);
    const label = date === today ? "今天" : date === addDays(today, 1) ? "明天" : shortDay(date);
    const card = button("", () => editLook(date), "look-preview-day");
    const content = el("span");
    const dismissed = item && date === today && preference("dismissedLook", "") === date + ":" + item.updated;
    const summary = item ? lookText(item) : "";
    const extra = item ? [lookSupplies(item).join("、"), item.note].filter(Boolean).join(" · ") : "";
    if (dismissed) content.append(el("span", "", "随心搭配 · 查看原计划"));
    else if (item) {
      content.append(el("strong", "", summary || extra));
      if (summary && extra) content.append(el("small", "", extra));
    } else {
      content.append(el("span", "", date === today ? "随心穿，点此安排" : "提前准备搭配"));
    }
    card.append(el("b", "", label), content, icon(item ? "pencil" : "plus"));
    days.append(card);
  }
  board.append(heading, days);
  if (morning) {
    const dismiss = button("今天随意", () => {
      remember("dismissedLook", day + ":" + morning.updated);
      renderLife();
    }, "life-link");
    dismiss.title = "收起今天的搭配和洗漱提示，保留计划";
    board.append(dismiss);
  }
  return board;
}

function lookPicker(supplies) {
  const stock = lifeItems("stock");
  const selected = new Map(supplies.map(s => [s.id, s]));
  const section = el("details", "full look-picker");
  section.open = supplies.length > 0;
  const search = el("input");
  search.type = "search";
  search.placeholder = "搜物品、分组或位置";
  search.setAttribute("aria-label", "搜索物品库");
  const chosen = el("div", "look-chips");
  const options = el("div", "look-options");
  const more = button("显示更多物品", () => { limit += 30; paint(); }, "life-link");
  let limit = 20;
  function paint() {
    chosen.replaceChildren();
    for (const [id, item] of selected) {
      const name = stock.find(s => s.id === id)?.title || item.title;
      const chip = button(name + " ×", () => { selected.delete(id); paint(); });
      chip.setAttribute("aria-label", "移除" + name);
      chosen.append(chip);
    }
    const query = search.value.trim().toLowerCase();
    const matches = stock.filter(s => !selected.has(s.id) &&
      [s.title, s.section, lifeRoomNames(s).join("、"), s.place].join(" ").toLowerCase().includes(query));
    options.replaceChildren();
    for (const s of matches.slice(0, limit)) {
      const pick = button(s.title, () => {
        selected.set(s.id, { id: s.id, title: s.title });
        search.value = "";
        limit = 20;
        paint();
      });
      const detail = [s.section, lifeRoomNames(s).join("、"), s.place].filter(Boolean).join(" · ");
      if (detail) pick.append(el("small", "", detail));
      options.append(pick);
    }
    more.hidden = matches.length <= limit;
    if (!matches.length) options.append(el("small", "", !stock.length ? "物品库还是空的，可以先写在备注里。" :
      query ? "没有匹配的物品，换个词试试。" : "已选好。"));
  }
  search.oninput = () => { limit = 20; paint(); };
  search.onkeydown = event => { if (event.key === "Enter") event.preventDefault(); };
  section.append(el("summary", "", "其他用品 · 从物品库多选"), chosen, search, options, more);
  recordFields.append(section);
  paint();
  return selected;
}

async function saveLook(day, original, extras, values) {
  requireLifeSpace();
  if (lookFor(day)?.updated !== original?.updated) throw new Error("当天安排有变，请重新打开。");
  const batch = [day, ...extras].map(date => {
    if (date !== day && lookFor(date)) throw new Error("选中的日期已有安排，请重新选择。");
    const title = shortDay(date) + " 搭配 · " + (lookText(values) || "用品与备注");
    const entry = newLifeRecord({ ...values, category: "look", onDay: date, title }, "look:" + date);
    return date === day && original ? { ...original, ...values, title } : entry;
  });
  await persist(batch);
  refreshView();
}

function editLook(day, template) {
  requireLifeSpace();
  const item = lookFor(day);
  const source = item || template || {};
  const { monday, weekday } = lifeWeek(day);
  const extras = [];
  beginDialog(shortDay(day) + " · 周" + "一二三四五六日"[weekday - 1] + "的搭配", "保存安排", async data => {
    await saveLook(day, item, extras.filter(box => box.checked).map(box => box.value), {
      outfit: data.outfit.trim(), hair: data.hair.trim(), makeup: data.makeup, makeupStyle: data.makeup === "化妆" ? data.makeupStyle.trim() : "",
      supplies: [...new Map([...selected.values(), ...products.values()].map(s => [s.id, s])).values()], note: data.note.trim(),
    });
  });
  field("outfit", "穿搭（选填）", "text", source.outfit, false, true).placeholder = "比如 米色毛衣、深蓝牛仔裤、短靴";
  const hair = field("hair", "发型", "text", source.hair);
  hair.placeholder = "比如低马尾";
  const makeup = field("makeup", "化妆吗", ["随心", "不化妆", "化妆"], source.makeup || "随心");
  const style = field("makeupStyle", "妆容", "text", source.makeupStyle, false, true);
  style.placeholder = "比如通勤淡妆";
  makeup.onchange = () => { style.parentElement.hidden = makeup.value !== "化妆"; };
  makeup.onchange();
  const products = lookProducts(source.supplies || []);
  const selected = lookPicker((source.supplies || []).filter(s => !s.slot));
  field("note", "备注或其他用品（选填）", "text", source.note, false, true);
  const repeat = el("div", "full look-repeat");
  repeat.append(el("small", "", "也用在这周的其他空白日"));
  for (let i = 0; i < 7; i++) {
    const date = addDays(monday, i);
    if (date === day || lookFor(date)) continue;
    const label = el("label", "check-field", "周" + "一二三四五六日"[i]);
    const check = el("input");
    check.type = "checkbox";
    check.value = date;
    label.prepend(check);
    repeat.append(label);
    extras.push(check);
  }
  if (extras.length) recordFields.append(repeat);
  if (item) recordFields.append(button("移入回收站", async () => {
    await trash(item);
    if (!lookFor(day)) recordDialog.close();
  }, "danger-link"));
  recordDialog.showModal();
}

function renderLooks() {
  requireLifeSpace();
  const monday = lookWeek || lookMonday(today);
  const current = lifeWeek(today).monday;
  const root = el("section", "look-week");
  const header = el("header", "look-head");
  const dates = el("div", "look-dates");
  const jump = target => { lookWeek = target; renderLooks(); };
  const arrow = n => {
    const action = button("", () => jump(addDays(monday, n)));
    action.setAttribute("aria-label", n < 0 ? "上一周" : "后一周");
    action.append(icon(n < 0 ? "left" : "right"));
    return action;
  };
  const year = monday.slice(0, 4) === today.slice(0, 4) ? "" : monday.slice(0, 4) + "年";
  dates.append(arrow(-7), el("strong", "", year + shortDay(monday) + " – " + shortDay(addDays(monday, 6))), arrow(7));
  const tabs = el("div", "look-tabs");
  for (const [title, target] of [["本周", current], ["下周", addDays(current, 7)]]) {
    const tab = button(title, () => jump(target));
    tab.setAttribute("aria-pressed", String(monday === target));
    tabs.append(tab);
  }
  const stock = button("添加物品", () => lifeEdit({ category: "stock" }), "life-link");
  stock.prepend(icon("plus"));
  header.append(dates, tabs, stock);
  root.append(header, el("p", "look-intro", "只安排想搭配的日子。生活手帐会展示今天和明天的搭配，早晨洗漱时轻轻提示。"));
  for (let i = 0; i < 7; i++) {
    const day = addDays(monday, i);
    const item = lookFor(day);
    const previous = lookFor(addDays(day, -7));
    const row = el("article", "look-row");
    const label = "周" + "一二三四五六日"[i];
    const date = el("div", "look-date");
    date.append(el("strong", "", day === today ? "今天" : label), el("small", "", shortDay(day)));
    if (day === today) row.classList.add("is-today");
    const info = el("div", "look-info");
    info.append(el("strong", "", item ? lookText(item) || "随心搭配" : "随心"));
    if (item) {
      const supplies = el("div", "look-chips");
      for (const name of lookSupplies(item)) supplies.append(el("span", "", name));
      if (supplies.childElementCount) info.append(supplies);
      if (item.note) info.append(el("small", "", item.note));
    } else if (previous) {
      info.append(button("沿用上周" + label.slice(1), () => editLook(day, previous), "life-link"));
    }
    const edit = button(item ? "调整" : "安排", () => editLook(day), "look-edit");
    edit.setAttribute("aria-label", (item ? "调整" : "安排") + shortDay(day) + label + "搭配");
    edit.prepend(icon(item ? "pencil" : "plus"));
    row.append(date, info, edit);
    root.append(row);
  }
  results.replaceChildren(root);
}

const wardrobeSlots = ["上装", "下装", "连衣裙", "套装", "外套", "内搭", "鞋子", "袜子", "包包", "腰带", "围巾", "手套"];
const lookGroups = [
  ["衣服与鞋包", wardrobeSlots],
  ["眼镜与护理", ["隐形眼镜", "美瞳", "框架眼镜", "保湿霜", "防晒", "润唇膏"]],
  ["底妆与定妆", ["妆前乳", "隔离", "素颜霜", "粉底", "气垫", "遮瑕", "散粉", "粉饼", "定妆喷雾"]],
  ["眉眼", ["眉笔", "眉粉", "染眉膏", "眼部打底", "眼影", "眼线", "卧蚕笔", "睫毛夹", "睫毛打底", "睫毛膏", "假睫毛", "双眼皮贴"]],
  ["面部提色与轮廓", ["腮红", "修容", "高光", "提亮", "鼻影"]],
  ["唇妆", ["唇线笔", "口红", "唇釉", "唇泥", "唇蜜", "唇彩"]],
  ["发型与发饰", ["发圈", "一字夹", "抓夹", "发箍", "发带", "梳子", "卷发棒", "直发夹", "蓬松喷雾", "定型喷雾", "护发精油"]],
  ["首饰与配饰", ["耳饰", "耳骨夹", "项链", "吊坠", "手链", "手镯", "戒指", "胸针", "脚链", "腕表", "丝巾", "帽子", "墨镜"]],
  ["工具与收尾", ["美妆蛋", "粉扑", "化妆刷", "棉签", "吸油纸", "香水"]],
];
const defaultLookSlots = ["隐形眼镜", "一字夹", "素颜霜", "粉底", "眉笔", "腮红", "口红", "耳饰", "项链"];

function lookTemplateRecord() {
  return lifeItems("lookTemplate")[0];
}

function validateLookTemplate(item) {
  if (item.id !== "look:template" || !Array.isArray(item.lookSlots) ||
      !item.lookSlots.every(slot => typeof slot === "string" && slot.trim() && slot.length <= 30)) {
    throw new Error("每个常用品类请填写 1 至 30 个字。");
  }
}

function editLookTemplate() {
  requireLifeSpace();
  const previous = lookTemplateRecord();
  const pinned = new Set(previous?.lookSlots ?? defaultLookSlots);
  const builtIn = new Set(lookGroups.flatMap(([, slots]) => slots));
  beginDialog("常用搭配模板", "保存模板", async data => {
    if (previous?.updated !== lookTemplateRecord()?.updated) throw new Error("模板有更新，请重新打开。");
    const extra = data.custom.split(/[,，、\n]/).map(s => s.trim()).filter(Boolean);
    const lookSlots = [...new Set([...pinned].filter(s => builtIn.has(s)).concat(extra))];
    const next = newLifeRecord({ title: "常用搭配模板", category: "lookTemplate", lookSlots }, "look:template");
    await persist([next]);
    refreshView();
  });
  recordFields.append(el("p", "full look-tip", "点选常用品类，安排搭配时会放在最前面。其他品类仍可展开，已经选好的搭配会保留。"));
  for (const [name, slots] of lookGroups) {
    const group = el("div", "full look-pins");
    group.append(el("strong", "", name));
    for (const slot of slots) {
      const pick = button(slot, () => {
        if (pinned.has(slot)) pinned.delete(slot);
        else pinned.add(slot);
        pick.setAttribute("aria-pressed", String(pinned.has(slot)));
      });
      pick.setAttribute("aria-pressed", String(pinned.has(slot)));
      group.append(pick);
    }
    recordFields.append(group);
  }
  const custom = field("custom", "自定义常用品类（用逗号分隔）", "text",
    [...pinned].filter(s => !builtIn.has(s)).join("、"), false, true);
  custom.placeholder = "还想加点什么？";
  recordDialog.showModal();
}

function lookMatches(item, slot) {
  const aliases = {
    上装: ["上衣", "上装", "毛衣", "针织", "衬衫", "打底衫", "卫衣", "T恤", "短袖", "背心"],
    下装: ["裤", "半裙", "半身裙", "短裙", "下装"], 连衣裙: ["连衣裙", "长裙", "吊带裙"],
    外套: ["外套", "大衣", "羽绒", "风衣", "西装", "夹克", "棉服", "开衫"],
    内搭: ["内搭", "打底", "背心", "保暖衣"], 鞋子: ["鞋", "靴"], 袜子: ["袜"],
    包包: ["背包", "挎包", "包包", "手袋", "手提包", "托特", "通勤包", "肩包", "腋下包", "帆布包"],
    腰带: ["腰带", "皮带", "腰封"],
    隐形眼镜: ["隐形", "日抛", "月抛", "年抛", "美瞳"], 美瞳: ["彩瞳", "美瞳"],
    耳饰: ["耳环", "耳钉", "耳坠", "耳夹", "耳圈", "耳饰"], 项链: ["项链", "锁骨链", "颈链", "颈圈"],
    手链: ["手链", "手串", "手绳"], 腕表: ["腕表", "手表"], 戒指: ["戒指", "指环", "尾戒"],
    粉底: ["粉底", "粉霜", "粉膏"], 口红: ["口红", "唇膏", "唇釉", "唇泥", "唇彩", "唇蜜"],
    发圈: ["皮筋", "发绳", "发圈"], 一字夹: ["一字夹", "发夹", "边夹"],
  };
  const text = item.title + " " + (item.section || "");
  return (aliases[slot] || [slot]).some(word => text.includes(word));
}

function lookProducts(supplies) {
  const stock = lifeItems("stock");
  const selected = new Map(supplies.filter(s => s.slot).map(s => [s.slot, s]));
  const favorites = new Set(lookTemplateRecord()?.lookSlots ?? defaultLookSlots);
  const root = el("div", "full look-products");
  const chosen = el("div", "look-chips");
  root.append(el("strong", "", "从物品库挑选"), el("small", "", "点品类选单品，也可以只写上面的穿搭。"), chosen);
  const chooser = el("div", "look-chooser");
  const controls = new Map();
  let active = "";
  function paint() {
    chosen.replaceChildren();
    for (const [slot, product] of selected) {
      const title = stock.find(s => s.id === product.id)?.title || product.title;
      const chip = button(slot + " · " + title + " ×", () => {
        selected.delete(slot);
        paint();
      });
      chip.setAttribute("aria-label", "移除" + slot + " " + title);
      chosen.append(chip);
    }
    for (const [key, control] of controls) control.setAttribute("aria-pressed", String(selected.has(key)));
  }
  function choose(slot, container) {
    if (active === slot && chooser.isConnected) {
      active = "";
      chooser.remove();
      return;
    }
    active = slot;
    const search = el("input");
    search.type = "search";
    search.placeholder = "在全部物品里搜名称、色号或分组";
    search.setAttribute("aria-label", "选择" + slot);
    search.onkeydown = event => { if (event.key === "Enter") event.preventDefault(); };
    const options = el("div", "look-options");
    const close = () => { active = ""; chooser.remove(); controls.get(slot).focus(); };
    const cancel = button("收起", close, "life-link");
    const head = el("div", "look-choice-head");
    head.append(el("strong", "", slot), cancel);
    chooser.replaceChildren(head, search, options);
    container.after(chooser);
    function filter() {
      const query = search.value.trim().toLowerCase();
      const found = stock.filter(s => [s.title, s.section, s.place, lifeRoomNames(s).join("、")].join(" ").toLowerCase().includes(query));
      const preferred = found.filter(s => lookMatches(s, slot));
      const others = found.filter(s => !lookMatches(s, slot));
      options.replaceChildren();
      for (const [title, list] of [["匹配的物品", preferred], ["其他物品", others]]) {
        if (!list.length) continue;
        options.append(el("small", "look-option-label", title));
        for (const item of list) {
          const pick = button(item.title, () => {
            selected.set(slot, { slot, id: item.id, title: item.title });
            paint();
            close();
          });
          const detail = [item.section, lifeRoomNames(item).join("、"), item.place].filter(Boolean).join(" · ");
          if (detail) pick.append(el("small", "", detail));
          options.append(pick);
        }
      }
      if (!found.length) options.append(el("small", "", stock.length ? "没有匹配的物品，试试别的关键词。" : "请先在物品库添加产品。"));
      options.scrollTop = 0;
    }
    search.oninput = filter;
    filter();
  }
  function group(parent, slots) {
    const line = el("div", "look-pins");
    for (const slot of slots) {
      const control = button(slot, () => choose(slot, line));
      controls.set(slot, control);
      line.append(control);
    }
    parent.append(line);
  }
  const known = new Set(lookGroups.flatMap(([, slots]) => slots));
  for (const slot of selected.keys()) if (!known.has(slot)) favorites.add(slot);
  const clothes = wardrobeSlots.filter(slot => !favorites.has(slot));
  if (clothes.length) {
    root.append(el("small", "look-option-label", "衣服与鞋包"));
    group(root, clothes);
  }
  root.append(el("small", "look-option-label", "常用搭配"));
  group(root, favorites);
  const more = el("details", "look-more");
  more.append(el("summary", "", "更多品类"));
  for (const [name, slots] of lookGroups) {
    const others = slots.filter(s => !controls.has(s));
    if (!others.length) continue;
    more.append(el("small", "look-option-label", name));
    group(more, others);
  }
  root.append(more);
  recordFields.append(root);
  paint();
  return selected;
}
