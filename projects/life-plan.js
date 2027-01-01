"use strict";

function daySettings(day) {
  return records.find(item => item.kind === "lifeDay" && item.day === day) || {};
}

function validateLifeDay(item) {
  const badList = list => list !== undefined && (!Array.isArray(list) || list.some(id => typeof id !== "string" || !id));
  if (item.group !== "personal" || !validDay(item.day) || item.id !== "lifeDay:" + item.day ||
      (item.mode !== "" && !lifeDayModes.includes(item.mode)) ||
      [item.low, item.rain].some(value => value !== undefined && typeof value !== "boolean") ||
      badList(item.skip) || badList(item.keep)) throw new Error("生活作息日期设置无效");
}

async function updateLifeDay(day, patch) {
  requireLifeSpace();
  const item = { mode: "", files: [], ...daySettings(day), ...patch, kind: "lifeDay",
    id: "lifeDay:" + day, group: "personal", day, updated: Date.now() };
  validateLifeDay(item);
  const batch = [item];
  if (patch.mode !== undefined && day >= today) {
    const dinner = mealRecords("plan").find(r => r.id === mealPlanId(day, "晚餐"));
    if (dinner && !dinner.locked && !dinner.empty) {
      if (patch.mode === "加班晚归" && !dinner.external) {
        batch.push(mealPlan(day, "晚餐", { title: "外卖", external: true }, false, dinner));
      } else if (patch.mode !== "加班晚归" && dinner.external && dinner.original) {
        batch.push({ ...dinner.original, updated: Date.now() });
      }
    }
  }
  await persist(batch);
  lifeChoice = "";
}

function trainingPlanned(item, day) {
  if (item.cycle === "暂停" || (item.onDay && item.onDay !== day) || !dayMatches(item.dayType, day)) return false;
  return fitnessDayOverride(day) ?? baseLifeDue(item, day);
}

function allowedToday(item, day, settings) {
  if (lifeMarked(item, day)) return true;
  if (settings.skip?.includes(item.id)) return false;
  return !settings.low || item.essential === "保留" || settings.keep?.includes(item.id);
}

// A training session, its packing list and its commute always follow the same decision.
function scheduledToday(item, day, settings, routines) {
  if (isFitnessRoutine(item)) return trainingPlanned(item, day);
  if (!baseLifeDue(item, day)) return false;
  if (item.route === "rain") return Boolean(settings.rain);
  if (item.route !== "gym" && item.route !== "direct") return true;
  const training = (routines || lifeItems("routine")).find(isFitnessRoutine);
  const gym = Boolean(training && trainingPlanned(training, day) && allowedToday(training, day, settings));
  return item.route === "gym" ? gym : !gym;
}

function lifeDue(item, day) {
  const settings = daySettings(day);
  return scheduledToday(item, day, settings) && includedInPlan(item, day, settings);
}

function includedInPlan(item, day, settings) {
  if (choreSkipped(item, day)) return false;
  return item.category === "check" || item.route === "gym" || allowedToday(item, day, settings);
}

function planAction(item, day, restore = false, current = item) {
  if (item.category === "chore" && (!restore || choreSkipped(item, day))) {
    return choreSkipAction(current, day, item);
  }
  const control = button(restore ? "恢复" : "跳过", () => runAction(async () => {
    const settings = daySettings(day);
    const skip = (settings.skip || []).filter(id => id !== item.id);
    const keep = (settings.keep || []).filter(id => id !== item.id);
    if (!restore) skip.push(item.id);
    else if (settings.low) keep.push(item.id);
    await updateLifeDay(day, { skip, keep });
  }), "life-link plan-action");
  control.title = (restore ? "恢复" : "仅当天跳过") + " · " + item.title;
  return control;
}

function planBar(day) {
  const bar = el("div", "plan-bar");
  const settings = daySettings(day);
  const low = Boolean(settings.low);
  const mode = button(low ? "保底中 · 恢复日常" : "保底模式", () =>
    runAction(() => updateLifeDay(day, { low: !low, keep: [] })), "plan-mode");
  mode.setAttribute("aria-pressed", String(low));
  mode.prepend(icon("activity"));
  bar.append(mode);
  if (day === today) bar.append(button("＋ 临时加练", () => editFitnessTask(day), "life-link"));
  const names = [...new Set(lifeItems("check").map(item => item.section))];
  for (const role of ["出门", "回家"]) {
    const name = names.find(value => packRole(value) === role);
    if (name) bar.append(button(role + "清单", () => openPack(name, day), "life-link"));
  }
  const hidden = lifeItems("routine", "chore").filter(item => scheduledToday(item, day, settings) &&
    !lifeDue(item, day)).sort(byLifeTime);
  const replaced = settings.mode ? lifeItems("routine").filter(item => item.dayType &&
    !dayMatches(item.dayType, day) && scheduledToday({ ...item, dayType: "" }, day, settings) &&
    (item.dayType === standardLifeDay(day) || item.dayType === "非晚归日" ||
     item.dayType === "上班日" && standardLifeDay(day) === "正常上班")).sort(byLifeTime) : [];
  if (hidden.length || replaced.length) {
    const rows = hidden.map(item => {
      const row = el("div", "life-line");
      const text = el("span", "plan-text", item.title);
      if (item.note) text.append(el("small", "", item.note));
      row.append(el("time", "", item.time || "随时"), text, planAction(item, day, true));
      return row;
    });
    for (const item of replaced) {
      const row = el("div", "life-line");
      row.append(el("time", "", item.time || "随时"), el("span", "plan-text", item.title),
        el("small", "", "已改为" + settings.mode));
      rows.push(row);
    }
    const fold = lifeGroup("skipped-" + day, "原计划里还有", rows);
    if (replaced.length) fold.append(button("恢复默认日程", () => runAction(() =>
      updateLifeDay(day, { mode: "" })), "life-link"));
    if (hidden.some(item => !choreSkipped(item, day))) fold.append(button("恢复当天安排", () => runAction(() =>
      updateLifeDay(day, { low: false, skip: [], keep: [] })), "life-link"));
    bar.append(fold);
  }
  return bar;
}

function lifeDigest(day) {
  const strip = el("section", "plan-digest");
  function add(key, title, summary, action) {
    const link = button("", action);
    const words = el("span");
    words.append(el("strong", "", title), el("small", "", summary));
    link.append(icon(key), words, icon("right"));
    strip.append(link);
  }
  add("meals", "一周饮食", mealSummary(day) || "一键安排七天三餐", () => openMeals(day));
  add("cats", "猫咪档案", catSummary(day) || catProfiles().map(cat => cat.title).join(" · ") || "添加猫咪",
    () => { location.hash = "cats"; });
  add("fitness", "健身专区", fitnessSummary(day), () => openFitness(day));
  return strip;
}

function packRole(name) {
  if (/回家|进门/.test(name)) return "回家";
  if (/出门|通勤/.test(name)) return "出门";
  return "";
}

function packControls(day) {
  const line = el("div", "plan-bar");
  const date = el("input");
  date.type = "date";
  date.value = day;
  date.setAttribute("aria-label", "清单日期");
  date.onchange = () => {
    if (!validDay(date.value)) return;
    packedDay = date.value === today ? "" : date.value;
    renderPacking();
  };
  line.append(date);
  if (selectedPack) line.append(button("＋ 仅这一天", () =>
    lifeEdit({ category: "check", section: selectedPack, onDay: day }), "life-link"));
  if (packRole(selectedPack) === "出门") {
    const rain = Boolean(daySettings(day).rain);
    const toggle = button(rain ? "下雨 · 已开启" : "下雨", () =>
      runAction(() => updateLifeDay(day, { rain: !rain })), "plan-mode");
    toggle.setAttribute("aria-pressed", String(rain));
    line.append(toggle);
  }
  return line;
}

function packTasks(day) {
  const role = packRole(selectedPack);
  if (!role) return [];
  const tasks = plannedTasks().filter(task => {
    if (task.group !== "personal" || (task.plan || task.due || task.day) !== day) return false;
    if (task.pack) return task.pack === role;
    const home = /回家|进门|取快递|拿快递|收快递/.test(task.title);
    return home ? role === "回家" : role === "出门" && /出门|带上|带去|带饭|倒垃圾|寄快递/.test(task.title);
  });
  return tasks.length ? [lifeHeading("顺手办 · " + tasks.length), ...tasks.map(task => taskLine(task))] : [];
}
