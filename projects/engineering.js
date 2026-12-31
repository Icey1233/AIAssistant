"use strict";

// Machine-specific data is outside the projects/records stores, backups and model context.
const engineering = (() => {
  const slot = "engineering-index-v1";
  const prefix = (demo ? "demo." : "") + storageKey + ".engineering.";
  let index = null, fileHandle = null, query = "", filter = "all", warning = "";
  let busy = false;
  // The standalone trial starts with an embedded index and keeps local annotations.
  // The public demo, including files imported into it, lives only in this tab.
  const transient = demo && !index;
  const annotations = new Map();
  const local = (key, fallback = null) => transient
    ? (annotations.get(key) ?? fallback) : preference("engineering." + key, fallback);
  const save = (key, value) => {
    if (transient) {
      if (value === null) annotations.delete(key);
      else annotations.set(key, value);
      return;
    }
    if (value === null) localStorage.removeItem(prefix + key);
    else localStorage.setItem(prefix + key, JSON.stringify(value));
  };
  const short = value => value.slice(0, 9);
  const name = path => path.split("/").filter(Boolean).slice(-2).join("/");
  function directoryNames(repos) {
    // Two clones can share the last two path components, branch and even commit.
    const names = new Map(), seen = new Map();
    for (const {path} of repos) {
      const suffix = name(path);
      const other = seen.get(suffix);
      if (other) names.set(other, other);
      names.set(path, other ? path : suffix);
      seen.set(suffix, path);
    }
    return names;
  }
  const branchKey = r => (r.remote ? "remote:" : "local:") + r.label;
  const refName = r => r.label + (r.remote ? " · 远端缓存" : " · 本地");
  const date = () => index ? new Date(index.date).toLocaleString("zh-CN", { hour12: false }) : "";
  const line = text => el("div", "eng-copy", text);
  const small = text => el("small", "eng-small", text);
  const title = text => el("strong", "eng-title", text);
  const pathLine = path => {
    const row = el("div", "eng-path");
    row.append(el("code", "", path), copyButton("复制路径", path));
    return row;
  };
  function validate(data) {
    const str = x => typeof x === "string" && x.length <= 4096;
    const path = x => str(x) && x.startsWith("/") && !/[\r\n\0]/.test(x);
    const sha = x => str(x) && /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(x);
    const count = x => Number.isSafeInteger(x) && x >= 0;
    const list = (a, check) => Array.isArray(a) && a.every(check);
    const ok = data?.format === "aiassistant.engineering.v1" && str(data.date) && Number.isFinite(Date.parse(data.date))
      && list(data.issues, str) && list(data.repos, r => r && path(r.path) && str(r.branch) && sha(r.head)
        && count(r.changes) && count(r.untracked) && count(r.stash) && str(r.upstream) && list(r.worktrees, path)
        && ((r.ahead == null && r.behind == null) || (count(r.ahead) && count(r.behind)))
        && list(r.refs, b => b && str(b.label) && sha(b.sha) && typeof b.remote === "boolean" && str(b.subject) && str(b.day)
          && (b.alias == null || str(b.alias)) && (b.purpose == null || str(b.purpose)))
        && r.refs.some(b => !b.remote && b.label === r.branch && b.sha === r.head))
      && list(data.docs, d => d && str(d.title) && list(d.paths, path) && d.paths.length &&
        list(d.sections, h => h && count(h.line) && str(h.title)));
    if (!ok || (!data.repos.length && !data.docs.length)) throw new Error("请选择「本机工程.command」生成的完整 JSON 索引。");
    return data;
  }
  function go(text = "") {
    if (drawer.open) drawer.close();
    query = text;
    filter = "all";
    if (section === "engineering") render();
    else location.hash = "engineering";
  }
  function redraw() {
    if (!ready || group !== "company" || $("dialog[open]")) return;
    if (section === "engineering") render();
    if (section === "today") {
      const old = $(".agenda-side .eng-panel, .agenda-side .engineering-entry");
      const panel = todayPanel(plannedTasks(), records.filter(unresolved));
      if (old && panel) {
        old.parentNode.prepend(panel);
        old.remove();
      } else if (old?.classList.contains("eng-panel")) renderToday();
    }
    if (detailProject) renderProjectDetail();
  }
  async function read(file, handle) {
    if (file.size > 12 * 1024 * 1024) throw new Error("文件超过 12 MiB，请缩小扫描范围。");
    const next = validate(JSON.parse(await file.text()));
    if (index && Date.parse(index.date) > Date.parse(next.date)) throw new Error("所选索引比当前记录旧，请先重新扫描。");
    if (!demo) await directoryHandle({ index: next, handle }, slot);
    if (!index || !next.repos.length || !index.repos.length) {
      filter = next.repos.length ? "all" : "docs";
      query = "";
    }
    index = next;
    fileHandle = handle;
    warning = "";
    redraw();
  }
  async function run(action) {
    if (busy) return;
    busy = true;
    try { await action(); }
    catch (e) {
      if (e.name !== "AbortError") {
        warning = e.name === "NotAllowedError" ? "本机文件需要重新授权，请重新选择索引。" :
          e instanceof SyntaxError ? "文件格式错误，原索引未更改。" : "索引读取失败。" + e.message;
        const node = $(".eng-warning");
        if (node) node.textContent = warning;
        else message($("#notice"), warning);
      }
    } finally { busy = false; }
  }
  function pick() {
    if (window.showOpenFilePicker) return run(async () => {
      const [handle] = await window.showOpenFilePicker({ multiple: false, types: [{description:"本机工程索引", accept:{"application/json":[".json"]}}] });
      await read(await handle.getFile(), handle);
    });
    const input = el("input");
    input.type = "file";
    input.accept = ".json";
    input.onchange = () => { if (input.files[0]) run(() => read(input.files[0], null)); };
    input.click();
  }
  function refresh(interactive) {
    if (!fileHandle || group !== "company" || $("dialog[open]") || document.documentElement.classList.contains("login-required")) return;
    return run(async () => {
      if (await fileHandle.queryPermission({mode:"read"}) !== "granted") {
        if (!interactive) return;
        if (await fileHandle.requestPermission({mode:"read"}) !== "granted") throw new Error("读取权限未授予。");
      }
      const file = await fileHandle.getFile();
      if (interactive || file.lastModified > Date.parse(index.date) + 1000) await read(file, fileHandle);
      if (interactive) message($("#notice"), "已重读索引。Git 状态采集于 " + date() + "，更新源文件请运行「本机工程.command」。");
    });
  }
  async function restore() {
    if (demo) return;
    await run(async () => {
      const saved = await directoryHandle(undefined, slot);
      if (!saved) return;
      index = validate(saved.index);
      fileHandle = saved.handle;
      redraw();
    });
    refresh(false);
    document.addEventListener("visibilitychange", () => { if (!document.hidden) refresh(false); });
  }
  function locationFor(project) {
    if (!project) return {};
    const selected = local("binding." + project.id);
    let binding = selected;
    if (index && !selected) {
      const candidates = [];
      for (const r of index.repos) {
        for (const b of r.refs) {
          if (b.alias !== project.title) continue;
          candidates.push({path:r.path, ref:branchKey(b), label:b.label, note:b.purpose});
        }
      }
      if (candidates.length === 1) binding = candidates[0];
    }
    if (!binding) return {};
    const repo = index?.repos.find(r => r.path === binding.path);
    const ref = repo?.refs.find(r => branchKey(r) === binding.ref);
    const matches = !!ref && !ref.remote && ref.label === repo.branch && ref.sha === repo.head;
    return {binding, selected, repo, ref, matches};
  }
  function bind(project, again, initial) {
    if (!index?.repos.length) return go();
    const old = locationFor(project).binding;
    const repos = index.repos;
    const start = initial?.repo || repos.find(r => r.path === old?.path);
    beginDialog("关联工程 · " + project.title, transient ? "保存到本次预览" : "保存到本机", form => {
      const repo = repos.find(r => r.path === form.repo);
      const ref = repo?.refs.find(r => branchKey(r) === form.ref);
      if (!ref) throw new Error("请选择目标工程和分支。");
      save("binding." + project.id, {path:repo.path, ref:branchKey(ref), label:ref.label, note:form.note.trim()});
      recordDialog.addEventListener("close", again, {once:true});
    });
    const directories = directoryNames(repos);
    const choose = field("repo", "工作目录", [["","请选择工程"], ...repos.map(r=>[r.path, directories.get(r.path) + " · " + r.branch])], start?.path, true, true);
    const info = small("");
    info.classList.add("full");
    recordFields.append(info);
    const target = field("ref", "目标分支", [], "", true, true);
    const note = field("note", "用途或确认依据（选填）", "text", "", false, true);
    note.maxLength = 200;
    const notes = new Map();
    const pair = () => JSON.stringify([choose.value, target.value]);
    note.oninput = () => notes.set(pair(), note.value);
    function suggestNote() {
      const ref = repos.find(r => r.path === choose.value)?.refs.find(r => branchKey(r) === target.value);
      const saved = old?.path === choose.value && old.ref === target.value ? old.note : ref?.purpose;
      note.value = notes.get(pair()) ?? saved ?? "";
    }
    function populate(selected) {
      const repo = repos.find(r => r.path === choose.value);
      info.textContent = repo?.path || "";
      const allRefs = (repo?.refs || []).map(r => [branchKey(r), refName(r) + " · " + short(r.sha)]);
      options(target, [["","请选择分支"], ...allRefs], selected);
      target.disabled = !repo;
      suggestNote();
    }
    choose.onchange = () => populate("");
    target.onchange = suggestNote;
    populate(initial ? branchKey(initial.ref) : old?.ref);
    recordFields.append(el("p","full","仅保存关联，不切换或修改 Git 分支。子项目可分别选择渠道。"));
    if (local("binding." + project.id)) recordFields.append(button("取消本机关联", () => {
      try { save("binding." + project.id, null); }
      catch { return message(editorError, "未能移除关联，请检查浏览器存储权限。"); }
      recordDialog.close();
      again();
    },"link-button"));
    recordDialog.showModal();
  }
  function repoStatus(r) {
    const lines = [r.changes ? r.changes + " 条变更" + (r.untracked ? "（含 " + r.untracked + " 条未跟踪）" : "") : "未见未提交变更"];
    if (r.stash) lines.push("stash " + r.stash + " 份");
    if (r.worktrees.length > 1) lines.push(r.worktrees.length + " 个共用工作目录");
    if (!r.upstream) lines.push("无上游");
    else if (r.ahead == null) lines.push("上游状态未知");
    else if (r.ahead || r.behind) lines.push("比缓存上游领先 " + r.ahead + "、落后 " + r.behind);
    return lines.join(" · ");
  }
  function context(project, again) {
    const { binding, selected, repo, ref, matches } = locationFor(project);
    const host = el("div","eng-context");
    const actions = el("div","eng-tools");
    actions.append(title(project.title), button(index?.repos.length ? (binding ? "更改关联" : "关联工程") : "连接索引",
      () => bind(project,again),"link-button"));
    host.append(actions);
    if (!binding) {
      host.append(line("还未指定工程。可以先整理任务与已有资料。"));
    } else if (!ref) {
      host.append(el("div","eng-alert","未在本次索引中找到原工程或分支，请重新核对。"), line(binding.path + " · " + binding.label));
    } else {
      const label = selected ? "目标" : "候选 · 待核对";
      if (matches && selected) host.append(line("目标与本机一致 · " + ref.label + " · " + short(ref.sha)));
      else host.append(line(label + "　" + refName(ref) + " · " + short(ref.sha)),
        line("本机　" + repo.branch + " · " + short(repo.head)));
      if (!matches) host.append(el("div","eng-alert","当前分支与目标不同。先核对版本，暂不改动工程。"));
      else if (!selected) host.append(el("div","eng-alert","尚未确认该分支与发行包的对应关系。"));
      if (binding.note) host.append(line(binding.note));
      host.append(small(repoStatus(repo)), pathLine(repo.path), small("本机快照 " + date() + " · 未联网核对远端"));
    }
    return host;
  }
  function owners(item) {
    const ids = item.kind === "todo" ? item.links.map(l=>l.id) : [item.projectId];
    return projects.filter(p => ids.includes(p.id) && p.group === "company");
  }
  function noteKey(item) { return "handoff." + item.id; }
  // If storage fails midway through typing, keep the unsaved note while this tab is open.
  const drafts = new Map();
  const noteFor = item => drafts.get(item.id) ?? local(noteKey(item), "");
  function handoffs() {
    if (group !== "company") return [];
    const rows = [];
    for (const item of records) {
      if (item.kind !== "todo" && item.kind !== "feedback") continue;
      const text = noteFor(item);
      if (!text.trim()) continue;
      const linked = owners(item);
      rows.push({item, text, title:item.title, updated:item.updated, projectId:linked.length === 1 ? linked[0].id : "",
        projectName:linked.map(p => projectPath(p)).join("、")});
    }
    return rows;
  }
  function sources(item, project) {
    const history = item.kind === "feedback" ? historyFor(item).at(-1) : null;
    const rows = [item.text, item.completion?.text, history?.text, ...(item.checklist || [])].filter(Boolean);
    if (!project) return rows;
    for (const rule of rulesFor(project)) rows.push("约定 · " + rule.title + "　" + (rule.text || ""));
    const log = records.filter(r => r.kind === "logs" && r.projectId === project.id && (!r.todoId || r.todoId === item.id))
      .sort((a,b) => b.updated-a.updated)[0];
    if (log) rows.push("项目近况（" + log.day + "）" + [log.text,log.result,log.next].filter(Boolean).join(" / "));
    if (project.step) rows.push("项目下一步 · " + project.step);
    return rows;
  }
  function references(host, item, project, selection) {
    const key = "paths." + item.id + "." + (project?.id || "");
    if (!selection.has(key)) selection.set(key, { paths: new Set(local(key, [])), selected: new Set(), query: "", warning: "" });
    const state = selection.get(key);
    const { paths, selected } = state;
    const knowledge = [...records.filter(r => r.kind === "knowledge"), ...handoffs().filter(r => r.item.id !== item.id)]
      .sort((a,b) => b.updated-a.updated);
    const kind = r => r.item ? "历史交接" : "技术经验";
    if (!index?.docs.length && !knowledge.length && !paths.size) return () => [];
    const repo = locationFor(project).repo;
    const suggested = (item.text || "").split(/\s+/).filter(word => word.endsWith(".md"));
    const search = el("input");
    search.type = "search";
    search.value = state.query;
    search.placeholder = "搜标题、章节、路径、交接或技术经验";
    search.setAttribute("aria-label","查找交接资料");
    const found = el("div","eng-found");
    const chosen = el("div","eng-selection");
    const status = small(state.warning);
    status.setAttribute("role", "status");
    const counter = small("");
    const buttonFor = (text, path, fn) => {
      const choice = button(text, fn, "eng-result");
      choice.title = path;
      return choice;
    };
    function toggle(set, value) {
      if (set.has(value)) set.delete(value);
      else set.add(value);
      if (set === paths) {
        try {
          save(key, paths.size ? [...paths] : null);
          state.warning = "";
        } catch { state.warning = "本次选择可用，浏览器未能保存路径。"; }
        status.textContent = state.warning;
      }
      fill();
    }
    const selectedItems = () => knowledge.filter(k => selected.has(k.item?.id || k.id));
    function fill() {
      state.query = search.value;
      counter.textContent = "已选 " + (paths.size + selected.size) + " 项";
      found.replaceChildren();
      chosen.replaceChildren();
      for (const p of paths) chosen.append(buttonFor("移除 · " + p, p, () => toggle(paths,p)));
      for (const k of selectedItems()) chosen.append(buttonFor("移除" + kind(k) + " · " + k.title, k.text, () => toggle(selected,k.item?.id || k.id)));
      const test = matcher(search.value);
      const matches = knowledge.filter(k => !selected.has(k.item?.id || k.id) && (search.value.trim() ? test(searchable(k)) :
        project && k.projectId === project.id));
      const docs = findDocuments(search.value, repo?.path, suggested).filter(m => !paths.has(m.path));
      let page = 0;
      function more() {
        for (const k of matches.slice(page*3, page*3+3)) {
          found.append(buttonFor(kind(k) + " · " + k.title + " · " + projectLabel(k), k.text, () => toggle(selected,k.item?.id || k.id)));
        }
        for (const {label,path} of docs.slice(page*6, page*6+6)) {
          found.append(buttonFor(label + " · " + name(path), path, () => toggle(paths,path)));
        }
        page++;
        const remaining = Math.max(0, matches.length-page*3) + Math.max(0, docs.length-page*6);
        if (remaining) {
          const next = button("更多资料 · 余 " + remaining + " 项", () => { next.remove(); more(); }, "link-button eng-more");
          found.append(next);
        }
      }
      more();
      if (!found.childElementCount) found.append(small("暂无匹配。输入关键词可查找其他工程的资料。"));
    }
    search.oninput = fill;
    fill();
    const head = el("div", "eng-tools");
    head.append(title("复用资料"), counter);
    host.append(head,small(transient ? "路径仅用于本次预览。经验和历史交接只加入本次正文。" :
      "路径随任务保存在本机，行号请复核。经验和历史交接只加入本次正文。"),search,chosen,status,found);
    return () => [...paths, ...selectedItems().map(k =>
      [kind(k) + "（" + projectLabel(k) + "）" + k.title, k.cause, k.text].filter(Boolean).join("\n"))];
  }
  function prompt(item, project, note, attached) {
    const {binding,selected,repo,ref,matches} = locationFor(project);
    const lines = ["请先只读排查，保留现场，不自动切分支、改文件、提交或发布。","任务 · "+item.title];
    if (project) lines.push("项目 · "+projectPath(project));
    if (ref) {
      lines.push("快照 · " + date() + "，本机缓存，操作前重查。","工作目录 · " + repo.path,
        "当前分支 · " + repo.branch + " " + short(repo.head) + "，" + repoStatus(repo),
        (selected ? "已关联目标 · " : "候选分支，待核实 · ") + refName(ref) + " " + short(ref.sha));
      if (binding.note) lines.push("用途 · "+binding.note);
      if (!matches || !selected) lines.push("先核对反馈包、渠道与分支。不要直接修改当前工作目录。");
    } else lines.push("尚无可核实的目标分支，请先确认工程。");
    if (note.trim()) lines.push("上次交接 · "+note.trim());
    lines.push(...sources(item,project), ...attached.map(p=>"参考资料 · "+p));
    lines.push("把上述资料作为参考。给出证据、尚未核实的地方，以及下一步最小验证动作。");
    return lines.join("\n");
  }
  function open(item, ownerId, selection = new Map()) {
    if (group !== "company" || item.group !== "company") return;
    const list = owners(item);
    const project = list.find(p => p.id === ownerId) || (list.length===1 ? list[0] : null);
    const back = () => { redraw(); open(item,project?.id,selection); };
    const host = el("div","eng-handoff stack");
    host.append(title(item.title));
    if (list.length>1) host.append(selectBox("本次处理的项目", [["","选择本次处理的项目"], ...list.map(p=>[p.id,projectPath(p)])], project?.id, id=>open(item,id,selection)));
    if (project) host.append(context(project,back));
    else if (!list.length) host.append(small("尚未关联工作项目，可从原记录中选择项目。"));
    const note = el("textarea");
    note.placeholder = "上次做到哪一步？还差什么验证？";
    note.rows = 3;
    note.setAttribute("aria-label","本机交接");
    note.value = noteFor(item);
    const unsaved = "浏览器存储不可用。草稿仅在本页保留，刷新前请复制。";
    const status = small(drafts.has(item.id) ? unsaved : transient ? "示例交接仅在本页保留，刷新后清空。" :
      "自动保存在当前浏览器，工作记录和任务状态不变。");
    status.setAttribute("role", "status");
    status.classList.toggle("eng-alert", drafts.has(item.id));
    note.oninput = () => {
      try {
        save(noteKey(item), note.value || null);
        if (note.value || local("last") === item.id) save("last", note.value ? item.id : null);
        drafts.delete(item.id);
        status.classList.remove("eng-alert");
        status.textContent = note.value ? transient ? "已暂存交接，刷新后清空。" : "已保存本机交接，下次从这里继续。" : "交接已清空。";
      } catch {
        drafts.set(item.id, note.value);
        status.classList.add("eng-alert");
        status.textContent = unsaved;
      }
    };
    const action = el("div","eng-tools");
    const send = button("预览 AI 交接", () => {
      const text = prompt(item,project,note.value,attached());
      showPrompt("交给 AI · 可编辑",text);
    }, "primary");
    send.disabled = list.length>1 && !project;
    const knowledge = button("整理为技术经验", () => {
      drawer.close();
      workEntry("knowledge",null,{title:item.title,projectId:project?.id || "",text:note.value || item.completion?.text || ""});
    }, "link-button");
    knowledge.disabled = send.disabled;
    action.append(send, knowledge);
    host.append(title("本机交接"),note,status);
    if (send.disabled) host.append(el("div", "eng-alert", "先选择本次处理的项目，再预览交接或整理经验。"));
    const refs = sources(item,project);
    if (refs.length) {
      const details = el("details", "eng-sources");
      details.append(el("summary", "", "已有线索 · " + refs.length + " 条"), ...refs.map(line));
      details.open = refs.length <= 2 && refs.join("").length <= 150;
      host.append(details);
    }
    const attached = send.disabled ? () => [] : references(host,item,project,selection);
    action.classList.add("eng-footer");
    action.append(small(demo ? "复制前可编辑，示例经验刷新后清空。" : "交接可编辑后复制。技术经验经确认保存后按原有设置备份和同步。"));
    host.append(action);
    drawer.addEventListener("close", returnToWork, {once:true});
    showDrawer("接着做",host);
  }
  function returnToWork() {
    if (drawer.open || group !== "company") return;
    if (section === "today" || detailProject) redraw();
    if (section === "engineering") {
      const panel = $(".eng-handoffs");
      if (panel) panel.replaceWith(handoffList(panel));
    }
  }
  const matcher = text => {
    const words = text.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return value => {
      const haystack = value.toLowerCase();
      return words.every(word => haystack.includes(word));
    };
  };
  function findDocuments(text, root, suggested = [], source = index) {
    const rows = [], test = matcher(text);
    const searching = Boolean(text.trim());
    for (const d of source?.docs || []) {
      const paths = !searching && root ? d.paths.filter(p => p.startsWith(root + "/")) : d.paths;
      if (!paths.length) continue;
      const full = searching ? paths.find(p => test(d.title + " " + p)) : paths[0];
      if (full) {
        const weight = suggested.some(file => full.endsWith("/" + file)) ? 2 : root && full.startsWith(root + "/") ? 1 : 0;
        rows.push({path:full, label:d.title, paths:d.paths, weight});
      } else if (searching) {
        // Allow queries that combine a document title, a folder and a chapter.
        for (const h of d.sections) {
          const p = paths.find(x => test(d.title + " " + h.title + " " + x));
          if (p) rows.push({path:p + ":" + h.line, label:h.title, line:h.line, paths:d.paths, weight:1});
        }
      }
    }
    return rows.sort((a,b) => b.weight - a.weight);
  }
  const uses = ["主力开发","版本对照","暂时保留","待归档"];
  const useOf = repo => local("use." + repo.path, "");
  function needsReview(repo) {
    return repo.changes || repo.stash || repo.worktrees.length > 1 || repo.ahead ||
      repo.behind || !repo.upstream || repo.ahead == null;
  }
  // Prepare the searchable branch metadata once per view, outside the input handler.
  function branches(source) {
    const owners = new Map();
    if (source === index) {
      for (const project of projects) {
        const {ref, binding, selected} = locationFor(project);
        if (!ref) continue;
        if (!owners.has(ref)) owners.set(ref, []);
        owners.get(ref).push((selected ? "已关联 " : "候选 ") + projectPath(project));
        if (binding.note) owners.get(ref).push(binding.note);
      }
    }
    const rows = [];
    const directories = directoryNames(source.repos);
    for (const repo of source.repos) {
      const use = source === index ? useOf(repo) : "";
      for (const ref of repo.refs) {
        const names = owners.get(ref) || [];
        if (ref.alias && !names.some(n => n.includes(ref.alias))) names.push(ref.alias);
        if (ref.purpose && !names.includes(ref.purpose)) names.push(ref.purpose);
        const current = !ref.remote && repo.branch === ref.label;
        const text = [repo.path,ref.label,ref.sha,ref.subject,ref.day,use,...names].join(" ");
        rows.push({repo,ref,current,names,use,text,directory:directories.get(repo.path)});
      }
    }
    return rows.sort((a,b) => Number(b.current)-Number(a.current) || b.ref.day.localeCompare(a.ref.day));
  }
  function searchLink(list,text,notes) {
    if (group !== "company") return;
    const test = matcher(text);
    const found = notes.filter(n => test([n.title,n.projectName,n.text].join(" ")));
    if (found.length) {
      const matches = el("div","stack");
      matches.append(small("本机交接 · " + found.length + " 条"));
      for (const n of found) matches.append(button(n.title + " · " + n.text.slice(0,60), () => open(n.item), "eng-result"));
      list.prepend(matches);
    }
    if (!index) return;
    const count = branches(index).filter(row => test(row.text)).length + findDocuments(text).length;
    if (count) list.prepend(button("工程与资料 · " + count + " 条匹配", () => go(text), "link-button"));
  }

  function handoffList(previous) {
    const panel = el("details", "eng-handoffs");
    const last = local("last");
    const notes = handoffs().sort((a,b) => Number(b.item.id === last) - Number(a.item.id === last) || b.updated - a.updated);
    panel.hidden = !notes.length;
    if (!notes.length) return panel;
    const head = el("summary");
    head.append(icon("pencil"), title("本机交接"), small(notes.length + " 条"), icon("right"));
    const search = el("input");
    search.type = "search";
    search.placeholder = "搜索交接、任务或项目";
    search.setAttribute("aria-label", search.placeholder);
    search.value = previous?.querySelector("input")?.value || "";
    const list = el("div");
    function draw() {
      const test = matcher(search.value);
      const matches = notes.filter(n => test([n.title,n.projectName,n.text].join(" ")));
      list.replaceChildren();
      let cursor = 0;
      function more() {
        const batch = matches.slice(cursor,cursor+8);
        for (const n of batch) {
          const row = button("", () => open(n.item), "eng-note-row");
          row.append(title(n.title), small(n.projectName), el("span","eng-truncate",n.text), icon("right"));
          list.append(row);
        }
        cursor += batch.length;
        if (cursor < matches.length) {
          const next = button("查看更多交接", () => { next.remove(); more(); }, "link-button eng-more");
          list.append(next);
        }
      }
      more();
      if (!matches.length) list.append(small("没有匹配的交接。"));
    }
    search.oninput = draw;
    panel.append(head,search,list);
    panel.open = Boolean(previous?.open);
    panel.ontoggle = () => { if (panel.open) draw(); };
    return panel;
  }

  function emphasizeMatches(summary, terms) {
    // Highlight literal matches in names, hashes and paths without parsing local text as HTML.
    for (const node of summary.querySelectorAll(".eng-title, .eng-ref, .eng-small")) {
      const value = node.textContent;
      const folded = value.toLowerCase();
      if (value.length !== folded.length) continue;
      const spans = [];
      for (const term of terms) {
        const at = folded.indexOf(term);
        if (at !== -1) spans.push([at, at + term.length]);
      }
      if (!spans.length) continue;
      spans.sort((a,b) => a[0]-b[0] || b[1]-a[1]);
      node.replaceChildren();
      let start = 0;
      for (const [from,to] of spans) {
        if (from < start) continue;
        node.append(value.slice(start,from), el("mark","",value.slice(from,to)));
        start = to;
      }
      node.append(value.slice(start));
    }
  }
  function resultRow(glyph, label, state, populate) {
    const row = el("details", "eng-row");
    const head = el("summary");
    head.append(icon(glyph), label, state, icon("right"));
    row.append(head);
    // A large index can contain hundreds of branch menus. Build them only on demand.
    row.ontoggle = () => {
      if (!row.open || row.childElementCount > 1) return;
      const detail = el("div", "eng-detail");
      populate(detail);
      row.append(detail);
    };
    return row;
  }
  function branchRow(item, sample, redrawList) {
    const {repo,ref,current,names,use} = item;
    const label = el("div");
    const heading = title(item.directory);
    heading.title = repo.path;
    label.append(heading, el("code", "eng-ref", ref.label + "  ·  " + short(ref.sha)));
    if (names.length || use) label.append(small([use, ...names].filter(Boolean).join(" / ")));
    const state = el("div");
    const risk = current && needsReview(repo);
    const status = el("span", "eng-flag", current ? (risk ? "需核对" : "当前分支") : ref.remote ? "远端缓存" : "本地分支");
    if (current) status.classList.add(risk ? "eng-risk" : "eng-current");
    state.append(status);
    if (current) state.append(line(repoStatus(repo)));
    state.append(small([ref.day,ref.subject].filter(Boolean).join("　")));
    return resultRow(current ? "folder" : "code", label, state, detail => {
      detail.append(pathLine(repo.path), line("当前检出 · " + repo.branch + " · " + short(repo.head)));
      if (repo.upstream) detail.append(small("本机记录的上游 · " + repo.upstream));
      if (repo.worktrees.length > 1) {
        detail.append(small("以下工作目录共用 Git 数据，删除主目录会影响其他工作目录。"));
        for (const p of repo.worktrees) if (p !== repo.path) detail.append(line(p));
      }
      if (sample) {
        detail.append(small("示例仅供浏览。连接本机索引后，可标记目录用途或关联项目。"));
        return;
      }
      const mark = el("label", "eng-tools");
      const usage = selectBox("工作目录用途", [["","未标记"],...uses], use, value => {
        try { save("use." + repo.path, value || null); }
        catch {
          usage.value = useOf(repo);
          $(".eng-warning").textContent = "浏览器未能保存用途。";
          return;
        }
        redrawList(ref, true);
      });
      mark.append(line("目录用途"), usage, small(transient ? "仅本次预览有效。" : "仅在本机标记，不移动或删除文件。"));
      detail.append(mark);
      const active = projects.filter(p => p.group === "company" && !p.archived);
      if (active.length) {
        const bar = el("div", "eng-tools");
        const owner = selectBox("要关联的项目", [["","选择项目或渠道"],...active.map(p => [p.id,projectPath(p)])], "");
        const link = button("关联此分支", () => {
          bind(active.find(p => p.id === owner.value), () => redrawList(ref), item);
        }, "link-button");
        link.disabled = true;
        owner.onchange = () => { link.disabled = !owner.value; };
        bar.append(line("关联项目"), owner, link);
        detail.append(bar);
      }
    });
  }
  function documentRow(d) {
    const label = el("div");
    label.append(title(d.label),small(d.paths.length > 1 ? d.paths.length + " 个位置 · 内容相同" : d.line ? "章节 · 第 " + d.line + " 行" : "资料"));
    const state = el("div");
    state.append(el("code", "eng-ref", name(d.path)));
    return resultRow("document", label, state, detail => {
      for (const path of d.paths) detail.append(pathLine(d.line ? path + ":" + d.line : path));
    });
  }

  function instructions() {
    const panel = el("div", "eng-guide");
    const steps = el("ol");
    for (const [label, text] of [
      ["生成快照", "在 Mac 上双击仓库根目录的「本机工程.command」。默认扫描 ~/Projects/WorkProject。"],
      ["导入索引", "在访达中找到选中的「本机工程索引.json」，拖入此页的导入区，或点按钮选择文件。"],
      ["关联项目", "展开目录，选择要关联的项目和分支。以后从待办点「接着做」，就能核对版本、补充交接。"],
    ]) {
      const item = el("li");
      item.append(title(label), el("p", "", text));
      steps.append(item);
    }
    panel.append(el("h2", "", "连接本机工程"), steps);
    return panel;
  }
  function help() {
    const panel = el("details", "eng-help");
    panel.append(el("summary", "", "如何更新快照？索引里有哪些内容？"),
      line("再次运行「本机工程.command」生成新快照。通过文件选择器授权的浏览器可在页面重新可见时尝试重读。拖入的文件和未授权的浏览器需重新选择。"),
      line("索引包含本机路径、分支、提交摘要、文件名及部分 Markdown 标题和章节，不含源代码或文档正文。请妥善保管，勿对外分享。"),
      line("只读本机 Git 缓存。变更数不含 Git 忽略项和子模块内部修改，共用目录的 stash 按仓库显示。"));
    return panel;
  }
  function welcome() {
    const area = el("div","eng-welcome");
    const drop = el("div", "eng-drop");
    const art = el("span", "eng-art");
    art.append(icon("document"), icon("folder"), icon("code"));
    const primary = button("选择本机索引", pick, "primary");
    primary.prepend(icon("folder"));
    const sample = button("浏览示例", () => {
      render(exampleIndex());
      $(".eng-search input")?.focus({preventScroll:true});
    }, "link-button");
    sample.append(icon("right"));
    const controls = el("div", "eng-tools");
    controls.append(primary, sample);
    drop.append(art, el("h2", "", "拖入本机工程索引.json"), small("只读快照  ·  最大 12 MiB  ·  仅此浏览器可用"), controls);
    drop.ondragover = event => {
      if (!event.dataTransfer.types.includes("Files")) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = "copy";
      drop.classList.add("eng-dragging");
    };
    drop.ondragleave = event => {
      if (!drop.contains(event.relatedTarget)) drop.classList.remove("eng-dragging");
    };
    drop.ondrop = event => {
      event.preventDefault();
      drop.classList.remove("eng-dragging");
      const files = event.dataTransfer.files;
      if (files.length !== 1) return $(".eng-warning").textContent = "请一次只拖入一份索引。";
      const file = files[0];
      run(() => read(file, null));
    };
    area.append(drop, instructions());
    return area;
  }
  // Synthetic, read-only data passed directly to the browser. Never install it as the active index.
  function exampleIndex() {
    const make = (folder, alias, branch, subject, hash, changes = 0) => {
      const path = "/Example/" + folder;
      const head = hash.repeat(5);
      const ref = {label:branch, sha:head, subject, day:today, alias, remote:false};
      return {path, branch, head, changes, untracked:0, stash:0, ahead:0, behind:0, upstream:"origin/" + branch,
        worktrees:[path], refs:[ref, {...ref,label:"origin/" + branch, remote:true}]};
    };
    const repos = [
      make("Harbor/client", "海港物语", "feature/loading", "延后加载关卡贴图", "8bc023f4", 3),
      make("Harbor/tools", "资源检查", "main", "新增重复文件校验", "f2ab476e"),
      make("Garden/client", "小小花园", "release/1.4", "更新渠道配置", "ae15bc46"),
    ];
    const docs = [
      {title:"海港物语 · 版本计划", paths:["/Example/Harbor/client/todo.md"], sections:[{title:"冷启动复测", line:24}]},
      {title:"渠道发版清单", paths: ["/Example/Harbor/client/docs/发版.md", "/Example/Garden/client/docs/发版.md"], sections:[]},
    ];
    return {repos, docs, issues:[]};
  }
  async function disconnect() {
    if (!await ask("断开本机索引？","只移除本浏览器缓存的索引与读取授权记录，保留源文件、项目关联和交接笔记。","断开")) return;
    await run(async () => {
      if (!demo) await directoryHandle(null,slot);
      index = fileHandle = null;
      query = warning = "";
      filter = "all";
      render();
    });
  }
  function render(source = index) {
    if (group !== "company") return;
    const root = el("section","eng-browser");
    const status = el("div","eng-warning",warning);
    status.setAttribute("role","status");
    results.replaceChildren(root);
    if (!source) {
      root.append(status, handoffList(), welcome(), help());
      return;
    }
    const sample = source !== index;
    const bar = el("div","eng-strip");
    const info = el("div");
    const action = el("div","eng-tools");
    if (sample) {
      status.textContent = "";
      info.append(title("示例工程"), small("以下为虚构资料，仅供浏览。可搜索「冷启动」试试。"));
      action.append(button("退出示例", () => {
        render();
        $(".eng-drop .primary")?.focus({preventScroll:true});
      }, "link-button"));
    } else {
      info.append(title("本机快照"), small(date() + "  ·  Git 远端为本机缓存"));
      if (fileHandle) action.append(button("重读文件", () => refresh(true),"link-button"));
      action.append(button("重新选择索引", pick, "link-button"), button("断开索引", disconnect));
    }
    bar.append(icon(sample ? "folder" : "device"), info, action);
    root.append(bar, status);
    if (!sample) root.append(handoffList());
    if (source.issues.length) {
      const summary = el("details","eng-help eng-alert");
      summary.append(el("summary","",source.issues.length + " 项未能索引"),...source.issues.map(line));
      root.append(summary);
    }
    const input = el("input");
    input.type = "search";
    input.value = sample ? "" : query;
    input.placeholder = "搜索工程、分支、提交或资料";
    input.setAttribute("aria-label",input.placeholder);
    const search = el("label","eng-search");
    search.append(icon("search"), input);
    const tabs = el("div","eng-filters");
    tabs.setAttribute("role","group");
    tabs.setAttribute("aria-label","工程与资料范围");
    const list = el("div","eng-list");
    const controls = el("div","eng-controls");
    const usage = selectBox("按目录用途筛选",[["all","全部用途"],["","未标记"],...uses],"all");
    const tip = small("");
    const count = small("");
    count.setAttribute("role","status");
    const hint = el("div","eng-tools");
    hint.append(tip,count);
    controls.append(tabs,usage);
    root.append(search,controls,hint,list);
    if (!sample) root.append(help());

    let catalogue = branches(source);
    let view = sample ? "all" : filter;
    if (!source.repos.length) view = "docs";
    const tips = {
      all: "展开目录可标记用途、复制路径或关联项目。",
      risk: "含本机变更、暂存、共用目录或上游差异与未知状态。清理前还需核对其他分支、忽略项和备份。",
      refs: "按当前检出优先、提交日期从新到旧排列。远端分支来自本机缓存。",
      docs: "相同内容合并展示。展开可复制各个位置，搜索章节可定位到行号。",
    };
    let limit = 30;
    function refreshRows(ref, focusUsage) {
      catalogue = branches(source);
      draw(ref, focusUsage);
    }
    function draw(restoreRef, focusUsage) {
      const text = input.value.trim();
      if (!sample) { query = input.value; filter = view; }
      const test = matcher(text);
      const terms = text.toLowerCase().split(/\s+/).filter(Boolean);
      const refs = catalogue.filter(item => (usage.value === "all" || item.use === usage.value) && (!text || test(item.text)));
      const current = refs.filter(item => item.current);
      const docs = !text && view !== "docs" ? source.docs : findDocuments(text, null, [], source);
      const groups = {
        all: text ? usage.value === "all" ? [...refs, ...docs] : refs : current,
        risk: current.filter(item => needsReview(item.repo)),
        refs, docs,
      };
      const rows = groups[view];
      usage.hidden = view === "docs" || sample;
      tip.textContent = tips[view];
      if (view === "all" && text) {
        if (usage.value !== "all") tip.textContent = "已按目录用途筛选，仅显示分支。";
        else if (!refs.length && docs.length) tip.textContent = "展开资料查看文件路径和匹配章节的行号。";
        else tip.textContent = "搜索范围包含全部分支和资料。";
      } else if (view === "all" && sample) tip.textContent = "展开目录可查看快照和路径。";
      for (const tab of tabs.children) {
        const key = tab.dataset.engTab;
        tab.setAttribute("aria-pressed", String(key === view));
        tab.lastChild.textContent = groups[key].length;
      }
      tabs.firstElementChild.firstChild.textContent = text ? "全部" : "工程";
      count.textContent = "共 " + rows.length + " 条";
      list.replaceChildren();
      let n = 0;
      let restored = false;
      function more() {
        const batch = rows.slice(n,limit);
        n += batch.length;
        for (const item of batch) {
          const node = item.repo ? branchRow(item, sample, refreshRows) : documentRow(item);
          if (text) emphasizeMatches(node.firstChild, terms);
          list.append(node);
          if (restoreRef && item.ref === restoreRef) {
            restored = node.open = true;
            node.ontoggle();
            node.querySelector(focusUsage ? "select" : "summary").focus({preventScroll:true});
          }
        }
        if (n < rows.length) {
          const next = button("再看 " + Math.min(30, rows.length-n) + " 条", () => {
            next.remove();
            limit += 30;
            more();
          }, "link-button eng-more");
          list.append(next);
        }
      }
      more();
      if (restoreRef && !restored) {
        count.textContent += " · 已保存，记录移出当前筛选";
        input.focus();
      }
      if (!rows.length) {
        const empty = el("div","eng-no-results");
        empty.append(icon("search"),title(!text && view === "risk" ? "当前范围没有需要核对的工程" : "当前范围没有匹配项"));
        if (text || usage.value !== "all" || view !== "all") {
          empty.append(button("重置筛选", () => {
            input.value = "";
            usage.value = "all";
            view = source.repos.length ? "all" : "docs";
            resetList();
            input.focus();
          },"link-button"));
        }
        list.append(empty);
      }
    }
    function resetList() { limit = 30; draw(); }
    for (const [key,label] of [["all","工程"],["risk","需核对"],["refs","全部分支"],["docs","资料"]]) {
      const tab = button(label, () => { view = key; resetList(); });
      tab.append(el("span"));
      tab.dataset.engTab = key;
      tabs.append(tab);
    }
    input.oninput = resetList;
    usage.onchange = resetList;
    input.onkeydown = event => {
      if (event.key !== "Enter" || event.isComposing) return;
      const first = list.querySelector("details");
      if (first) {
        event.preventDefault();
        first.open = true;
        first.querySelector("summary").focus();
      }
    };
    draw();
  }
  function projectPanel(project, related) {
    const panel=el("section","eng-project paper");
    const top=el("div","eng-tools");
    top.append(title("本机工程"),button("工程与资料",()=>go(),"link-button"));
    panel.append(top,context(project, redraw));
    const active=related.filter(i=>(i.kind==="todo" && !i.done) || unresolved(i));
    const recent=active.find(i=>noteFor(i)) || active[0];
    if (recent) panel.append(button("接着做 · "+recent.title,()=>open(recent,owners(recent).some(p=>p.id===project.id)?project.id:null),"link-button"));
    return panel;
  }
  function todayPanel(tasks,pending) {
    if (group!=="company" || pickedDay) return null;
    const items=[...tasks.filter(t=>taskRank(t)<5), ...pending];
    const last=local("last");
    const item=items.find(r=>drafts.get(r.id)) || items.find(r=>r.id===last && noteFor(r)) || items.find(r=>noteFor(r)) || (index && items[0]);
    if (!item && !index) return null;
    const root=el("section","eng-panel");
    const top=el("div","eng-tools");
    const link = button("工程与资料", () => go(), "link-button");
    link.append(icon("right"));
    top.append(small(!item ? "本机快照" : noteFor(item) ? "从上次继续" : "今日工作"),link);
    root.append(top);
    if (!item) {
      root.append(title(index.repos.length+" 个工作目录 · "+index.docs.length+" 份资料"),small(date()));
      return root;
    }
    const who=owners(item);
    root.append(el("h2","",item.title));
    if (who.length===1) root.append(context(who[0],redraw));
    if (noteFor(item)) root.append(el("div","eng-truncate",noteFor(item)));
    if (drafts.has(item.id)) root.append(el("div","eng-alert","草稿仅在本页保留，刷新前请复制。"));
    root.append(button("查看交接",()=>open(item),"primary"));
    return root;
  }
  return { open, render, restore, projectPanel, todayPanel, searchLink, handoffs };
})();
