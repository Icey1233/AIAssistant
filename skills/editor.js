"use strict";
const edit = $("#editor"), folderDialog = $("#folder");
const editor = $("#editor form"), folders = $("#folder form");
const fields = editor.elements, body = $("#content");
const limit = 1024 * 1024;
let dirty = false, original = "", fileRun = 0, savedSource = "";

function busy(form, state) {
  form.setAttribute("aria-busy",state);
  form.inert = state;
  form.querySelector("[type=submit]").disabled = state;
}
function resetEditor() {
  fileRun++;
  editor.reset();
  editor.onsubmit = null;
  dirty = false;
  original = savedSource = "";
  $("#rendered").replaceChildren();
  $("#drop strong").textContent="拖入 SKILL.md 或点此选择";
}
for (const dialog of document.querySelectorAll("dialog")) {
  dialog.querySelectorAll("[data-close]").forEach(n => n.onclick=()=>dialog.requestClose ? dialog.requestClose() : closeDialog(dialog));
  dialog.addEventListener("cancel",e=>{if (!canClose(dialog)) e.preventDefault();});
}
function closeDialog(d) { if (canClose(d)) d.close(); }
function canClose(d) {
  if (d.querySelector("[type=submit]")?.disabled) return false;
  return d!==edit || !dirty || confirm("放弃未保存的修改？");
}
edit.addEventListener("close",resetEditor);
folderDialog.addEventListener("close",()=>{folders.reset();folders.onsubmit=null;});
$("#copy").onclose=()=>$("#copy textarea").value="";
window.addEventListener("beforeunload",e=>{if (dirty) {e.preventDefault();e.returnValue=true;}});
editor.oninput=()=>{dirty=true;};
function setCategories(selected) {
  fields.category.replaceChildren(...library.categories.map(c=>new Option(c.name,c.id)));
  if (category(selected)) fields.category.value=selected;
  audience();
}
function audience() {
  if (fallback) {
    editor.querySelector("[type=submit]").textContent="下载草稿";
    return false;
  }
  const cat = category(fields.category.value);
  const visibility=fields.visibility.value;
  const open = (visibility==="inherit"?cat?.visibility:visibility)==="public";
  const label=editor.querySelector(".metadata .audience");
  label.classList.toggle("open",open);
  label.textContent=(visibility==="inherit"?"跟随「"+cat.name+"」。":"")+
    (open?"任何人都能查看和下载。"+(cat?.visibility==="private"?"所属私密分类仍会隐藏。":""):"仅登录后可查看，分享链接也需要登录。");
  editor.querySelector("[type=submit]").textContent = (local?"演示 · ":"")+
    (fields.status.value==="unuploaded"?"保存条目":open?"公开发布":"保存为私密");
  return open;
}
fields.category.onchange=fields.visibility.onchange=audience;
fields.status.onchange=audience;
function mode(preview) {
  $("#write").setAttribute("aria-pressed",!preview);
  $("#preview").setAttribute("aria-pressed",preview);
  body.hidden=preview;
  $("#rendered").hidden=!preview;
  if (preview) markdown($("#rendered"),source(),"");
}
$("#write").onclick=()=>mode(false);
$("#preview").onclick=()=>mode(true);
// A textarea normalizes line breaks. Preserve the uploaded source byte-for-byte unless edited.
function source() { return savedSource.replace(/\r\n?/g,"\n")===body.value ? savedSource : body.value; }
function updateSize() {
  const bytes = new Blob([source()]).size;
  $("#size").textContent=bytes>limit?"超过 1 MiB":bytes>1024?(bytes/1024).toFixed(1)+" KiB":bytes+" B";
}
function infer(text) {
  const yaml=header(text)?.[1]||"";
  const value = key => {
    const line=yaml.split(/\r?\n/).find(s=>s.startsWith(key+":"));
    if (!line) return "";
    const raw=line.slice(key.length+1).trim();
    return /^[>|][-+]?$/.test(raw) ? "" : raw.replace(/^(['"])(.*)\1$/,"$2");
  };
  if (!fields.title.value.trim()) fields.title.value=(value("name")||text.match(/^#\s+(.+)/m)?.[1]||"").trim().slice(0,80);
  if (!fields.summary.value.trim()) fields.summary.value=value("description").slice(0,240);
  if (!fields.version.value.trim()) fields.version.value=value("version").slice(0,30);
}
body.oninput=()=>{
  if (body.value && fields.status.value==="unuploaded") fields.status.value="maintenance";
  if (body.value.length>10 && body.value.length<limit) infer(body.value.slice(0,4096));
  updateSize();audience();
};
$("#drop").onclick=()=>$("#file").click();
$("#file").onchange=e=>{importFile([...e.target.files]);e.target.value="";};
for (const type of ["dragenter","dragover","dragleave","drop"]) {
  edit.addEventListener(type,event=>{
    if (!event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    $("#drop").classList.toggle("drag",type==="dragenter"||type==="dragover");
    if (type==="drop") importFile([...event.dataTransfer.files]);
  });
}
async function importFile(files) {
  const sequence=++fileRun;
  const error=editor.querySelector(".error");
  error.textContent="";
  const file=files[0];
  if (files.length!==1 || !/\.(md|markdown)$/i.test(file.name)) {error.textContent="请选择一个 .md 或 .markdown 文件。";return;}
  if (!file.size || file.size>limit) {error.textContent="请选择非空且不超过 1 MiB 的文件。";return;}
  busy(editor,true);
  try {
    const content=new TextDecoder("utf-8",{fatal:true,ignoreBOM:true}).decode(await file.arrayBuffer());
    if (sequence!==fileRun || !edit.open) return;
    if (!content.trim()||content.includes("\0")) throw Error();
    if (source()!==original && source().trim() && !confirm("替换当前未保存的正文？")) return;
    savedSource=body.value=content;
    infer(content);
    if (!fields.title.value.trim()&&!/^skill\.md$/i.test(file.name)) fields.title.value=file.name.replace(/\.[^.]+$/,"").slice(0,80);
    if (fields.status.value==="unuploaded") fields.status.value="maintenance";
    $("#drop strong").textContent=file.name+" · 重新选择";
    dirty=true;
    updateSize();audience();mode(true);
  } catch { error.textContent="无法读取，请使用非空 UTF-8 Markdown 文件。"; }
  finally { busy(editor,false); }
}
async function publish(form, kind, item, revision) {
  const error=form.querySelector(".error");
  error.textContent="";
  busy(form,true);
  try {
    const result=await auth.request("skills-save",{kind,item,revision});
    if (!form.closest("dialog").open || !auth.active) return false;
    library=result;
    return true;
  } catch(e) {
    error.textContent=e.status===409?"其他设备更新了目录。请先复制未保存的内容，再刷新页面核对。":e.message;
    return false;
  } finally { busy(form,false); }
}
async function openEditor(item) {
  if (edit.open || (!auth.active && !fallback) || !library || (fallback && item)) return;
  const snapshot=library;
  let text="";
  if (item?.available) text=await read(item.id);
  if (snapshot!==library || (!auth.active && !fallback) || edit.open) return;
  resetEditor();
  $("#draft").hidden=!fallback;
  editor.classList.toggle("draft",fallback);
  editor.querySelector(".metadata").hidden=fallback;
  fields.title.required=!fallback;
  $("#editor-title").textContent=fallback?"本地预览与草稿":item?"编辑 Skill":"上传 Skill";
  editor.querySelector(".error").textContent="";
  fields.title.value=item?.title||"";
  fields.summary.value=item?.summary||"";
  fields.visibility.value=item?.visibility||"private";
  fields.status.value=item?.status||"maintenance";
  fields.status.querySelector("[value=unuploaded]").disabled=Boolean(item?.available);
  fields.version.value=item?.version||"";
  setCategories(item?.category||param("category"));
  savedSource=original=body.value=text;
  updateSize();mode(false);
  editor.onsubmit=async e=>{
    e.preventDefault();
    const error=editor.querySelector(".error");
    const data=Object.fromEntries(new FormData(editor));
    data.title=data.title.trim();
    data.summary=data.summary.replace(/\s+/g," ").trim();
    data.version=data.version.trim();
    const content=source();
    if (fallback) {
      if (!content.trim() || content.includes("\0") || new Blob([content]).size>limit)
        return error.textContent="请选择文件或粘贴不超过 1 MiB 的 Markdown 正文。";
      error.textContent="";
      saveMarkdown(content,"SKILL.md");
      dirty=false;
      return;
    }
    if (!data.title) return error.textContent="请填写名称。";
    if (!content.trim() && (item?.available||data.status==="maintenance")) return error.textContent="请上传文件或粘贴正文。只创建条目时可选择「未上传」。";
    if (content.trim() && data.status==="unuploaded") return error.textContent="已填写正文，请改为正在维护或停止维护。";
    if (content.includes("\0")||new Blob([content]).size>limit) return error.textContent="请使用不超过 1 MiB 的 Markdown 文本。";
    if (content.trim() && content!==original) data.content=content;
    if (audience() && !confirm("公开「"+data.title+"」后，任何人都能查看和下载。请确认已移除个人资料和密钥。")) return;
    const slug=data.title.toLowerCase().replace(/[^a-z0-9]+/g,"-").slice(0,48).replace(/^-|-$/g,"");
    data.id=item?.id||((slug||"skill")+"-"+crypto.randomUUID().slice(0,12));
    if (!await publish(editor,"skill",data,library.revision)) return;
    dirty=false;
    edit.close();
    $("#search").value="";
    navigate(pathFor(data.id),Boolean(item));
    toast(local?"已保存到本地演示库":item?"已更新，原链接仍可使用":"已保存，可复制链接");
  };
  edit.showModal();
}
function manageFolders(add=false) {
  if (!auth.active || folderDialog.open) return;
  const f=folders.elements;
  const choices=library.categories.map(c=>new Option(c.name,c.id));
  f.current.replaceChildren(...choices,new Option("＋ 新建分类",""));
  f.current.value=add?"":category(param("category"))?.id||library.categories[0]?.id||"";
  f.current.parentElement.hidden=add;
  $("#folder-title").textContent=add?"新建分类":"管理分类";
  const error=folders.querySelector(".error");
  const note=folders.querySelector(".audience");
  const follows=()=>library.skills.filter(s=>s.category===f.current.value && s.visibility==="inherit");
  function info() {
    const open=f.visibility.value==="public";
    note.classList.toggle("open",open);
    note.textContent=(open?"公开分类":"私密分类")+" · "+follows().length+" 个 Skill 跟随此设置，单独指定权限的条目保持原样。";
  }
  function fill() {
    const current=category(f.current.value);
    f.label.value=current?.name||"";
    f.visibility.value=current?.visibility||"private";
    error.textContent="";info();
  }
  fill();f.current.onchange=fill;f.visibility.onchange=info;
  folders.onsubmit=async e=>{
    e.preventDefault();
    const current=category(f.current.value);
    const name=f.label.value.trim();
    if (!name || library.categories.some(c=>c.name===name&&c!==current)) return error.textContent="请填写不重复的分类名称。";
    const data={id:current?.id||"cat-"+crypto.randomUUID().slice(0,12),name,visibility:f.visibility.value};
    if (data.visibility==="public" && current?.visibility!=="public" &&
        !confirm("公开分类「"+name+"」及跟随它的 "+follows().length+" 个 Skill？\n"+follows().map(s=>s.title).join("\n"))) return;
    if (!await publish(folders,"category",data,library.revision)) return;
    folderDialog.close();
    if (add) {setCategories(data.id);dirty=true;}
    else {render();toast("分类已保存");}
  };
  folderDialog.showModal();
  if (add) f.label.focus();
}
$("#folders").onclick=()=>manageFolders();
$("#add-folder").onclick=()=>manageFolders(true);
reload();
