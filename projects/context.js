"use strict";

// Build a separate, readable projection. Never serialize a stored object or an attachment to the model.
function assistantExcerpt(item) {
  const content = [types[item.kind] || "项目"];
  if (item.kind === "life") {
    content.push(lifeCategories[item.category], lifeCycleLabel(item), item.place);
    if (item.time) content.push([item.time, item.endTime].filter(Boolean).join("–"));
    if (item.cycle) content.push(lifeMarked(item,today) ? "本期已勾选" : "尚未勾选");
    if (item.category === "buy") content.push(item.checked ? "已买到" : "待购买");
    if (item.category === "book") content.push(item.author, bookStatus(item), item.bookPage && "已读 " + item.bookPage + " 页");
  }
  if (item.projectId) content.push(projectLabel(item));
  if (item.kind === "todo") {
    content.push(...item.links.map((link) => projects.find((p) => p.id === link.id)?.title).filter(Boolean),
      todoState(item), item.priority + "优先级", item.plan && "计划 " + item.plan, item.due && "截止 " + item.due,
      item.completed && "完成 " + item.completed, item.completion?.text, item.checklist?.join(" / "));
  }
  if (!item.kind) content.push(statuses[item.status], item.end && "截止 " + item.end);
  if (item.kind === "feedback") {
    const last = historyFor(item).at(-1);
    content.push(last?.state || item.state, last && "最新进展 " + last.day + " " + last.text);
  }
  for (const key of ["day", "type", "title", "description", "step", "source", "person", "text",
    "result", "next", "blocker", "basis", "cause", "time", "version", "device", "platform", "scene", "note"]) {
    if (item.kind === "life" && (key === "day" || key === "time")) continue;
    if (typeof item[key] === "string") content.push(item[key]);
  }
  if (item.kind === "sample") {
    for (const [name, number] of Object.entries(item.metrics)) content.push(name + " " + number);
  }
  const line = content.filter(Boolean).join(" · ");
  return line.length > 700 ? line.slice(0, 700) + "…（已截取）" : line;
}

function assistantMaterials(question, project, intent) {
  const allowed = ["todo", "logs", "feedback", "archive", "knowledge", "sample", "release", "commit", "inbox", "follow"];
  if (group === "personal") allowed.push("life");
  const ids = project && projectBranchIds(project.id);
  const words = question.toLowerCase().match(/[a-z0-9_.-]+/g) || [];
  const pairs = [...question.toLowerCase().matchAll(/(?=([\u4e00-\u9fff]{2}))/g)].map((match) => match[1]);
  const query = [...new Set([...pairs, ...words])];
  const results = [];
  const candidates = [...projects.filter((p) => !p.archived), ...records.filter((r) => allowed.includes(r.kind))];
  for (const item of candidates) {
    if (group === "personal" && item.kind === "logs" && item.include === false) continue;
    if (item.kind === "archive" && isRetired(item)) continue;
    if (ids) {
      const relevant = !item.kind ? ids.has(item.id) : inDetail(item, ids) || (item.kind === "archive" && appliesTo(item, project));
      if (!relevant) continue;
    }
    const line = assistantExcerpt(item);
    const lower = line.toLowerCase();
    const hits = query.filter((word) => lower.includes(word)).length;
    let score = hits * 10;
    if (intent) {
      score = 0;
      if (item.kind === "life") {
        if (intent === "wrap" && item.marks?.includes(today)) score = 85;
        else if (item.category === "chore" && lifeDue(item,today) && !lifeMarked(item,today)) score = 70;
        else if (item.category === "buy" && !item.checked) score = 45;
        else if (item.category === "routine" && intent === "plan" && lifeDue(item,today) && !lifeMarked(item,today)) {
          const clock = new Date().toTimeString().slice(0,5);
          if (item.time >= clock) score = 55;
          else if (item.endTime > clock) score = 90;
        }
      } else if (item.kind === "todo") {
        if (item.done && item.completed === today && intent === "wrap") score = 110;
        if (!item.done && taskRank(item) < 5) score = 100 - taskRank(item) * 10;
      } else if (unresolved(item)) score = 75;
      else if (!item.kind && deadline(item).type) score = 80;
      else if (item.kind === "logs" && item.day === today) score = intent === "wrap" ? 105 : 45;
      else if (item.day === today && ["commit", "follow", "release", "sample", "feedback", "inbox"].includes(item.kind)) score = 55;
      else if (item.kind === "archive" && item.type === "硬性约束") score = 30;
    } else {
      if (item.kind === "life" && question.includes(item.title)) score += 50;
      if (/读书|在读|书架|读到/.test(question) && item.category === "book") score += item.reading ? 35 : 15;
      if (/准则|守则/.test(question) && item.category === "rule") score += item.checked ? 35 : 15;
      if (/买|补货/.test(question) && item.category === "buy" && !item.checked) score += 25;
      if (/家务|打扫/.test(question) && item.category === "chore" && lifeDue(item,today)) score += 20;
      if (project && item.kind === "archive") score += 12;
      if (/待办|任务|优先|今天/.test(question) && item.kind === "todo" && !item.done) score += 18 - taskRank(item);
      if (/跟进|反馈|卡点/.test(question) && unresolved(item)) score += 18;
      if (/性能|首屏|帧率|耗时/.test(question) && item.kind === "sample") score += 20;
      if (/复盘|日报|周报|总结/.test(question) && item.kind === "logs") score += 12;
    }
    if (score) results.push({ item, line, score });
  }
  return results.sort((a, b) => b.score - a.score || b.item.updated - a.item.updated);
}

function materialPicker(rows) {
  const panel = el("details", "source-picker");
  const summary = el("summary");
  const list = el("div", "stack");
  const choices = rows.slice(0, 18).map((row, index) => {
    const label = el("label");
    const check = el("input");
    check.type = "checkbox";
    check.checked = index < 8;
    label.append(check, el("span", "", row.line));
    list.append(label);
    return { ...row, check };
  });
  const chosen = () => choices.filter((c) => c.check.checked);
  const update = () => { summary.textContent = "附上资料 " + chosen().length + " / " + rows.length + " 条 · 查看原文与选择"; };
  list.onchange = update;
  const clear = button("全部取消", () => {
    for (const c of choices) c.check.checked = false;
    update();
  }, "link-button");
  panel.append(summary, clear, list);
  if (rows.length > choices.length) panel.append(el("small", "", "只列出相关度最高的 18 条，可缩小项目范围。"));
  update();
  return { panel, chosen };
}
