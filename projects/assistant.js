"use strict";

const captureModes = { auto: "自动", todo: "待办", feedback: "反馈", logs: "日志", chat: "聊天" };

function captureKind(text) {
  if (/待办|提醒我|安排一下|记得/.test(text)) return "todo";
  if (/日志|日报/.test(text)) return "logs";
  if (/反馈|报了个|提出需求/.test(text)) return "feedback";
  if (/完成了|修复了|已完成|(?:今天|昨天)(?:做|修复|优化|处理|测试|解决|完成)/.test(text)) return "logs";
  if (/明天|后天|下周|截止|优先级|加急|周[一二三四五六日天]/.test(text)) return "todo";
  return "chat";
}

function captureDate(text, task) {
  const match = text.match(/(?:\d{4}[-/年])?\d{1,2}[月/]\d{1,2}[日号]?|\d{4}-\d{1,2}-\d{1,2}|前天|昨天|今天|明天|后天|(?:本|这|下)?周[一二三四五六日天]/);
  if (!match) return null;
  const token = match[0];
  const relative = ["前天", "昨天", "今天", "明天", "后天"];
  let day;
  if (relative.includes(token)) {
    day = addDays(today, relative.indexOf(token) - 2);
  } else if (token.includes("周")) {
    const weekday = (new Date(today).getUTCDay() + 6) % 7;
    let offset = "一二三四五六日".indexOf(token.at(-1).replace("天", "日")) - weekday;
    if (token.startsWith("下") || (token.startsWith("周") && offset < 0)) offset += 7;
    day = addDays(today, offset);
  } else {
    const parts = token.match(/\d+/g);
    if (parts.length === 2) parts.unshift(today.slice(0, 4));
    day = parts.map((part) => part.padStart(2, "0")).join("-");
    if (!validDay(day)) throw new Error("请核对日期 " + token + "。");
  }
  if (!task) return { token, day };
  const before = text.slice(0, match.index);
  const after = text.slice(match.index + token.length);
  const prefix = before.match(/(?:截止到?|截至|最晚|计划于?|从)\s*$/)?.[0] || "";
  const suffix = after.match(/^\s*(?:截止|到期|之前|前|开始)/)?.[0] || "";
  const due = /截止|截至|最晚|到期|前/.test(prefix + suffix);
  return { token: prefix + token + suffix, day, due };
}

function captureProject(text, selected) {
  if (selected) return projects.find((p) => p.id === selected);
  const lower = text.toLowerCase();
  const matches = projects.filter((p) => lower.includes(p.title.toLowerCase()));
  const leaves = matches.filter((p) => !matches.some((other) => ancestors(other).includes(p)));
  if (leaves.length > 1) throw new Error("匹配到多个项目，请在上方选定录入项目。");
  return leaves[0] || detailProject;
}

function localCapture(text, kind, project) {
  const task = kind === "todo";
  let body = text;
  if (project) {
    const at = text.toLowerCase().indexOf(project.title.toLowerCase());
    if (at >= 0) body = text.slice(0, at) + text.slice(at + project.title.length);
  }
  const date = captureDate(body, task);
  if (date) body = body.replace(date.token, "");
  const second = task && date && captureDate(body, task);
  if (second) body = body.replace(second.token, "");
  const priority = body.match(/([高中低])优先级|优先级[为：:\s]*([高中低])|紧急|加急/);
  if (task && priority) body = body.replace(priority[0], "");
  body = body.replace(/^[\s，,：:、]*(?:请|帮我|麻烦|给|为|在|把|的|我想|提醒我|记得|\s)*(?:新增|添加|加|记下|记|写|记录|创建|新建)?(?:一个|一条|个|条)?(?:工作日志|日志|待办事项|待办|反馈|日报)[\s，,：:、]*/, "").trim();
  const clean = (value) => value.replace(/^[\s，,：:、。]+|[\s，,：:、。]+$/g, "");
  if (task) {
    const title = clean(body.replace(/^(?:请|帮我|给|为|提醒我|记得|在|\s)+/, ""));
    const plan = date?.due ? second?.day : date?.day;
    const due = date?.due ? date.day : second?.day;
    return { title, priority: priority ? priority[1] || priority[2] || "高" : "中",
      plan: plan || "", due: due || "" };
  }
  if (kind === "logs") return { day: date?.day || today, text: clean(body) || text };
  const person = colleagues().find((p) => text.includes(p.name));
  const reporter = body.match(/(?:策划|投放|测试|美术)\s*([\p{L}·]{2,10}?)\s*(?:反馈|说)/u)?.[1];
  const source = sources.find((s) => body.split("反馈")[0].includes(s)) || sources.find((s) => person?.role.includes(s));
  const title = clean(body.replace(/^.{0,20}?反馈(?:说|了)?[：:，,\s]*/, ""));
  return { title: title || text, text, day: date?.day || today, person: reporter || person?.name || "",
    source: source || "其他", type: /希望|建议|需求|想要/.test(text) ? "需求" : "问题" };
}

function captureInstructions(mode) {
  const kind = mode === "auto" ? "todo（待办）、feedback（反馈）、logs（工作日志）、chat（普通对话）之一" : mode;
  return [
    "你是项目管理助手。只输出一个 JSON 对象，字段放在顶层。今天是 " + today + "，日期用 YYYY-MM-DD。",
    "kind 为 " + kind + "。缺少的信息留空，不虚构事实。",
    mode === "auto" && '提问、闲聊和请求建议时直接回答，格式为 {"kind":"chat","answer":"你的回答"}。只有用户要记录工作时才生成记录。',
    "todo：title 事项、priority 高/中/低、plan 计划日期、due 截止日期、text 备注。",
    "feedback：title 简述、text 原话、source " + sources.join("/") + "、person 反馈人、type " + feedbackTypes.join("/") + "、day 收到日期。",
    "logs：text 工作内容、result 结果、blocker 卡点、next 下一步、day 工作日期。",
  ].filter(Boolean).join("\n");
}

// Accept only draft fields. IDs, ownership, files and persistence stay in the existing editors.
function readCapture(answer, mode) {
  const data = JSON.parse(answer.trim().replace(/^\x60{3}(?:json)?\s*|\x60{3}$/gi, ""));
  if (mode === "auto" && data?.kind === "chat" && typeof data.answer === "string" && data.answer.trim()) {
    return { kind: "chat", answer: data.answer.trim() };
  }
  const fields = { todo: ["title", "priority", "plan", "due", "text"],
    feedback: ["title", "text", "source", "person", "type", "day"], logs: ["text", "result", "blocker", "next", "day"] };
  if (typeof data?.kind !== "string" || !Object.hasOwn(fields, data.kind) || (mode !== "auto" && data.kind !== mode)) {
    throw new Error("无法识别记录类型。");
  }
  const draft = {};
  for (const key of fields[data.kind]) {
    if (typeof data[key] === "string" && data[key].trim()) draft[key] = data[key].trim();
  }
  for (const key of ["plan", "due", "day"]) {
    if (draft[key] && !validDay(draft[key])) throw new Error("请核对返回的日期。");
  }
  if (draft.priority && !priorities.includes(draft.priority)) delete draft.priority;
  if (draft.source && !sources.includes(draft.source)) draft.source = "其他";
  if (!draft.title && !draft.text) throw new Error("接口没有返回记录内容。");
  return { kind: data.kind, draft };
}

function setupAssistant() {
  const dialog = $("#assistant");
  const target = $("#assistant-project");
  const thread = $("#assistant-thread");
  const input = $("#assistant-input");
  const submit = $("#assistant-preview");
  const configButton = $("#assistant-config");
  const local = $("#assistant-local");
  const shortcuts = $("#assistant-shortcuts");
  const hint = $("#assistant-hint");
  let mode = "auto";
  let previous;

  function update() {
    const config = aiConnection();
    const kind = mode === "auto" ? captureKind(input.value) : mode;
    configButton.textContent = config.model ? config.model + " · 设置" : "连接 Codex";
    configButton.title = config.endpoint || "连接本机 Codex 或自定义接口";
    input.placeholder = mode === "chat" ? "输入问题，发送前可以核对内容…" : "问个问题，或用一句话记下工作…";
    submit.textContent = config.endpoint ? "预览发送" : "连接 AI";
    hint.textContent = config.codex ? "本机 Codex" : config.endpoint ? "确认后发送" : "AI 未连接";
    local.hidden = kind === "chat";
    local.textContent = "本地记" + captureModes[kind];
    local.disabled = !input.value.trim();
    submit.disabled = !!config.endpoint && !input.value.trim();
    for (const item of shortcuts.children) item.setAttribute("aria-pressed", String(item.dataset.mode === mode));
  }

  function start() {
    mode = "auto";
    previous = null;
    input.value = "";
    const intro = el("div", "assistant-intro");
    intro.append(el("h3", "", "今天想聊点什么？"), el("p", "", "可以直接提问，也可以把工作整理成草稿。"));
    for (const [key, glyph, example] of [
      ["todo", "check", "明天验证广告播放，高优先级"],
      ["feedback", "list", "策划小林反馈：首次加载时黑屏"],
      ["logs", "document", "今天修复了启动卡顿，首屏快了 0.5 秒"],
      ["chat", "spark", "Unity 首屏加载慢，应该先测哪些指标？"],
    ]) {
      const choice = button("", () => {
        mode = key;
        input.value = example;
        update();
        input.focus();
      });
      choice.append(icon(glyph), el("span", "", example), icon("right"));
      intro.append(choice);
    }
    thread.replaceChildren(intro);
    update();
  }

  function append(label, text, style) {
    thread.querySelector(".assistant-intro")?.remove();
    const row = el("article", style);
    row.append(el("small", "", label), el("p", "", text));
    thread.append(row);
    row.scrollIntoView({ block: "start" });
    return row;
  }

  function editDraft(kind, draft, project, text) {
    if (kind === "feedback" && !project) throw new Error("请先在上方选择反馈所属的项目。");
    draft.projectId = project?.id || "";
    draft.group = project?.group || scope.value;
    if (draft.person) {
      const matches = colleagues().filter((p) => p.name === draft.person);
      if (matches.length === 1) draft.contactId = matches[0].id;
    }
    if (kind === "todo") editTodo(null, draft);
    else openEntry(kind, null, draft);
    recordDialog.addEventListener("close", () => {
      if (recordDialog.returnValue !== "saved") return;
      append("我", text, "question");
      append("小助手", captureModes[kind] + "已保存", "saved");
      input.value = "";
      mode = "auto";
      update();
    }, { once: true });
  }

  function review(text, config) {
    const request = new AbortController();
    const choice = mode;
    const modal = el("dialog", "review assistant-review");
    const body = el("div", "stack");
    const prompt = el("textarea");
    prompt.rows = 5;
    prompt.setAttribute("aria-label", "发送内容");
    prompt.value = text;
    const instructions = choice === "chat" ? "" : captureInstructions(choice);
    const cancel = button("取消", () => modal.close());
    const error = el("p");
    error.setAttribute("role", "alert");
    error.hidden = true;
    const send = button("确认发送", async () => {
      if (!prompt.value.trim()) return message(error, "请填写要发送的内容。");
      const question = prompt.value.trim();
      const sent = instructions ? instructions + "\n原文：" + question : question;
      send.disabled = prompt.disabled = true;
      send.textContent = "处理中…";
      cancel.textContent = "停止";
      message(error);
      try {
        let answer = await requestAI(config, [{ role: "user", content: sent }], request.signal);
        if (!modal.open) return;
        if (instructions) {
          const result = readCapture(answer, choice);
          if (result.kind !== "chat") {
            const project = captureProject(question, target.value);
            modal.close();
            return editDraft(result.kind, result.draft, project, question);
          }
          answer = result.answer;
        }
        modal.close();
        append("我", question, "question");
        const row = append(config.model, answer, "answer");
        const copy = button("复制回答", async () => {
          try {
            await copyText(answer);
            copy.textContent = "已复制";
          } catch (e) { copy.textContent = e.message; }
        }, "link-button");
        row.append(copy);
        previous = { question, answer };
        input.value = "";
        update();
      } catch (e) {
        const reason = e instanceof SyntaxError ? "接口返回格式有误，请重试或改用本地录入。" : e.message;
        if (modal.open) message(error, reason);
        else if (!request.signal.aborted) append("小助手", reason, "saved");
      } finally {
        send.disabled = prompt.disabled = false;
        send.textContent = "确认发送";
        cancel.textContent = "取消";
      }
    }, "primary");
    body.append(el("h2", "", "核对发送内容"), el("small", "", config.model + " · " + config.endpoint));
    if (instructions) {
      const detail = el("details");
      detail.append(el("summary", "", "随消息发送的整理指令"), el("p", "", instructions));
      body.append(detail);
    }
    if (previous && (choice === "chat" || choice === "auto")) {
      const include = button("附上上一轮问答", () => {
        if (prompt.disabled) return;
        prompt.value = "上一轮问题：\n" + previous.question + "\n上一轮回答：\n" + previous.answer + "\n\n本次问题：\n" + prompt.value;
        include.remove();
      }, "link-button");
      body.append(include);
    }
    const controls = el("div", "row-tools");
    controls.append(cancel, send);
    body.append(prompt, error, controls);
    modal.append(body);
    modal.onclose = () => { request.abort(); modal.remove(); };
    document.body.append(modal);
    modal.showModal();
  }

  function handle(useLocal) {
    const text = input.value.trim();
    const config = aiConnection();
    if (!useLocal && !config.endpoint) return configureAI(update);
    if (!text) return;
    try {
      if (!useLocal) return review(text, config);
      const kind = mode === "auto" ? captureKind(text) : mode;
      const project = captureProject(text, target.value);
      editDraft(kind, localCapture(text, kind, project), project, text);
    } catch (e) {
      append("小助手", e.message, "saved");
    }
  }
  for (const [key, title] of Object.entries(captureModes)) {
    const item = button(title, () => { mode = key; update(); input.focus(); });
    item.dataset.mode = key;
    shortcuts.append(item);
  }
  input.oninput = update;
  input.onkeydown = (event) => {
    if (!event.isComposing && event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      handle(false);
    }
  };
  submit.onclick = () => handle(false);
  local.onclick = () => handle(true);
  configButton.onclick = () => configureAI(update);
  $("#assistant-reset").onclick = start;
  $("#ask-assistant").onclick = () => {
    const autoLabel = detailProject ? "自动识别 · 默认 " + detailProject.title : "自动识别项目";
    options(target, [["", autoLabel], ...todoProjectOptions()], "");
    if (!thread.childElementCount) start();
    update();
    dialog.showModal();
    input.focus();
  };
}
setupAssistant();
