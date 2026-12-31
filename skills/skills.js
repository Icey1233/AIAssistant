"use strict";
const $ = selector => document.querySelector(selector);
const auth = window.SkillAuth;
const local = ["localhost","127.0.0.1"].includes(location.hostname);
const states = {maintenance:"正在维护", stopped:"停止维护", unuploaded:"未上传"};
let library, fallback = false, routeID = 0, loadID = 0, timer;
const icons = {
  search:"M18 10a8 8 0 1 1-16 0 8 8 0 1 1 16 0Zm-2 6 6 6",
  upload:"M12 16V3m-5 5 5-5 5 5M3 15v4q0 2 2 2h14q2 0 2-2v-4",
  download:"M12 3v13m-5-5 5 5 5-5M3 15v4q0 2 2 2h14q2 0 2-2v-4",
  copy:"M10 8h9q2 0 2 2v9q0 2-2 2h-9q-2 0-2-2v-9q0-2 2-2ZM15 5V4q0-2-2-2H4Q2 2 2 4v9q0 2 2 2h1",
  link:"m10 14 4-4m-4-2 3-3a4.3 4.3 0 0 1 6 6l-3 3m-2 2-3 3a4.3 4.3 0 0 1-6-6l3-3",
  close:"M6 6l12 12M6 18 18 6", plus:"M4 12h16M12 4v16", back:"M20 12H4m7-7-7 7 7 7",
  lock:"M5 10h14v11H5ZM8 10V7a4 4 0 0 1 8 0v3m-4 4v3",
  folder:"M3 6q0-2 2-2h5l3 3h6q2 0 2 2v9q0 2-2 2H5q-2 0-2-2Z",
  book:"M5 5q0-2 2-2h12v18H7a2 2 0 1 1 0-4h12M5 5v14M10 3v8l2-2 2 2V3",
  code:"m7 7-5 5 5 5m10-10 5 5-5 5M14 4l-4 16",
  file:"M6 2h8l5 5v15H5V2ZM14 2v6h5M9 12h6m-6 4h4",
  bag:"M5 7h14q2 0 2 2v9q0 2-2 2H5q-2 0-2-2V9q0-2 2-2ZM9 7V4h6v3M8 7v13m8-13v13",
  edit:"M5 15 17 3l4 4L9 19l-6 2Zm9-9 4 4",
  eye:"M2 12Q12-3 22 12 12 27 2 12Zm13 0a3 3 0 1 0-6 0 3 3 0 1 0 6 0Z",
};
function el(tag, cls = "", text = "") {
  const n = document.createElement(tag);
  n.className = cls;
  n.textContent = text;
  return n;
}
function icon(name) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  for (const [k,v] of Object.entries({class:"icon",viewBox:"0 0 24 24","aria-hidden":"true",fill:"none",stroke:"currentColor","stroke-width":1.8,"stroke-linejoin":"round","stroke-linecap":"round"})) svg.setAttribute(k,v);
  const path = document.createElementNS(svg.namespaceURI,"path");
  path.setAttribute("d",icons[name]);
  svg.append(path);
  return svg;
}
function link(text, href, cls="", symbol) {
  const n = el("a", cls, text);
  n.href = href;
  if (symbol) n.prepend(icon(symbol));
  n.dataset.internal = "";
  return n;
}
function button(text, fn, symbol, cls="quiet") {
  const node = el("button",cls,text);
  node.type = "button";
  if (symbol) node.prepend(icon(symbol));
  node.onclick = async () => {
    node.disabled = true;
    try { await fn(); } catch (e) { if (e.status !== 401) toast(e.message); }
    finally { node.disabled = false; }
  };
  return node;
}
function toast(text) {
  clearTimeout(timer);
  $("#toast").textContent = text;
  $("#toast").hidden = false;
  timer = setTimeout(() => $("#toast").hidden = true, 3500);
}
function notice(text="") {
  const n = $("#notice");
  n.replaceChildren(text);
  n.hidden = !text;
  if (text) n.append(" ", button("重新连接", reload));
}
const param = key => new URLSearchParams(location.search).get(key);
const pathFor = (id, key="skill") => "./?" + key + "=" + encodeURIComponent(id);
const category = id => library.categories.find(c => c.id === id);
const effective = item => item.visibility === "inherit" ? category(item.category)?.visibility : item.visibility;
const catPath = id => id ? pathFor(id,"category") : "./";
const urlFor = id => new URL(pathFor(id),location.href).href;
const read = async id => fallback ? {content: library.skills.find(s => s.id === id).content} :
  auth.request("skills-read",{id});

async function copy(value, message) {
  try { await navigator.clipboard.writeText(value); toast(message); }
  catch {
    $("#copy textarea").value = value;
    $("#copy").showModal();
    $("#copy textarea").select();
  }
}
function share(item) {
  return button("复制链接", () => copy(urlFor(item.id),effective(item)==="private" ? "链接已复制，查看时仍需登录" : "已复制 Skill 链接"),"link");
}
function download(item, cls) {
  return button(item.bundleInfo?"下载 ZIP":"下载",async () => {
    const run=routeID;
    const {content,bundle}=await read(item.id);
    if (bundle) {
      const zip=await SkillBundle.toZip(bundle);
      if (run===routeID) saveFile(zip,bundle.name+".zip");
    } else if (typeof content==="string") saveMarkdown(content,item.id+".md");
    else throw Error("下载失败，请刷新后重试。");
  },"download",cls);
}
function saveFile(blob,name) {
  const a=el("a");
  a.href=URL.createObjectURL(blob);
  a.download=name;
  a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),5000);
}
function saveMarkdown(body,name) {
  saveFile(new Blob([body],{type:"text/markdown;charset=utf-8"}),name);
}
const md = window.markdownit({html:false,linkify:false,breaks:false}).disable(["image","autolink"]);
md.validateLink = href => {
  try { const url = new URL(href); return url.protocol==="https:" && url.origin!==location.origin && !url.username && !url.password; }
  catch { return false; }
};
function header(source) {
  return source.match(/^\uFEFF?---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/);
}
function markdown(node, source, title) {
  const head = header(source);
  const content = head ? source.slice(head[0].length) : source;
  node.innerHTML = md.render(content);
  if (node.firstElementChild?.tagName==="H1" && node.firstElementChild.textContent===title) node.firstElementChild.remove();
  for (const a of node.querySelectorAll("a")) { a.target="_blank"; a.rel="noopener noreferrer"; }
  if (!node.textContent.trim()) node.textContent = content.trim() || "暂无正文";
}
function meta(item) {
  const m = el("div","row meta");
  m.append(el("span","category",category(item.category)?.name || "独立分享"));
  if (item.bundleInfo) m.append(el("span","pack-tag",item.bundleInfo.count+" 个文件 · "+filesUI.size(item.bundleInfo.size)));
  if (item.version) m.append(el("span","",item.version.replace(/^(?!v)/i,"v")));
  if (item.updatedAt) m.append(el("time","",item.updatedAt));
  return m;
}
function badge(item) {
  const row = el("div","row");
  const glyph = item.category==="unity" ? "code" : /旅行|打包|出行/.test(item.title) ? "bag" : item.category==="life" ? "book" : "file";
  const tile = el("span","art "+glyph);
  tile.append(icon(glyph));
  row.append(tile,el("span","state push "+item.status,states[item.status]));
  if (effective(item)==="private") {
    const lock = el("span","row private","私密");
    lock.prepend(icon("lock"));
    row.append(lock);
  } else if (auth.active) row.append(el("small","","公开"));
  return row;
}
function card(item) {
  const n = el("article","card");
  const title = el("h2");
  title.append(link(item.title,pathFor(item.id)));
  const actions = el("div","row actions");
  actions.append(link(item.available?"预览":"详情",pathFor(item.id),"btn","eye"));
  if (item.available) actions.append(download(item));
  else if (item.status!=="unuploaded") actions.append(el("small","","正文未上传"));
  const copyLink = share(item);
  copyLink.classList.add("push");
  actions.append(copyLink);
  n.append(badge(item),title,el("p","",item.summary),meta(item),actions);
  return n;
}
function renderCards() {
  const q = $("#search").value.trim().toLowerCase();
  const id = param("category");
  const sort = $("#sort").value;
  const items = library.skills.filter(s => (!id || id===s.category) &&
    [s.title,s.summary,s.id,category(s.category)?.name].join(" ").toLowerCase().includes(q));
  items.sort((a,b) => sort==="name" ? a.title.localeCompare(b.title,"zh-CN") :
    (sort==="ready" && b.available-a.available) || b.updatedAt.localeCompare(a.updatedAt));
  $("#cards").replaceChildren(...items.map(card));
  if (!items.length) {
    const empty = el("div","empty paper");
    empty.append(el("h2","",q?"没有匹配的 Skill":"这个分类还没有 Skill"));
    if (q) empty.append(button("清空搜索",()=>{ $("#search").value=""; renderCards(); }));
    else if (auth.active) empty.append(button("上传 Skill",()=>openEditor(),"upload","primary"));
    $("#cards").append(empty);
  }
}
function navigate(href, replace=false) {
  history[replace?"replaceState":"pushState"]({}, "", href);
  render();
  window.scrollTo(0,0);
}
function restricted() {
  const n = el("div","paper empty");
  n.append(el("h2","",auth.active?"找不到这个链接":"此链接需要登录或已失效"));
  n.append(el("p","",auth.active?"请检查链接是否完整。":"如果你是库的主人，可以登录后继续查看。"));
  if (!auth.active && !fallback) n.append(button("登录后查看",()=>login(),"lock","primary"));
  n.append(link("全部 Skill","./","btn"));
  return n;
}
async function reader(id,run) {
  const panel = $("#reader");
  const item = library.skills.find(x => x.id===id);
  if (!item) { panel.replaceChildren(restricted()); return; }
  document.title = effective(item)==="public" ? item.title+" · Skill 库" : "私密 Skill";
  const paper = el("article","paper");
  const controls = el("div","row actions");
  const view = el("div","markdown");
  const bar = el("div","row tabs");
  paper.append(badge(item),el("h1","",item.title),el("p","",item.summary),controls,meta(item),bar,view);
  panel.replaceChildren(link("返回目录",catPath(history.state?.category),"back","back"),paper);
  controls.append(share(item));
  if (auth.active && !fallback) controls.append(button("编辑更新",()=>openEditor(item),"edit",""));
  if (!item.available) {
    view.textContent="正文还未上传。";
    return;
  }
  view.textContent="正在加载正文…";
  try {
    const {content,bundle} = await read(id);
    if (run!==routeID) return;
    if (bundle) {
      SkillBundle.validate(bundle);
      filesUI.readerPanel(paper,bundle);
      controls.prepend(download({...item,bundleInfo:true},"primary"));
      bar.remove();
      view.remove();
      return;
    }
    function mode(raw) {
      preview.setAttribute("aria-pressed",!raw);
      source.setAttribute("aria-pressed",raw);
      view.className=raw?"raw":"markdown";
      if (raw) view.textContent=content;
      else markdown(view,content,item.title);
    }
    const preview=button("预览",()=>mode(false)), source=button("Markdown",()=>mode(true));
    bar.append(preview,source,button("复制正文",()=>copy(content,"已复制 Markdown 正文"),"copy","quiet push"));
    controls.prepend(download(item,"primary"));
    mode(false);
  } catch (e) {
    if (run!==routeID) return;
    view.replaceChildren(e.message,button("重新加载",reload));
  }
}
function render() {
  const run = ++routeID;
  document.title="Skill 库 · 猫死机";
  const id = param("skill"), folder = param("category");
  $("#account").textContent = !auth.active ? "管理登录" : auth.shared ? "退出登录" : "退出 Skill";
  $("#account").title = auth.shared ? "同时退出工作和生活空间" : "仅限当前标签页的 Skill 管理";
  $("#account").disabled = $("#upload").disabled = !library;
  $("#folders").hidden = !auth.active || fallback;
  $("#account").hidden = fallback && !auth.active;
  $("#library").hidden = Boolean(id);
  $("#reader").hidden = !id;
  $("#reader").replaceChildren();
  $("#cards").replaceChildren();
  $("#categories").replaceChildren();
  if (!library) return;
  if (id) return reader(id,run);
  for (const entry of [{id:"",name:"全部"},...library.categories]) {
    const a = link(entry.name,catPath(entry.id));
    if (entry.visibility==="private") a.prepend(icon("lock"));
    if (entry.id===(folder||"")) a.setAttribute("aria-current","page");
    a.append(el("small","",String(library.skills.filter(s=>!entry.id||s.category===entry.id).length)));
    $("#categories").append(a);
  }
  if (!folder || category(folder)) renderCards();
  else $("#cards").append(restricted());
}
async function reload() {
  const run = ++loadID;
  notice();
  try {
    await auth.restore();
    let data;
    try { data = await auth.request("skills-list"); }
    catch (e) {
      // Only the old FC version returns 400 for this operation. No private data is cached.
      if (e.status!==400 || local) throw e;
      const response = await fetch("./seed.json",{cache:"no-store"});
      if (!response.ok) throw e;
      data = await response.json();
      for (const s of data.skills) s.available = Boolean(s.content);
    }
    if (run!==loadID) return;
    fallback = !data.revision;
    library = data;
    if (fallback) notice("发布服务待升级。现在可浏览示例、预览文件和下载草稿。");
    render();
    if (param("upload")==="1") {
      history.replaceState({}, "", "./");
      startUpload();
    }
  } catch(e) {
    if (run!==loadID) return;
    wipe();
    notice(e.message);
  }
}
function wipe() {
  loadID++;
  library=null;
  for (const dialog of document.querySelectorAll("dialog")) {
    dialog.close();
    dialog.querySelector("form")?.reset();
  }
  $("#rendered").replaceChildren();
  $("#copy textarea").value=$("#search").value="";
  $("#editor form").onsubmit=null;
  $("#folder form").onsubmit=null;
  $("#toast").hidden=true;
  render();
}
function login(then) {
  if (fallback) return toast("云函数尚未升级，暂时无法登录发布。");
  const dlg=$("#login"), form=$("#login form");
  const input=$("#password"), submit=form.querySelector("[type=submit]");
  form.querySelector(".error").textContent="";
  input.value="";
  $("#try-local").hidden=!then;
  $("#try-local").onclick=()=>{ dlg.close(); openEditor(null,true); };
  form.onsubmit=async event=>{
    event.preventDefault();
    if (submit.disabled) return;
    submit.disabled=true;
    try {
      await auth.login(input.value);
      dlg.close();
      await reload();
      if (library && auth.active) then?.();
    } catch (e) { form.querySelector(".error").textContent=e.message; input.select(); }
    finally { submit.disabled=false; }
  };
  dlg.oncancel=e=>{ if (submit.disabled) e.preventDefault(); };
  dlg.onclose=()=>{input.value=""; form.onsubmit=null;};
  dlg.showModal();
}
function startUpload() { if (auth.active || fallback) openEditor(); else login(openEditor); }
document.querySelectorAll("[data-icon]").forEach(n=>n.replaceWith(icon(n.dataset.icon)));
if (local) {
  $("#demo").hidden=false;
  $("#hint").textContent="仅在本标签页登录 Skill 管理。演示密码为 demo-skills-2026，请勿输入真实密码。";
  $("#password").autocomplete="off";
}
$("#upload").onclick=startUpload;
$("#account").onclick=async()=>{
  if (!auth.active) return login();
  if (auth.shared && !confirm("当前复用了工具登录，退出将同时退出工具。继续吗？")) return;
  try { await auth.logout(); wipe(); reload(); } catch(e) { toast(e.message); }
};
$("#sort").onchange=$("#search").oninput=()=>{if (library) renderCards();};
document.addEventListener("keydown",e=>{
  if (e.key==="/" && !e.metaKey && !e.ctrlKey && !$("#library").hidden && !document.querySelector("dialog[open]") && e.target!==$("#search")) {
    e.preventDefault(); $("#search").focus();
  }
});
document.addEventListener("click",e=>{
  const a=e.target.closest("a[data-internal]");
  if (a&&!e.metaKey&&!e.ctrlKey&&!e.shiftKey&&!e.altKey) {
    e.preventDefault();
    const from=param("category");
    history.pushState({category:from},"",a.href);
    render();window.scrollTo(0,0);
  }
});
window.addEventListener("popstate",()=>{if(library)render();});
window.addEventListener("skill-lock",()=>{ wipe();reload(); });
window.addEventListener("skill-refresh",reload);
