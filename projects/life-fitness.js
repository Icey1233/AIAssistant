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
  const task = item.type === "task";
  const validId = id => typeof id === "string" && /^fitness:task:[\da-f-]{36}$/.test(id);
  if (task ? !validId(item.id) || typeof item.time !== "string" || item.time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(item.time)
    : item.type !== "session" || item.id !== "fitness:session:" + item.day ||
      item.taskIds !== undefined && (!Array.isArray(item.taskIds) || !item.taskIds.every(validId))) {
    throw new Error("请检查训练任务和时间。");
  }
  if (!(task && item.minutes === null) && (!Number.isInteger(item.minutes) || item.minutes < 1 || item.minutes > 1440) ||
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

function fitnessTasks(day) {
  return records.filter(r => r.kind === "fitness" && r.type === "task" && r.day === day)
    .sort((a, b) => (a.time || "24:00").localeCompare(b.time || "24:00") || a.updated - b.updated);
}

function fitnessWhen(task) {
  return [task.time, task.minutes && task.minutes + " 分钟"].filter(Boolean).join(" · ") || "时间灵活";
}

function openFitness(day) {
  fitnessDate = day;
  location.hash = "fitness";
}

function fitnessHomeNotices(host, day) {
  const slot = fitnessWeek(day).days.find(s => s.date === day);
  for (const task of slot.pending) {
    host.append(homeNotice("fitness", task.title, "今日健身 · " + fitnessWhen(task), () => openFitness(day)));
  }
  if (!slot.tasks.length && slot.planned && !slot.done) {
    const routine = lifeItems("routine").find(isFitnessRoutine);
    host.append(homeNotice("fitness", "今天是健身日", [routine?.time, "安排训练"].filter(Boolean).join(" · "),
      () => openFitness(day)));
  }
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
    const regular = routine ? lifeDue(routine, date) : week?.plan[index] ?? [2, 5, 6].includes(index);
    const tasks = fitnessTasks(date);
    const pending = tasks.filter(task => !log?.taskIds?.includes(task.id));
    return { date, log, done, regular, tasks, pending, planned: regular || tasks.length > 0 };
  });
  return { monday, week, days, goal: week?.goal ?? 3, count: days.filter(slot => slot.done).length };
}

function fitnessSummary(day) {
  const { count, goal, days } = fitnessWeek(day);
  const next = days.find(slot => slot.date >= day && (slot.pending.length || slot.planned && !slot.done));
  const follow = next && (next.date === day ? "当天有训练" : "下次 " + shortDay(next.date));
  return [count + " / " + goal + " 次", follow].filter(Boolean).join(" · ");
}

async function saveFitness(entry, original) {
  requireLifeSpace();
  const { type, day } = entry;
  const id = type === "task" ? original?.id || "fitness:task:" + crypto.randomUUID() : "fitness:" + type + ":" + day;
  if (records.find(r => r.id === id)?.updated !== original?.updated) {
    throw new Error("这天的记录已更新，请重新打开后再编辑。");
  }
  const item = { ...entry, id, kind: "fitness", group, updated: Date.now(), files: [] };
  validateFitness(item);
  await persist([item]);
  if (type !== "week" && section === "fitness") fitnessDate = day;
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
  recordFields.append(el("small", "full", "这里只改本周作息。单独添加的训练任务可以在对应日期改期或取消。"));
  for (const [index, slot] of days.entries()) {
    const weekday = "周" + "一二三四五六日"[index];
    const name = shortDay(slot.date) + " " + weekday;
    const line = el("label", "full fitness-plan-day", name);
    const current = el("span", "", slot.regular ? "训练" : "休息");
    const select = selectBox(name, [["", "跟随作息"], ["true", "训练"], ["false", "休息"]],
      String(plan[index] ?? ""), value => {
        plan[index] = value ? value === "true" : null;
        current.textContent = plan[index] === (week?.plan[index] ?? null) ? (slot.regular ? "训练" : "休息") : "待调整";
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

function fitnessMoves(exercises) {
  const moves = [];
  for (const row of exercises.children) {
    const [name, sets, reps, kg] = row.querySelectorAll("input");
    if (![name, sets, reps, kg].some(input => input.value.trim())) continue;
    const number = input => input.value === "" ? null : input.valueAsNumber;
    moves.push({ name: name.value.trim(), sets: number(sets), reps: number(reps), kg: number(kg) });
  }
  return moves;
}

function fitnessMoveFields(exercises, moves) {
  for (const move of moves?.length ? moves : [{}]) exercises.append(fitnessExercise(move));
  const extra = button("＋ 添加动作", () => {
    const row = fitnessExercise();
    exercises.append(row);
    row.querySelector("input").focus();
  }, "life-link");
  recordFields.append(el("small", "full", "动作（选填）　组数 × 每组次数 · 重量 kg"), exercises, extra);
}

function editFitnessTask(day, original) {
  requireLifeSpace();
  const exercises = el("div", "full fitness-exercises");
  beginDialog(original ? "编辑健身计划" : "添加健身任务", "保存计划", async data => {
    if (original && fitnessLog(day)?.taskIds?.includes(original.id)) throw new Error("任务已完成，请重新打开健身专区。");
    if (data.day < today) throw new Error("请选择今天或之后的日期。");
    await saveFitness({
      type: "task", day: data.day, time: data.time, title: data.title.trim(),
      minutes: data.minutes ? Number(data.minutes) : null, exercises: fitnessMoves(exercises), note: data.note.trim(),
    }, original);
  });
  field("title", "想练什么", "text", original?.title, true, true).placeholder = "例如 拉伸带放松、跳绳";
  field("day", "训练日期", "date", day < today ? today : day, true).min = today;
  field("time", "时间（选填）", "time", original?.time);
  const minutes = field("minutes", "预计分钟数（选填）", "number", original?.minutes ?? "", false, true);
  minutes.min = 1;
  minutes.max = 1440;
  fitnessMoveFields(exercises, original?.exercises);
  field("note", "器材或备注（选填）", "textarea", original?.note, false, true);
  recordFields.append(el("small", "full", "训练当天在生活首页提示，不改变固定作息。"));
  if (original) recordFields.append(button("移入回收站", async () => {
    await trash(original);
    if (!records.some(r => r.id === original.id)) recordDialog.close();
  }, "danger-link"));
  recordDialog.showModal();
}

function editFitness(day = today, copy, task) {
  requireLifeSpace();
  const original = fitnessLog(day);
  const initial = task && original ? {
    title: original.title + "、" + task.title,
    minutes: task.minutes ? original.minutes + task.minutes : null,
    exercises: [...original.exercises, ...task.exercises],
  } : original || task || copy;
  const exercises = el("div", "full fitness-exercises");
  const links = new Map();
  beginDialog(original ? "编辑训练" : "记录训练", "保存训练", async data => {
    if (data.day > today) throw new Error("请填写已经完成的训练。");
    if (!original && fitnessLog(data.day)) throw new Error("这天已有记录，请打开当天训练补充动作。");
    const taskIds = [];
    for (const [plan, control] of links) {
      if (!control.checked) continue;
      if (records.find(r => r.id === plan.id)?.updated !== plan.updated || data.day !== plan.day) {
        throw new Error("训练计划已更新，请重新打开。");
      }
      taskIds.push(plan.id);
    }
    await saveFitness({
      type: "session", day: data.day, title: data.title.trim(), minutes: Number(data.minutes),
      exercises: fitnessMoves(exercises), taskIds, note: data.note.trim(),
    }, original);
  });
  const date = field("day", "训练日期", "date", day, true);
  date.max = today;
  date.readOnly = Boolean(original || task);
  const minutes = field("minutes", original && task ? "当天总时长（已记 " + original.minutes + " 分钟）" : "实际时长（分钟）", "number", initial?.minutes ?? (task ? "" : 30), true);
  minutes.min = 1;
  minutes.max = 1440;
  field("title", "训练内容", "text", initial?.title || "健身房训练", true, true);
  if (task && original) recordFields.append(el("small", "full", "已合并当天记录和本次动作，请核对总时长与内容。"));
  const linked = el("div", "full fitness-links");
  function showTasks() {
    links.clear();
    linked.replaceChildren();
    for (const plan of fitnessTasks(date.value)) {
      const checked = task?.id === plan.id || original?.taskIds?.includes(plan.id);
      const control = field("finished-" + plan.id, "已完成 · " + plan.title, "checkbox", Boolean(checked));
      linked.append(control.parentElement);
      links.set(plan, control);
    }
    linked.hidden = !links.size;
  }
  recordFields.append(linked);
  date.onchange = showTasks;
  showTasks();
  fitnessMoveFields(exercises, initial?.exercises);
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
  if (slot.pending.length && slot.date >= today) return "计划";
  if (slot.done) return "已练";
  if (!slot.planned) return "休息";
  return slot.date < today ? "未记" : "计划";
}

function fitnessDetails(item) {
  const list = el("div", "fitness-details");
  list.append(el("strong", "", item.title + " · " + (item.type === "task" ? fitnessWhen(item) : item.minutes + " 分钟")));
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
  const status = active.done ? "已训练" : active.regular ? "训练日" : active.tasks.length ? "自主训练" : "休息日";
  const detail = el("div");
  detail.append(el("h2", "", title + " · " + status));
  if (active.log) detail.append(fitnessDetails(active.log));
  else if (active.done) detail.append(el("p", "", "已在作息里打卡，可以补充时长和动作。"));
  else if (active.regular) {
    const routine = lifeItems("routine").find(isFitnessRoutine);
    if (routine) detail.append(el("p", "", [routine.time, routine.title, routine.note].filter(Boolean).join(" · ")));
  } else if (!active.tasks.length && date >= today) detail.append(el("p", "", "想动一动也可以临时加练，原来的作息照旧。"));
  if (date === today) actions.append(button("＋ 临时加练", () => editFitnessTask(date), "life-link"));
  if (date > today) actions.append(button("安排这一天", () => editFitnessTask(date), "life-link"));
  if (date <= today) {
    const previous = logs.find(log => log.day < date);
    if (!active.log && previous) actions.append(button("沿用上次动作", () => editFitness(date, previous), "life-link"));
    const label = active.log ? "编辑训练" : active.done ? "补充训练" : "记录训练";
    actions.append(button(label, () => editFitness(date), active.pending.length ? "life-link" : "primary"));
  }
  focus.append(detail, actions);
  page.append(header, panel, focus);
  if (active.tasks.length) {
    const plans = el("section", "fitness-plans");
    plans.append(el("h2", "", "当天计划"));
    for (const task of active.tasks) {
      const row = el("article", "fitness-task");
      const tools = el("div", "row-tools");
      if (active.pending.includes(task)) {
        tools.append(button(date < today ? "改期" : "编辑", () => editFitnessTask(date, task), "life-link"));
        if (date <= today) tools.append(button("练完记录", () => editFitness(date, null, task), "primary"));
      } else {
        tools.append(el("small", "", "已完成"));
      }
      row.append(fitnessDetails(task), tools);
      plans.append(row);
    }
    page.append(plans);
  }
  const upcoming = records.filter(r => r.kind === "fitness" && r.type === "task" && r.day > today && r.day !== date)
    .sort((a, b) => a.day.localeCompare(b.day) || (a.time || "24:00").localeCompare(b.time || "24:00"));
  if (upcoming.length) {
    const next = el("section", "fitness-plans");
    next.append(el("h2", "", "接下来的计划"));
    for (const task of upcoming.slice(0, 5)) {
      const link = button("", () => choose(task.day), "fitness-next");
      link.append(el("time", "", shortDay(task.day)), el("span", "", task.title), el("small", "", fitnessWhen(task)), icon("right"));
      next.append(link);
    }
    page.append(next);
  }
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
