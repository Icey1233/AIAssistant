"use strict";

let fitnessDate = "";
let fitnessHistoryLimit = 5;

function resetFitness() {
  fitnessDate = "";
  fitnessHistoryLimit = 5;
}

function validateFitness(item) {
  if (item.group !== "personal" || !validDay(item.day) || typeof item.title !== "string" || !item.title.trim()) {
    throw new Error("健身记录的归属、日期或名称有误。");
  }
  if (item.type === "week") {
    if (item.id !== "fitness:week:" + item.day || lifeWeek(item.day).monday !== item.day ||
        !Number.isInteger(item.goal) || item.goal < 1 || item.goal > 7 ||
        !Array.isArray(item.plan) || item.plan.length !== 7 ||
        !item.plan.every(value => value === null || typeof value === "boolean")) {
      throw new Error("请检查本周目标和训练日期。");
    }
    return;
  }
  if (item.type !== "session" || item.id !== "fitness:session:" + item.day ||
      !Number.isInteger(item.minutes) || item.minutes < 1 || item.minutes > 1440 ||
      typeof item.note !== "string" || !Array.isArray(item.exercises)) {
    throw new Error("请检查训练日期、时长和内容。");
  }
  for (const move of item.exercises) {
    if (typeof move?.name !== "string" || !move.name.trim() ||
        [move.sets, move.reps].some(n => n !== null && (!Number.isSafeInteger(n) || n < 1)) ||
        (move.kg !== null && (!Number.isFinite(move.kg) || move.kg < 0))) {
      throw new Error("请填写动作名称，组数和次数应是正整数，重量应为非负数。");
    }
  }
}

function fitnessRecord(type, day) {
  const id = "fitness:" + type + ":" + day;
  return records.find(item => item.kind === "fitness" && item.id === id);
}

function fitnessLog(day) {
  return fitnessRecord("session", day);
}

function fitnessDayOverride(day) {
  const { monday, weekday } = lifeWeek(day);
  return fitnessRecord("week", monday)?.plan[weekday - 1] ?? null;
}

function isFitnessRoutine(item) {
  return item.category === "routine" && (item.route === "training" ||
    !item.route && (item.sourceKey === "sheet0-r13cd" || /^健身(?:\s|$)/.test(item.title)));
}

function fitnessWeek(day) {
  const { monday } = lifeWeek(day);
  const week = fitnessRecord("week", monday);
  const routine = lifeItems("routine").find(isFitnessRoutine);
  const days = Array.from({ length: 7 }, (_, index) => {
    const date = addDays(monday, index);
    const log = fitnessLog(date);
    const done = Boolean(log || routine && lifeMarked(routine, date));
    const planned = routine ? lifeDue(routine, date) : week?.plan[index] ?? [2, 5, 6].includes(index);
    return { date, log, done, planned };
  });
  return { monday, week, days, goal: week?.goal ?? 3, count: days.filter(slot => slot.done).length };
}

function fitnessSummary(day) {
  const { count, goal, days } = fitnessWeek(day);
  const next = days.find(slot => slot.date >= day && slot.planned && !slot.done);
  const follow = next && (next.date === day ? "当天有训练" : "下次 " + shortDay(next.date));
  return [count + " / " + goal + " 次", follow].filter(Boolean).join(" · ");
}

async function saveFitness(entry, original) {
  requireLifeSpace();
  const { type, day } = entry;
  if (fitnessRecord(type, day)?.updated !== original?.updated) {
    throw new Error("这天的记录已更新，请重新打开后再编辑。");
  }
  const item = { ...entry, id: "fitness:" + type + ":" + day, kind: "fitness", group, updated: Date.now(), files: [] };
  validateFitness(item);
  await persist([item]);
  if (type === "session" && section === "fitness") fitnessDate = day;
  refreshView();
}

function editFitnessWeek({ monday, week, goal, days }) {
  requireLifeSpace();
  const plan = week?.plan.slice() || days.map(() => null);
  beginDialog("调整训练周", "应用到这一周", data => saveFitness({
    type: "week", day: monday, title: shortDay(monday) + " 起的训练计划", goal: Number(data.goal), plan,
  }, week));
  const target = field("goal", "这周想练几次", "number", goal, true, true);
  target.min = 1;
  target.max = 7;
  recordFields.append(el("small", "full", "调换日期时，把原来那天改为休息，再选一天补练。"));
  for (const [index, slot] of days.entries()) {
    const weekday = "周" + "一二三四五六日"[index];
    const name = shortDay(slot.date) + " " + weekday;
    const line = el("label", "full fitness-plan-day", name);
    const current = el("span", "", fitnessStatus(slot));
    const select = selectBox(name, [["", "跟随作息"], ["true", "训练"], ["false", "休息"]],
      String(plan[index] ?? ""), value => {
        plan[index] = value ? value === "true" : null;
        current.textContent = slot.done || plan[index] === (week?.plan[index] ?? null) ? fitnessStatus(slot) : "待调整";
      });
    line.append(current, select);
    recordFields.append(line);
  }
  recordDialog.showModal();
}

function fitnessExercise(move = {}) {
  const row = el("div", "fitness-exercise");
  function input(key, label, type) {
    const input = el("input");
    input.type = type;
    input.placeholder = label;
    input.setAttribute("aria-label", label);
    input.value = move[key] ?? "";
    if (type === "number") {
      input.min = key === "kg" ? 0 : 1;
      input.step = key === "kg" ? "any" : 1;
      input.inputMode = key === "kg" ? "decimal" : "numeric";
    }
    row.append(input);
  }
  input("name", "动作", "text");
  input("sets", "组", "number");
  input("reps", "次数", "number");
  input("kg", "kg", "number");
  const remove = button("", () => row.remove());
  remove.setAttribute("aria-label", "移除动作");
  remove.append(icon("close"));
  row.append(remove);
  return row;
}

function editFitness(day = today, copy) {
  requireLifeSpace();
  const original = fitnessLog(day);
  const initial = original || copy;
  const exercises = el("div", "full fitness-exercises");
  beginDialog(original ? "编辑训练" : "记录训练", "保存训练", async data => {
    if (data.day > today) throw new Error("请填写已经完成的训练。");
    if (!original && fitnessLog(data.day)) throw new Error("这天已有记录，请打开当天训练补充动作。");
    const moves = [];
    for (const row of exercises.children) {
      const [name, sets, reps, kg] = row.querySelectorAll("input");
      if (![name, sets, reps, kg].some(input => input.value.trim())) continue;
      const number = input => input.value === "" ? null : input.valueAsNumber;
      moves.push({ name: name.value.trim(), sets: number(sets), reps: number(reps), kg: number(kg) });
    }
    await saveFitness({
      type: "session", day: data.day, title: data.title.trim(), minutes: Number(data.minutes),
      exercises: moves, note: data.note.trim(),
    }, original);
  });
  const date = field("day", "训练日期", "date", day, true);
  date.max = today;
  date.readOnly = Boolean(original);
  const minutes = field("minutes", "时长（分钟）", "number", initial?.minutes ?? 30, true);
  minutes.min = 1;
  minutes.max = 1440;
  field("title", "训练内容", "text", initial?.title || "健身房训练", true, true);
  for (const move of initial?.exercises.length ? initial.exercises : [{}]) exercises.append(fitnessExercise(move));
  const extra = button("＋ 添加动作", () => {
    const row = fitnessExercise();
    exercises.append(row);
    row.querySelector("input").focus();
  }, "life-link");
  recordFields.append(el("small", "full", "动作（选填）　组数 × 每组次数 · 重量 kg"), exercises, extra);
  field("note", "训练感受或下次计划", "textarea", original?.note || "", false, true);
  if (original) {
    recordFields.append(button("移入回收站", async () => {
      await trash(original);
      if (!fitnessLog(day)) recordDialog.close();
    }, "danger-link"));
  }
  recordDialog.showModal();
}

function fitnessStatus(slot) {
  if (slot.done) return "已练";
  if (!slot.planned) return "休息";
  return slot.date < today ? "未记" : "计划";
}

function fitnessDetails(item) {
  const list = el("div", "fitness-details");
  list.append(el("strong", "", item.title + " · " + item.minutes + " 分钟"));
  for (const move of item.exercises) {
    const sets = move.sets ? move.sets + " 组" : "";
    const reps = move.reps ? move.reps + " 次" : "";
    const load = move.kg === null ? "" : move.kg + " kg";
    const text = [move.name, [sets, reps].filter(Boolean).join(" × "), load].filter(Boolean).join("　");
    list.append(el("span", "", text));
  }
  if (item.note) list.append(el("p", "", item.note));
  return list;
}

function renderFitness() {
  requireLifeSpace();
  const date = fitnessDate || pickedDay || today;
  const schedule = fitnessWeek(date);
  const { monday, count, days, goal } = schedule;
  const minutes = days.reduce((sum, slot) => sum + (slot.log?.minutes || 0), 0);
  const active = days.find(slot => slot.date === date);
  const page = el("section", "fitness-page");
  const logs = records.filter(item => item.kind === "fitness" && item.type === "session" && item.day !== date)
    .sort((a, b) => b.day.localeCompare(a.day));
  function choose(next) {
    fitnessDate = next;
    renderFitness();
  }
  const header = el("div", "fitness-bar");
  const week = el("div", "row-tools");
  function arrow(amount, name, glyph) {
    const control = button("", () => choose(addDays(date, amount)));
    control.setAttribute("aria-label", name);
    control.append(icon(glyph));
    return control;
  }
  week.append(arrow(-7, "上一周", "left"), el("strong", "", shortDay(monday) + " – " + shortDay(days[6].date)),
    arrow(7, "下一周", "right"));
  if (date !== today) week.append(button("今天", () => choose(today), "life-link"));
  header.append(week, button("调整训练周", () => editFitnessWeek(schedule), "life-link"));

  const panel = el("div", "fitness-week");
  const progress = el("div", "fitness-progress");
  progress.append(el("strong", "", String(count)), el("span", "", "/ " + goal + " 次"),
    el("small", "", "已记录 " + minutes + " 分钟"));
  const strip = el("div", "fitness-dates");
  for (const [index, slot] of days.entries()) {
    const entry = button("", () => choose(slot.date));
    entry.dataset.state = fitnessStatus(slot);
    entry.setAttribute("aria-label", shortDay(slot.date) + " " + fitnessStatus(slot));
    entry.setAttribute("aria-pressed", String(slot === active));
    if (slot.date === today) entry.setAttribute("aria-current", "date");
    entry.append(el("span", "", "一二三四五六日"[index]), el("b", "", Number(slot.date.slice(8))),
      el("span", "", fitnessStatus(slot)));
    strip.append(entry);
  }
  panel.append(progress, strip);
  const focus = el("section", "fitness-focus");
  const actions = el("div", "row-tools");
  const title = date === today ? "今天" : shortDay(date);
  const status = active.done ? "已训练" : active.planned ? "训练日" : "休息日";
  const detail = el("div");
  detail.append(el("h2", "", title + " · " + status));
  if (active.log) detail.append(fitnessDetails(active.log));
  else if (active.done) detail.append(el("p", "", "已在作息里打卡，可以补充时长和动作。"));
  else if (active.planned) {
    const routine = lifeItems("routine").find(isFitnessRoutine);
    if (routine) detail.append(el("p", "", [routine.time, routine.title, routine.note].filter(Boolean).join(" · ")));
  }
  if (date <= today) {
    const previous = logs.find(log => log.day < date);
    if (!active.log && previous) actions.append(button("沿用上次动作", () => editFitness(date, previous), "life-link"));
    const label = active.log ? "编辑训练" : active.done ? "补充训练" : "记录训练";
    actions.append(button(label, () => editFitness(date), "primary"));
  }
  focus.append(detail, actions);
  page.append(header, panel, focus);
  const history = el("section", "fitness-history");
  history.append(el("h2", "", "其他训练记录"));
  if (!logs.length && !active.log) history.append(el("p", "", "记录第一次训练，下一次可以直接沿用动作。"));
  for (const log of logs.slice(0, fitnessHistoryLimit)) {
    const row = el("article");
    row.append(el("time", "", log.day), fitnessDetails(log), button("编辑", () => editFitness(log.day), "life-link"));
    history.append(row);
  }
  if (logs.length > fitnessHistoryLimit) history.append(button("更早的训练", () => {
    fitnessHistoryLimit += 10;
    renderFitness();
  }, "life-link"));
  if (logs.length || !active.log) page.append(history);
  results.replaceChildren(page);
}
