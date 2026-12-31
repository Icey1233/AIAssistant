// Published game files and covers travel through the anonymous, chunked reader.
// Only authenticated writes receive a session. Nothing in a game runs in this document.
const MiB = 1024 * 1024;
const chunkSize = 2 * MiB;
const formats = [".html", ".htm", ".zip", ".apk", ".exe", ".dmg", ".msi", ".7z", ".rar", ".tar.gz"];
const covers = [".png", ".jpg", ".jpeg", ".webp"];
function request(action, fields = {}, signal) {
  // Stop and retry operate on a single chunk at a time. Keep the service's
  // per-request timeout even when the caller also supplies a cancel signal.
  const abort = signal && AbortSignal.any ? AbortSignal.any([signal,AbortSignal.timeout(45000)]) : signal;
  return window.SiteSession.request(action, fields, abort);
}
const login = "../projects/?next=upload";
const isWeb = file => /\.html?$/i.test(file.name.trim());
const sizeOf = n => n < 1024 ? n + " B" : n < MiB ? (n / 1024).toFixed(1) + " KiB" : (n / MiB).toFixed(1) + " MiB";
const descriptor = ({name, size}) => ({name, size});
const shortName = name => [...name].length > 24 ? [...name].slice(0,24).join("") + "…" : name;
function node(tag, className, text) {
  const item = document.createElement(tag);
  if (className) item.className = className;
  if (text) item.textContent = text;
  return item;
}
function button(text, action, style = "pub-btn") {
  const control = node("button", style, text);
  control.type = "button";
  control.onclick = action;
  return control;
}
function modal(title, style = "") {
  document.querySelectorAll("#game-list video").forEach(video => video.pause());
  const dialog = node("dialog", "pub-dialog " + style);
  const header = node("header", "pub-head");
  const heading = node("h2", "", title);
  heading.id = style + "-title";
  dialog.setAttribute("aria-labelledby", heading.id);
  const close = button("×", () => dialog.close(), "pub-close");
  close.setAttribute("aria-label", "关闭");
  header.append(heading, close);
  dialog.append(header);
  document.body.append(dialog);
  dialog.addEventListener("close", () => dialog.remove(), {once:true});
  return {dialog,header,close};
}
function errorText(error) {
  return ({
    400:"文件或作品信息不符合要求，请检查格式和内容。",
    401:"登录已过期，请重新登录。",
    403:"当前账户没有操作权限。",
    404:"文件不存在或已下架。",
    409:"目录已更新，请确认后重试。",
    413:"文件或目录超过容量限制。",
    429:"操作过于频繁，请稍后重试。",
  })[error?.status] || "服务暂时不可用，请检查网络后重试。";
}
export async function catalog() {
  const result = await request("games-list");
  if (!Array.isArray(result?.games) || typeof result.revision !== "string") throw new Error("Invalid game list");
  return result;
}
export function notify(text, retry) {
  const notice = document.querySelector("#catalog-message");
  notice.hidden = !text;
  notice.replaceChildren(text);
  if (retry) notice.append(button("重试", retry, "pub-text"));
}
function meter() {
  const wrap = node("div", "pub-progress");
  const text = node("span");
  text.setAttribute("role", "status");
  const progress = node("progress");
  progress.max = 100;
  wrap.append(text, progress);
  function set(label, done = 0, total = 0) {
    wrap.hidden = false;
    const pct = Math.floor(100 * done / total);
    if (total) progress.value = pct;
    else progress.removeAttribute("value");
    text.textContent = total ? label + " · " + pct + "%" : label;
    progress.setAttribute("aria-label", label);
  }
  wrap.hidden = true;
  return {wrap,set};
}
async function part(game, kind, index, signal) {
  const {data} = await request("games-file", {id:game.id,kind,index}, signal);
  const expected = Math.min(chunkSize, game[kind].size - index * chunkSize);
  let bytes;
  if (Uint8Array.fromBase64) bytes = Uint8Array.fromBase64(data);
  else {
    const raw = atob(data);
    bytes = new Uint8Array(raw.length);
    for (let i=0; i<raw.length; i++) bytes[i] = raw.charCodeAt(i);
  }
  if (bytes.length !== expected) throw new Error("Incomplete file");
  return bytes;
}
async function readGame(game, signal, progress) {
  const chunks = [];
  const size = game.file.size;
  const label = isWeb(game.file) ? "加载游戏" : "准备下载";
  for (let index = 0, read = 0; read < size; index++) {
    progress.set(label, read, size);
    const bytes = await part(game, "file", index, signal);
    chunks.push(bytes);
    read += bytes.length;
    progress.set(label, read, size);
  }
  return new Blob(chunks, {type:"application/octet-stream"});
}
function saveFile(blob, name) {
  const url = URL.createObjectURL(blob);
  const anchor = node("a");
  anchor.download = name;
  anchor.href = url;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
function player(game, localFile) {
  const web = isWeb(game.file);
  const {dialog,header,close} = modal(game.name, web ? "pub-player" : "pub-download");
  const controller = new AbortController();
  const meterView = meter();
  const error = node("p", "pub-error");
  error.setAttribute("role","alert");
  const retry = button("重试", load);
  const status = node("div", "pub-load");
  status.append(node("strong", "", game.file.name + " · " + sizeOf(game.file.size)),meterView.wrap,error,retry);
  dialog.append(status);
  dialog.addEventListener("close", () => {
    controller.abort();
    dialog.querySelector("iframe")?.remove();
  });
  dialog.showModal();
  async function load() {
    retry.hidden = true;
    error.textContent = "";
    try {
      const blob = localFile || await readGame(game, controller.signal, meterView);
      if (!dialog.open) return;
      if (!web) {
        saveFile(blob, game.file.name);
        dialog.close();
        return;
      }
      const html = await blob.text();
      if (!dialog.open) return;
      // A single-file game can run scripts, but receives an opaque origin and no
      // access to the portal's storage. Do not expose an HTML download/blob URL.
      const policy = "default-src 'none'; script-src 'unsafe-inline' 'wasm-unsafe-eval' blob: data:; style-src 'unsafe-inline' data:; img-src data: blob:; media-src data: blob:; worker-src blob:; font-src data: blob:; base-uri 'none'; form-action 'none'";
      const frame = node("iframe");
      frame.setAttribute("sandbox","allow-scripts");
      frame.referrerPolicy = "no-referrer";
      frame.title = game.name + " · 隔离试玩";
      frame.srcdoc = '<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="' + policy + '">' + html;
      const expand = button("放大", () => {
        const expanded = dialog.classList.toggle("pub-expanded");
        expand.textContent = expanded ? "还原" : "放大";
        expand.setAttribute("aria-pressed", String(expanded));
        frame.focus();
      }, "pub-text");
      expand.setAttribute("aria-pressed","false");
      header.insertBefore(expand,close);
      status.replaceWith(frame);
      frame.focus();
    } catch (e) {
      if (!dialog.open) return;
      meterView.wrap.hidden = true;
      error.textContent = errorText(e);
      retry.hidden = false;
    }
  }
  load();
}
function setupCover(track, game, signal) {
  const stage = node("div", "slide pub-poster");
  const cover = game.cover;
  const fallback = node("div","pub-fallback");
  const mark = node("span","pub-emblem");
  mark.setAttribute("aria-hidden","true");
  fallback.append(mark,node("span","", game.name));
  stage.append(fallback);
  track.replaceChildren(stage);
  track.removeAttribute("tabindex");
  track.removeAttribute("aria-label");
  track.closest(".gallery").setAttribute("aria-label", game.name + "的封面");
  track.closest(".gallery").querySelector(".gallery-bar").hidden = true;
  if (!cover) return;
  async function load() {
    stage.querySelector("button")?.remove();
    stage.setAttribute("aria-busy","true");
    let url;
    try {
      if (!["image/png","image/jpeg","image/webp"].includes(cover.type)) throw new Error("Invalid cover");
      const bytes = await part(game,"cover",0,signal);
      if (signal.aborted) return;
      const img = node("img");
      img.alt = game.name + "的封面";
      url = URL.createObjectURL(new Blob([bytes],{type:cover.type}));
      img.src = url;
      await img.decode();
      if (!signal.aborted) stage.replaceChildren(img);
    } catch {
      if (!signal.aborted) stage.append(button("重新加载封面",load,"pub-btn"));
    } finally {
      if (url) URL.revokeObjectURL(url);
      stage.removeAttribute("aria-busy");
    }
  }
  if (!("IntersectionObserver" in window)) return load();
  const observer = new IntersectionObserver(items => {
    if (!items.some(item => item.isIntersecting)) return;
    observer.disconnect();
    load();
  }, {rootMargin:"400px"});
  observer.observe(stage);
  signal.addEventListener("abort", () => observer.disconnect(), {once:true});
}
async function session() {
  const credentials = await window.SiteSession.credentials();
  if (!credentials) throw Object.assign(new Error("Login required"),{status:401});
  return credentials;
}
function showFailure(host, e, message) {
  host.textContent = message || errorText(e);
  if (e?.status === 401) {
    const link = node("a","pub-text","重新登录");
    link.href = "../projects/?next=games";
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    host.append(" ",link);
  }
}
function remove(game, revision, update) {
  const {dialog,close} = modal("下架游戏", "pub-confirm");
  const description = node("p", "", "下架《" + game.name + "》后，访客将无法从游戏专区获取这份作品。已经下载的副本不会被收回。");
  const error = node("p", "pub-error");
  error.setAttribute("role","alert");
  const actions = node("div", "pub-actions");
  const cancel = button("取消", () => dialog.close());
  const submit = button("确认下架", async () => {
    submit.disabled = cancel.disabled = close.disabled = true;
    error.textContent = "";
    submit.textContent = "正在下架…";
    try {
      const next = await request("games-remove", {...await session(),id:game.id,revision});
      finish(next);
    } catch (e) {
      if (e?.status !== 401) {
        const next = await catalog().catch(() => null);
        if (next && !next.games.some(entry => entry.id === game.id)) return finish(next);
        if (next) revision = next.revision;
      }
      showFailure(error,e);
    } finally {
      submit.disabled = cancel.disabled = close.disabled = false;
      submit.textContent = "确认下架";
    }
  }, "pub-btn pub-primary");
  function finish(next) {
    dialog.close();
    update(next, "已下架《" + shortName(game.name) + "》。");
  }
  dialog.oncancel = e => { if (submit.disabled) e.preventDefault(); };
  actions.append(cancel,submit);
  dialog.append(description,error,actions);
  dialog.showModal();
}
export function attachGame(card, game, revision, update, signal) {
  const web = isWeb(game.file);
  const links = card.querySelector(".game-actions");
  card.querySelector(".game-labels").append(node("span","",web ? "网页游戏" : "下载安装"));
  if (game.version) card.querySelector(".game-labels").append(node("span","",game.version));
  const action = button(web ? "在线试玩" : "下载游戏", () => player(game), "action");
  const icon = node("span","action-icon",web ? "▷" : "↓");
  icon.setAttribute("aria-hidden","true");
  action.prepend(icon);
  const delist = button("下架", () => remove(game,revision,update),"pub-text pub-remove");
  delist.hidden = !window.SiteSession?.active;
  const format = game.file.name.toLowerCase().endsWith(".tar.gz") ? "tar.gz" : game.file.name.split(".").pop();
  const details = node("p","pub-metadata",format.toUpperCase() + " · " + sizeOf(game.file.size) + (web ? " · 关闭后不保留存档" : ""));
  links.before(details);
  links.append(action,delist);
  setupCover(card.querySelector(".slides"),game,signal);
  return {card, web, download:!web};
}

function fileIssue(file, kind) {
  const cover = kind === "cover";
  if (!file.size) return "文件为空，请重新选择。";
  if (file.size > (cover ? 2 : 128) * MiB) return cover ? "封面需小于或等于 2 MiB。" : "游戏文件需小于或等于 128 MiB。";
  if (file.name.length > 180 || /[\\/:*?"<>|\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(file.name)) return "文件名过长或含特殊字符，请重命名后重试。";
  const name = file.name.trim().toLowerCase();
  if (!(cover ? covers : formats).some(ext => name.length > ext.length && name.endsWith(ext))) {
    return cover ? "封面支持 PNG、JPG 和 WebP。" : "请选择 HTML 单文件、压缩包或支持的安装包。";
  }
  return "";
}
function base64(blob) {
  return new Promise((resolve,reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.split(",")[1]);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}
function picker(kind, changed) {
  const cover = kind === "cover";
  const wrap = node("div","pub-picker " + (cover ? "pub-art" : "pub-file"));
  const input = node("input");
  input.type = "file";
  input.name = kind;
  input.hidden = true;
  input.accept = (cover ? covers : formats).join(",");
  const target = button("", () => input.click(), "pub-target");
  const symbol = node("span", "pub-glyph");
  symbol.setAttribute("aria-hidden","true");
  const label = node("strong");
  const hint = node("small");
  const text = node("span");
  text.append(label,hint);
  target.append(symbol,text);
  const clear = button("移除", () => choose(null), "pub-text");
  const error = node("p", "pub-error");
  error.setAttribute("role","alert");
  let file = null, pending = false, current = 0;
  async function choose(next) {
    const ticket = ++current;
    error.textContent = "";
    file = null;
    pending = Boolean(next);
    clear.hidden = !next;
    symbol.replaceChildren();
    label.textContent = cover ? "选择封面" : "选择游戏文件，或拖到这里";
    hint.textContent = cover ? "PNG、JPG、WebP · 2 MiB 以内" : "HTML、ZIP、7Z、RAR、TAR.GZ、APK、EXE、DMG 或 MSI · 最大 128 MiB";
    wrap.classList.toggle("chosen", Boolean(next));
    wrap.classList.remove("selected");
    changed(null);
    if (!next) return;
    try {
      const issue = fileIssue(next,kind);
      if (issue) { error.textContent = issue; return; }
      if (cover) {
        const image = node("img");
        image.alt = "封面预览";
        const ext = next.name.trim().split(".").pop().toLowerCase();
        image.src = "data:image/" + (ext === "jpg" ? "jpeg" : ext) + ";base64," + await base64(next);
        await image.decode();
        if (ticket !== current) return;
        symbol.append(image);
      }
      file = next;
      wrap.classList.add("selected");
      label.textContent = file.name;
      hint.textContent = sizeOf(file.size) + " · 点击更换";
      clear.hidden = false;
      changed(file);
    } catch {
      if (ticket === current) error.textContent = "无法读取这张图片，请检查后重新选择。";
    } finally {
      if (ticket === current) pending = false;
    }
  }
  input.onchange = () => { if (input.files[0]) choose(input.files[0]); input.value = ""; };
  target.ondragover = event => {
    event.preventDefault();
    if (!target.matches(":disabled")) target.classList.add("dragging");
  };
  target.ondragleave = event => { if (!target.contains(event.relatedTarget)) target.classList.remove("dragging"); };
  target.ondrop = event => {
    event.preventDefault();
    target.classList.remove("dragging");
    if (target.matches(":disabled")) return;
    const files = event.dataTransfer.files;
    if (files.length !== 1) {
      choose(null);
      error.textContent = "请一次选择一个文件。";
      return;
    }
    choose(files[0]);
  };
  wrap.append(input,target,clear,error);
  choose(null);
  return {wrap,target, get file() { return file; }, get pending() { return pending; },
    get invalid() { return !clear.hidden && !file; }};
}
function field(label, name, max, placeholder, multiline = false) {
  const wrap = node("label","pub-field pub-" + name);
  const input = node(multiline ? "textarea" : "input");
  input.name = name;
  input.maxLength = max;
  input.placeholder = placeholder;
  input.autocomplete = "off";
  input.required = name === "name";
  if (multiline) input.rows = 3;
  wrap.append(node("span","",label),input);
  return {wrap,input};
}

function openPublisher(update) {
  if (document.querySelector(".pub-editor")) return;
  const {dialog,close} = modal("上传游戏", "pub-editor");
  const form = node("form");
  const fields = node("fieldset");
  const name = field("游戏名称", "name", 80, "选择文件后自动填写，可修改");
  const version = field("版本号（选填）", "version", 30, "如 1.0.0");
  const description = field("游戏简介（选填）", "description", 600, "介绍玩法、操作方式或运行环境", true);
  const count = node("small","pub-count","0 / 600");
  count.setAttribute("aria-hidden","true");
  description.wrap.append(count);
  description.input.oninput = () => { count.textContent = description.input.value.length + " / 600"; };
  const info = node("div", "pub-info");
  const note = node("span");
  const preview = button("本机试玩", () => player({name:name.input.value || game.file.name,file:game.file},game.file), "pub-text");
  const error = node("p","pub-error");
  error.setAttribute("role","alert");
  const progress = meter();
  const foot = node("div", "pub-foot");
  const actions = node("div", "pub-actions");
  const cancel = button("取消", () => controller ? controller.abort() : dialog.close());
  const submit = node("button", "pub-btn pub-primary", "公开发布");
  submit.type = "submit";
  let suggested = "", controller = null, upload = null, committing = false;
  dialog.addEventListener("close", () => controller?.abort(), { once:true });
  function reset() {
    upload = null;
    error.textContent = "";
    progress.wrap.hidden = true;
    submit.textContent = "公开发布";
  }
  const game = picker("file", file => {
    reset();
    if (file && (!name.input.value || name.input.value === suggested)) {
      const ext = formats.find(s => file.name.trim().toLowerCase().endsWith(s));
      suggested = file.name.trim().slice(0,-ext.length).slice(0,80);
      name.input.value = suggested;
    }
    preview.hidden = !file || !isWeb(file);
    note.textContent = !file ? "单文件 HTML 可在线试玩，压缩包和安装包供下载。" :
      isWeb(file) ? "请使用内嵌资源的 HTML。隔离试玩不支持外部资源或浏览器存档。" : "发布后，访客可以下载原始文件。";
  });
  const cover = picker("cover", reset);
  const coverHead = node("span", "pub-caption", "游戏封面（选填）");
  info.append(note,preview);
  fields.append(game.wrap,info,name.wrap,version.wrap,description.wrap,coverHead,cover.wrap);
  actions.append(cancel,submit);
  const scope = node("span","pub-scope", "发布后所有访客可见");
  if (["127.0.0.1","localhost"].includes(location.hostname)) scope.textContent = "本机演示，仅此预览服务可见";
  foot.append(error,progress.wrap,scope,actions);
  form.append(fields,foot);
  dialog.append(form);
  // Dropping outside the target must not navigate away from an unfinished form.
  dialog.ondragover = dialog.ondrop = event => {
    if (event.dataTransfer.types.includes("Files")) event.preventDefault();
  };
  form.onkeydown = event => {
    if (event.key === "Enter" && !event.isComposing && event.target.matches("input")) event.preventDefault();
  };
  dialog.oncancel = event => {
    if (!controller) return;
    event.preventDefault();
    if (!committing) controller.abort();
  };
  form.onsubmit = async event => {
    event.preventDefault();
    if (controller) return;
    if (!game.file) {
      error.textContent = "请先选择游戏文件。";
      return game.target.focus();
    }
    if (cover.pending) { error.textContent = "正在读取封面，请稍候。"; return; }
    if (cover.invalid) {
      error.textContent = "请更换或移除无效封面。";
      return cover.target.focus();
    }
    const metadata = {name:name.input.value.trim(), version:version.input.value.trim(), description:description.input.value.trim()};
    if (!metadata.name) {
      error.textContent = "请输入游戏名称。";
      return name.input.focus();
    }
    controller = new AbortController();
    const {signal} = controller;
    fields.disabled = submit.disabled = close.disabled = true;
    cancel.textContent = "停止上传";
    error.textContent = "";
    submit.textContent = "上传中…";
    progress.set("正在核对发布目录");
    function finish(next) {
      const published = next.games.find(item => item.id === upload.id);
      update(next, "已发布《" + shortName(published.name) + "》。", true);
      dialog.close();
    }
    try {
      const auth = await session();
      signal.throwIfAborted();
      const current = await request("games-list",{},signal);
      if (upload && current.games.some(item => item.id === upload.id)) return finish(current);
      if (!upload) {
        const payload = {...auth,file:descriptor(game.file)};
        if (cover.file) payload.cover = descriptor(cover.file);
        const start = await request("games-start",payload,signal);
        if (!start.id || start.chunkSize !== chunkSize) throw new Error("Unexpected upload");
        upload = {id:start.id,done:0};
      }
      const total = game.file.size + (cover.file?.size || 0);
      for (const [kind,file,label] of [["file",game.file,"上传游戏"],["cover",cover.file,"上传封面"]]) {
        if (!file) continue;
        const offset = kind === "cover" ? game.file.size : 0;
        for (let pos = upload.done - offset; pos < file.size; pos += chunkSize) {
          progress.set(label,upload.done,total);
          const chunk = file.slice(pos, pos + chunkSize);
          const data = await base64(chunk);
          signal.throwIfAborted();
          const result = await request("games-part", {...auth,id:upload.id,kind,index:pos / chunkSize,data}, signal);
          if (!result.ok) throw new Error("Missing part");
          upload.done += chunk.size;
          progress.set(label,upload.done,total);
        }
      }
      signal.throwIfAborted();
      // The server can commit even if the final response is lost. During this
      // step disable cancel and always reconcile by upload ID before retrying.
      committing = true;
      cancel.disabled = true;
      submit.textContent = "发布中…";
      progress.set("上传完成，正在发布", total, total);
      const next = await request("games-publish",{...auth,...metadata,id:upload.id,revision:current.revision});
      finish(next);
    } catch (e) {
      if (committing) {
        const latest = await catalog().catch(() => null);
        if (latest?.games.some(item => item.id === upload.id)) return finish(latest);
      }
      if (e?.status === 404 || (!committing && e?.status === 409)) upload = null;
      if (signal.aborted) {
        progress.set("已停止，作品尚未发布", upload?.done || 0,game.file.size + (cover.file?.size || 0));
        submit.textContent = "继续上传";
      } else {
        progress.wrap.hidden = true;
        showFailure(error,e,e?.status === 404 ? "上传已失效，请重新上传。" :
          committing && !e?.status ? "未能确认发布结果。重试时会先核对目录。" : "");
        submit.textContent = "重试发布";
      }
    } finally {
      controller = null;
      committing = false;
      cancel.textContent = "取消";
      fields.disabled = cancel.disabled = submit.disabled = close.disabled = false;
    }
  };
  dialog.showModal();
  game.target.focus();
}
export function initPublishing(update, initialCatalog) {
  const control = document.querySelector("#upload-game");
  async function open(fromLogin = false) {
    if (control.disabled) return;
    control.disabled = true;
    try {
      if (!await window.SiteSession.credentials()) {
        if (fromLogin && document.referrer.startsWith(new URL("../projects/",location.href).href)) {
          notify("登录状态未能恢复，请重新登录。", () => location.assign(login));
        }
        else location.assign(login);
        return;
      }
      if (await initialCatalog === false) {
        notify("游戏上传服务正在升级，请稍后刷新。", () => location.reload());
        return;
      }
      if (await window.SiteSession.credentials()) openPublisher(update);
    } catch (error) {
      notify("暂时无法验证登录状态。", () => open());
    } finally {
      control.disabled = false;
    }
  }
  control.onclick = () => open();
  window.addEventListener("site-session", event => {
    if (!event.detail) {
      if (document.querySelector(".pub-editor[open]")) document.querySelector(".pub-player[open]")?.close();
      for (const dialog of document.querySelectorAll(".pub-editor[open],.pub-confirm[open]")) dialog.close();
    }
    document.querySelectorAll(".pub-remove").forEach(item => { item.hidden = !event.detail; });
  });
  const url = new URL(location.href);
  if (url.searchParams.get("upload") === "1") {
    url.searchParams.delete("upload");
    history.replaceState(null, "", url);
    open(true);
  }
}
