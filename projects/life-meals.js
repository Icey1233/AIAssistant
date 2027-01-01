"use strict";

const mealTimes = ["早餐", "午餐", "晚餐"];
const mealView = { day: "", tab: "餐单", query: "" };
const mealDefaults = { servings: 1, avoid: "", morning: 30, evening: 40, examples: true };
const mealExamples = [
  ["早餐", "牛奶燕麦杯", 5, "牛奶、燕麦、香蕉", "燕麦按包装说明煮好，加入牛奶和香蕉片。", "取出燕麦和小锅"],
  ["早餐", "鸡蛋三明治", 10, "鸡蛋、吐司、生菜", "煎熟鸡蛋，烤面包，夹入洗净的生菜。", "备好吐司和鸡蛋"],
  ["早餐", "苹果酸奶碗", 5, "苹果、酸奶、即食麦片", "苹果切丁，和酸奶、麦片一起拌匀。", ""],
  ["早餐", "玉米配煮蛋", 12, "熟玉米、鸡蛋", "蒸热玉米，鸡蛋煮熟剥壳。", ""],
  ["午晚餐", "番茄炒蛋盖饭", 15, "番茄、鸡蛋、米饭", "鸡蛋打散炒熟盛出。番茄炒出汁，倒回鸡蛋调味，配米饭。", "备好番茄和鸡蛋，确认有米饭"],
  ["午晚餐", "西兰花鸡肉饭", 20, "西兰花、鸡肉、米饭", "鸡肉切丁调味，西兰花焯熟。鸡肉炒熟后加入西兰花翻炒，配米饭。", "西兰花分小朵，备好鸡肉和米饭"],
  ["午晚餐", "香菇豆腐盖饭", 15, "香菇、豆腐、米饭", "香菇切片炒香，加入豆腐块、生抽和水炖熟，盖在米饭上。", "备好香菇、豆腐和米饭"],
  ["午晚餐", "青菜鸡蛋面", 12, "小青菜、面条、鸡蛋", "水开后下面条，加入鸡蛋和青菜煮熟，调味。", ""],
  ["午晚餐", "彩椒牛肉饭", 20, "彩椒、牛肉、米饭", "彩椒、牛肉切丝，先炒熟牛肉，再下彩椒翻炒调味，配米饭。", "备好彩椒、牛肉和米饭"],
  ["午晚餐", "胡萝卜蛋炒饭", 12, "胡萝卜、鸡蛋、米饭", "胡萝卜切丁炒软，倒入蛋液炒熟，再加米饭炒匀。", "备好米饭，胡萝卜切丁"],
  ["晚餐", "冬瓜虾仁汤面", 20, "冬瓜、虾仁、面条", "冬瓜切薄片煮软，加入面条、虾仁煮熟调味。", ""],
  ["晚餐", "土豆炖鸡", 35, "土豆、鸡肉、胡萝卜", "土豆和胡萝卜切块，鸡肉炒香。加水炖至全熟，收汁调味。", ""],
].map(([slot, title, minutes, ingredients, steps, prep]) => ({ slot, title, minutes, ingredients, steps, prep }));

function resetMeals() {
  Object.assign(mealView, { day: "", tab: "餐单", query: "" });
}

function openMeals(day = today) {
  requireLifeSpace();
  mealView.day = day;
  mealView.tab = "餐单";
  if (section === "meals") renderMeals();
  else location.hash = "meals";
}

function mealRecords(type) {
  return records.filter(item => item.kind === "meal" && item.type === type);
}

function mealPreferences() {
  return mealRecords("settings")[0] || mealDefaults;
}

function mealWords(text) {
  return [...new Set(text.split(/[、,，;；\n]+/).map(word => word.trim()).filter(Boolean))];
}

function validateMeal(item) {
  const count = n => Number.isSafeInteger(n) && n > 0;
  const text = key => typeof item[key] === "string";
  if (item.group !== "personal" || !text("title") || !item.title.trim()) throw new Error("请检查饮食记录的归属和名称。");
  if (item.type === "settings") {
    if (item.id !== "meal:settings" || !count(item.servings) || !count(item.morning) || !count(item.evening) ||
        !text("avoid") || typeof item.examples !== "boolean") throw new Error("请检查用餐人数、忌口和做饭时间。");
    return;
  }
  if (item.type === "ingredient") {
    if (!count(item.portions) || !text("expires") || (item.expires && !validDay(item.expires))) throw new Error("请检查食材份数和到期日期。");
    return;
  }
  if (item.type === "plan") {
    if (!mealTimes.includes(item.slot) || item.id !== mealPlanId(item.day, item.slot) ||
        typeof item.locked !== "boolean" || !count(item.servings)) throw new Error("请检查餐单日期和餐次。");
    if (item.original) {
      const prior = item.original;
      if (prior.original || prior.external || prior.empty || prior.type !== "plan" || prior.id !== item.id) {
        throw new Error("请检查原餐单。");
      }
      validateMeal(prior);
    }
    if (item.external === true || item.empty === true) return;
  } else if (item.type !== "recipe" || ![...mealTimes, "午晚餐"].includes(item.slot)) {
    throw new Error("请检查菜谱的餐次。");
  }
  if (!count(item.minutes) || !["ingredients", "steps", "prep"].every(text) || !mealWords(item.ingredients).length) {
    throw new Error("请填写用时和食材。");
  }
}

function mealPlanId(day, slot) {
  return "meal:" + day + ":" + slot;
}

function mealRecord(type, values, id = crypto.randomUUID(), day = today) {
  const item = { ...values, id, kind: "meal", group: "personal", type, day, updated: Date.now(), files: [] };
  validateMeal(item);
  return item;
}

function mealSummary(day) {
  if (group !== "personal") return "";
  const plans = mealRecords("plan").filter(item => item.day === day && !item.empty);
  return mealTimes.map(slot => {
    const plan = plans.find(item => item.slot === slot);
    return plan ? slot + " " + plan.title : "";
  }).filter(Boolean).join(" · ");
}

function editMealItem(type, item = {}) {
  requireLifeSpace();
  const recipe = type === "recipe";
  const settings = type === "settings";
  const title = settings ? "饮食偏好" : (item.id ? "编辑" : "添加") + (recipe ? "菜谱" : "食材");
  beginDialog(title, "保存", async data => {
    requireLifeSpace();
    if (item.id && !records.some(r => r.id === item.id && r.updated === item.updated)) throw new Error("记录已更新，请重新打开。");
    for (const key of Object.keys(data)) data[key] = data[key].trim();
    for (const key of ["minutes", "portions", "servings", "morning", "evening"]) {
      if (key in data) data[key] = Number(data[key]);
    }
    if (settings) {
      data.examples = recordForm.elements.examples.checked;
      data.title = title;
    }
    const entry = mealRecord(type, data, settings ? "meal:settings" : item.id, item.day);
    await persist([entry]);
    if (recipe) mealView.query = "";
    refreshView();
  });
  if (!settings) field("title", recipe ? "菜名" : "食材名", "text", item.title, true, true);
  if (settings) {
    field("servings", "用餐人数", "number", item.servings, true, true).min = 1;
    field("morning", "早晨做饭共计（分钟）", "number", item.morning, true).min = 1;
    field("evening", "晚餐上限（分钟）", "number", item.evening, true).min = 1;
    field("avoid", "排餐避开的关键词", "text", item.avoid, false, true).placeholder = "如 香菜、辣椒，按菜名、食材和做法匹配";
    field("examples", "排餐时也用示例菜谱", "checkbox", item.examples, false, true);
    recordFields.append(el("small", "full", "保存后用于下一次排餐，已选的菜可以单独更换。"));
  } else if (recipe) {
    field("slot", "适合餐次", [...mealTimes, "午晚餐"], item.slot || "午晚餐");
    field("minutes", "制作时间（分钟）", "number", item.minutes || 15, true).min = 1;
    field("ingredients", "食材名称（用顿号或换行分隔）", "textarea", item.ingredients, true, true).placeholder = "番茄、鸡蛋、米饭";
    field("steps", "用量与做法", "textarea", item.steps, false, true);
    field("prep", "前一晚顺手准备", "text", item.prep, false, true);
  } else {
    field("portions", "余量（可供几人次）", "number", item.portions || 1, true).min = 1;
    field("expires", "到期日", "date", item.expires);
  }
  if (item.id && !settings) {
    recordFields.append(button("移入回收站", async () => {
      await trash(item);
      if (!records.some(r => r.id === item.id)) recordDialog.close();
    }, "danger-link"));
  }
  recordDialog.showModal();
}

function addMealRecipe() {
  editMealItem("recipe");
}

function mealRecipes() {
  const prefs = mealPreferences();
  const avoid = mealWords(prefs.avoid);
  const recipes = mealRecords("recipe").sort((a, b) => b.updated - a.updated);
  if (prefs.examples) recipes.push(...mealExamples);
  return recipes.filter(recipe => !avoid.some(word =>
    [recipe.title, recipe.ingredients, recipe.steps, recipe.prep].some(text => text.includes(word))));
}

function mealFits(recipe, slot) {
  return recipe.slot === slot || (recipe.slot === "午晚餐" && slot !== "早餐");
}

// Plans snapshot the recipe, so later edits and deleted cookbooks cannot change past meals.
function mealPlan(day, slot, recipe, locked, previous) {
  const { title, minutes, ingredients, steps, prep, external, empty } = recipe;
  let original = null;
  if (external && previous && !previous.empty) original = previous.external ? previous.original : previous;
  return mealRecord("plan", { title, slot, minutes, ingredients, steps, prep, external, empty, locked, original,
    servings: mealPreferences().servings }, mealPlanId(day, slot), day);
}

function mealInventory() {
  return mealRecords("ingredient").map(item => ({ ...item }))
    .sort((a, b) => (a.expires || "9999-12-31").localeCompare(b.expires || "9999-12-31"));
}

function useMealStock(inventory, plan, missing) {
  if (!plan || plan.external || plan.empty) return;
  for (const name of mealWords(plan.ingredients)) {
    let required = plan.servings;
    for (const stock of inventory) {
      if (stock.title !== name || (stock.expires && stock.expires < plan.day)) continue;
      const used = Math.min(required, stock.portions);
      required -= used;
      stock.portions -= used;
      if (!required) break;
    }
    if (required && missing) missing.set(name, (missing.get(name) || 0) + required);
  }
}

function mealWeek(start) {
  return Array.from({ length: 7 }, (_, index) => addDays(start, index));
}

function generateMeals(days) {
  const recipes = mealRecipes();
  const prefs = mealPreferences();
  const stock = mealInventory();
  const preferred = new Set(firstKitchenFoods().map(item => item.title));
  const previous = new Map(mealRecords("plan").map(plan => [plan.id, plan]));
  const recent = new Map();
  const changes = [];
  for (const day of days) {
    const work = lifeDayMode(day) !== "休息日";
    let morningLeft = prefs.morning;
    for (const slot of mealTimes) {
      const old = previous.get(mealPlanId(day, slot));
      let plan = old;
      if (day >= today && !old?.locked) {
        let choice;
        if (slot === "晚餐" && lifeDayMode(day) === "加班晚归") {
          choice = { title: "外卖", external: true };
        } else {
          let limit = prefs.evening;
          if (slot === "早餐" || (work && slot === "午餐")) limit = morningLeft;
          if (work && slot === "早餐") {
            const lunch = previous.get(mealPlanId(day, "午餐"));
            const reserve = lunch?.locked ? lunch.minutes || 0 : Math.min(...recipes.filter(r => mealFits(r, "午餐")).map(r => r.minutes));
            if (reserve < limit) limit -= reserve;
          }
          const options = recipes.filter(r => mealFits(r, slot) && r.minutes <= limit);
          const scored = options.map(recipe => {
            let score = recipe.id ? 4 : 0;
            const lastDay = recent.get(recipe.title);
            if (lastDay) score -= Math.max(0, 5 - (Date.parse(day) - Date.parse(lastDay)) / dayMs) * 3;
            if (old?.title === recipe.title) score -= 6;
            for (const name of mealWords(recipe.ingredients)) {
              const match = stock.find(r => r.title === name && r.portions && (!r.expires || r.expires >= day));
              // Use each preference once per draft. Unknown portions cannot
              // satisfy an ingredient requirement or cancel a shopping suggestion.
              if (preferred.has(name) && (match || !stock.some(r => r.title === name))) score += 6;
              if (match) score += match.expires && match.expires <= addDays(day, 2) ? 7 : 2;
            }
            return { recipe, score };
          });
          choice = scored.sort((a, b) => b.score - a.score)[0]?.recipe;
        }
        plan = mealPlan(day, slot, choice || { title: "待选菜", empty: true }, false, old);
        changes.push(plan);
      }
      if (!plan || plan.empty || plan.external) continue;
      if (slot === "早餐") morningLeft -= plan.minutes;
      recent.set(plan.title, day);
      if (day >= today) {
        useMealStock(stock, plan);
        for (const name of mealWords(plan.ingredients)) preferred.delete(name);
      }
    }
  }
  return changes;
}

function chooseMeal(day, slot, current) {
  const choices = mealRecipes().filter(recipe => mealFits(recipe, slot));
  const options = choices.map((r, i) => [String(i), r.title + " · " + r.minutes + " 分钟"]);
  const selected = choices.findIndex(r => r.title === current?.title);
  const external = ["外卖", "在外吃"];
  options.push(...external, ["自由填写", "自己填菜名"], ["留空", "留空，下次自动安排"]);
  beginDialog(shortDay(day) + " · " + slot, "确定", async data => {
    requireLifeSpace();
    let choice = choices[Number(data.choice)];
    if (external.includes(data.choice)) choice = { title: data.choice, external: true };
    if (data.choice === "留空") choice = { title: "待选菜", empty: true };
    if (data.choice === "自由填写") {
      choice = { title: data.custom.trim(), external: true };
      if (!choice.title) throw new Error("请先填菜名。");
    }
    await persist([mealPlan(day, slot, choice, !choice.empty, current)]);
    refreshView();
  });
  const select = field("choice", "换一道或调整用餐方式", options,
    current?.external ? (external.includes(current.title) ? current.title : "自由填写") : String(selected), true, true);
  const custom = field("custom", "菜名（仅记餐名，跳过采购）", "text",
    select.value === "自由填写" ? current.title : "", false, true);
  const hint = el("p", "full meal-hint");
  recordFields.append(hint);
  select.onchange = () => {
    custom.parentElement.hidden = select.value !== "自由填写";
    const recipe = choices[Number(select.value)];
    hint.textContent = recipe ? [recipe.ingredients, recipe.steps].filter(Boolean).join("\n") : "";
    hint.hidden = !recipe;
  };
  select.onchange();
  recordDialog.showModal();
}

function mealDetails(recipe) {
  const body = el("div", "stack meal-details");
  body.append(el("small", "", recipe.slot + " · " + recipe.minutes + " 分钟"),
    el("strong", "", "食材"), el("p", "", recipe.ingredients));
  if (recipe.prep) body.append(el("strong", "", "前晚准备"), el("p", "", recipe.prep));
  if (recipe.steps) body.append(el("strong", "", "做法"), el("p", "", recipe.steps));
  if (recipe.type !== "plan") {
    body.append(button(recipe.id ? "编辑菜谱" : "另存为我的菜谱", () => {
      drawer.close();
      editMealItem("recipe", recipe);
    }, "primary"));
  }
  showDrawer(recipe.title, body);
}

function mealSchedule(main, days) {
  const plans = mealRecords("plan");
  const rows = new Map(plans.map(plan => [plan.id, plan]));
  const header = el("div", "meal-bar");
  header.append(el("h2", "", shortDay(days[0]) + " 起 · 七日餐单"));
  const dates = el("div", "meal-tools");
  for (const [label, delta, glyph] of [["前七天", -7, "left"], ["今天", 0, ""], ["后七天", 7, "right"]]) {
    const step = button(glyph ? "" : label, () => openMeals(delta ? addDays(days[0], delta) : today));
    if (glyph) step.append(icon(glyph));
    step.setAttribute("aria-label", label);
    dates.append(step);
  }
  const filled = plans.some(plan => days.includes(plan.day) && plan.day >= today && !plan.empty && !plan.locked);
  const generate = button(filled ? "重新排餐" : "一键排餐", () => runAction(async () => {
    requireLifeSpace();
    if (filled && !await ask("重新安排这七天？", "保留已过去的日期和手动选定的餐次，其余会根据偏好和冰箱余量重新搭配。", "重新排餐")) return;
    const changes = generateMeals(days);
    if (!changes.length) throw new Error("这些餐次都已手动选定，可点换菜单独调整。");
    if (changes.every(plan => plan.empty)) throw new Error("找不到合适的菜。请添加菜谱，或调整用时和忌口。");
    await persist(changes);
  }), "primary");
  generate.disabled = days.at(-1) < today;
  header.append(dates, generate);
  main.append(header);
  const selected = days[0];
  const prep = mealTimes.map(slot => rows.get(mealPlanId(addDays(selected, 1), slot))).filter(r => r?.prep);
  if (prep.length) {
    const strip = el("section", "meal-prep");
    strip.append(el("strong", "", selected === today ? "今晚顺手准备" : shortDay(selected) + " 晚上准备"));
    for (const recipe of prep) strip.append(el("div", "", recipe.slot + " · " + recipe.prep));
    main.append(strip);
  }
  const calendar = el("div", "meal-calendar");
  for (const day of days) {
    const line = el("div", "meal-day");
    const label = button("", () => openMeals(day), "meal-date");
    label.append(el("strong", "", day === today ? "今天" : "周" + "一二三四五六日"[lifeWeek(day).weekday - 1]),
      el("small", "", shortDay(day)));
    line.append(label);
    for (const slot of mealTimes) {
      const plan = rows.get(mealPlanId(day, slot));
      const cell = el("div", "meal-cell");
      const change = button(plan && !plan.empty ? "换菜" : "选菜", () => chooseMeal(day, slot, plan), "life-link");
      change.setAttribute("aria-label", shortDay(day) + slot + change.textContent);
      const info = button("", () => {
        if (!plan || plan.empty || plan.external) chooseMeal(day, slot, plan);
        else mealDetails(plan);
      }, "meal-info");
      const meta = [slot, plan?.minutes && plan.minutes + " 分钟", plan?.locked && "已选定"];
      info.append(el("small", "", meta.filter(Boolean).join(" · ")), el("strong", "", plan?.title || "待安排"));
      cell.append(info, change);
      if (plan?.original) {
        cell.append(button("恢复原定 · " + plan.original.title, () => runAction(async () => {
          requireLifeSpace();
          await persist([mealPlan(day, slot, plan.original, true)]);
        }), "meal-original"));
      }
      line.append(cell);
    }
    calendar.append(line);
  }
  main.append(calendar);
  const missing = plans.filter(p => p.empty && days.includes(p.day)).length;
  if (missing) main.append(el("p", "", missing + " 餐待选菜，可补充菜谱或调整制作时间。"));
}

function mealCookbook(main) {
  const toolbar = el("div", "meal-bar");
  const search = el("input");
  search.type = "search";
  search.placeholder = "搜菜名、食材";
  search.setAttribute("aria-label", search.placeholder);
  search.value = mealView.query;
  toolbar.append(search);
  const list = el("div", "meal-book");
  function filter() {
    mealView.query = search.value;
    list.replaceChildren();
    const recipes = mealRecords("recipe").sort((a,b) => b.updated - a.updated);
    if (mealPreferences().examples) recipes.push(...mealExamples);
    for (const recipe of recipes) {
      if (!(recipe.title + recipe.ingredients).toLowerCase().includes(search.value.trim().toLowerCase())) continue;
      const row = button("", () => mealDetails(recipe), "meal-recipe");
      row.append(el("small", "", [recipe.slot, recipe.minutes + " 分钟", recipe.id ? "我的菜谱" : "示例"].join(" · ")),
        el("strong", "", recipe.title), el("span", "", recipe.ingredients));
      list.append(row);
    }
    if (!list.childElementCount) list.append(el("p", "", "暂无匹配的菜谱。"));
  }
  search.oninput = filter;
  filter();
  main.append(toolbar, list);
}

function firstKitchenFoods() {
  return lifeItems("stock").filter(item => kitchenSupply(item) && item.useFirst && !item.wish && stockStatus(item) !== "empty");
}

function showMealPriorities(main) {
  const first = firstKitchenFoods();
  if (!first.length) return;
  const list = el("section", "meal-prep meal-first");
  list.append(el("strong", "", "优先吃掉"));
  for (const item of first) {
    const remove = button(item.title + " ×", () => runAction(() => lifeUpdate(item, {useFirst:false})), "life-link");
    remove.setAttribute("aria-label", "取消优先吃掉 " + item.title);
    list.append(remove);
  }
  main.append(list);
}

function mealShopping(main, days) {
  const stock = mealInventory();
  const missing = new Map();
  const plans = mealRecords("plan").filter(r => r.day >= today && days.includes(r.day) && !r.empty && !r.external)
    .sort((a, b) => a.day.localeCompare(b.day));
  for (const plan of plans) useMealStock(stock, plan, missing);
  const pending = lifeItems("buy").filter(item => !item.checked);
  const supplies = lifeItems("stock").filter(item => !item.wish && item.stockType !== "durable" && kitchenSupply(item));
  const inCart = (name, item) => pending.some(p => p.title === name || (item && p.stockId === item.id));
  main.append(el("h2", "", shortDay(days[0]) + " 至 " + shortDay(days.at(-1))),
    el("p", "", "按一人一餐汇总，先抵扣冰箱里登记的可用份数。厨房已有的食材请确认够不够，不会默认补买。"));
  if (!plans.length) {
    main.append(button("先排餐", () => openMeals(days[0]), "life-link"));
    return;
  }
  const list = el("div", "meal-list");
  const choices = [];
  for (const [name, count] of missing) {
    const hits = supplies.filter(item => item.title.trim() === name);
    const item = hits.length === 1 ? hits[0] : null;
    const queued = inCart(name, item);
    const row = el("div", "meal-stock");
    const have = item && ["ready","low"].includes(stockStatus(item));
    if (!queued && hits.length > 1) {
      row.append(el("strong","",name),el("small","","多件同名物资"),
        button("选择关联", () => lifeEdit({category:"buy", title:name, section:"食材"}), "life-link"));
    } else if (!queued && item && supplyModeOf(item) === "prep") {
      const task = pendingSupplyPrep(item);
      row.append(el("strong","",name),el("small","",count + " 份 · " + (have ? "确认是否够用" : "自己准备")),
        button(task ? "查看备菜" : "加入备菜", () => task ? preview(task) : runAction(() => queueSupplyPrep(item)), "life-link"));
    } else {
      const check = el("input");
      check.type = "checkbox";
      check.setAttribute("aria-label", "采购 " + name);
      check.disabled = queued;
      check.checked = !queued && (!item || stockStatus(item) === "empty");
      const hint = queued ? "已在待买" : have ? "厨房" + stockLabel(item) + "，确认是否够用" :
        item ? (supplyModeOf(item) === "demand" ? "按需购买" : stockLabel(item)) : "未关联物资";
      const label = el("label", "meal-pick");
      label.append(check, el("strong","",name), el("small","", count + " 份 · " + hint));
      row.append(label);
      choices.push({name, count, check, item});
    }
    list.append(row);
  }
  if (!missing.size) list.append(el("p", "", "冰箱里的食材够这几天用。"));
  const bar = el("div", "meal-tools");
  const add = button("加入待买", () => runAction(async () => {
    requireLifeSpace();
    const purchases = choices.filter(c => c.check.checked && !c.check.disabled).map(({name, count, item}) => {
      if (item && !lifeItems("stock").some(s => s.id === item.id && item.updated === s.updated)) throw new Error("厨房库存已变动，请重新打开采购。");
      if (lifeItems("buy").some(p => !p.checked && (p.title === name || (item && p.stockId === item.id)))) {
        throw new Error("待买清单已变化，请重新打开采购。");
      }
      const row = item ? newStockPurchase(item) : newLifeRecord({category:"buy", title:name, section:"食材", checked:false});
      row.note = count + " 人份 · " + shortDay(days[0]) + " 至 " + shortDay(days.at(-1));
      return row;
    });
    if (!purchases.length) throw new Error("先选择要买的食材。");
    add.disabled = true;
    try {
      await persist(purchases);
    } finally {
      add.disabled = false;
    }
  }), "primary");
  if (choices.some(c => !c.check.disabled)) bar.append(add);
  bar.append(button("查看待买", openShopping, "life-link"));
  main.append(list, bar);
}

function mealPantry(main) {
  const stock = mealInventory();
  main.append(lifeHeading("冰箱余量", "＋ 记食材", () => editMealItem("ingredient")));
  if (!stock.length) main.append(el("p", "", "记下家里现有的食材和可供几人次。排餐优先使用两天内到期的食材。"));
  for (const item of stock) {
    const row = el("div", "meal-stock");
    const name = button(item.title, () => editMealItem("ingredient", item), "meal-ingredient");
    const status = [item.portions + " 份"];
    if (item.expires) {
      if (item.expires < today) status.push("已过期");
      else if (item.expires === today) status.push("今天到期");
      else status.push(shortDay(item.expires) + " 到期");
    }
    const urgent = item.expires && item.expires <= addDays(today, 2);
    row.append(name, el("small", urgent ? "meal-expiry" : "", status.join(" · ")),
      button("用完了", () => trash(item), "life-link"));
    main.append(row);
  }
}

function renderMeals() {
  requireLifeSpace();
  const main = el("section", "meal-page");
  const tabs = el("div", "life-tabs");
  for (const tab of ["餐单", "菜谱", "冰箱", "采购"]) {
    const control = button(tab, () => {
      mealView.tab = tab;
      renderMeals();
    });
    control.setAttribute("aria-pressed", String(mealView.tab === tab));
    tabs.append(control);
  }
  const prefs = mealPreferences();
  tabs.append(button(prefs.servings + " 人 · 偏好", () => editMealItem("settings", prefs), "meal-settings"));
  main.append(tabs);
  if (["餐单", "冰箱", "菜谱"].includes(mealView.tab)) showMealPriorities(main);
  const days = mealWeek(mealView.day || today);
  if (mealView.tab === "菜谱") mealCookbook(main);
  else if (mealView.tab === "冰箱") mealPantry(main);
  else if (mealView.tab === "采购") mealShopping(main, days);
  else mealSchedule(main, days);
  results.replaceChildren(main);
}
