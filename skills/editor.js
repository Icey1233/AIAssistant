"use strict";
const edit = $("#editor"), folderDialog = $("#folder");
const editor = $("#editor form"), folders = $("#folder form");
const fields = editor.elements, body = $("#content");
const limit = 1024 * 1024;
let dirty = false, original = "", fileRun = 0, savedSource = "";

let bundle, currentFile, selectFile, bundleChanged, draftOnly;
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
  bundle=currentFile=selectFile=null;
  draftOnly=bundleChanged=false;
  $("#workspace .file-tree").replaceChildren();
  $("#current-path").textContent=$("#drop strong").textContent="";
  editor.querySelector(".error").textContent="";
  busy(editor,false);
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
  const offlineBundle=bundle && library.bundleVersion!==1;
  const exportOnly=!!(draftOnly || offlineBundle);
  $("#draft").hidden=!exportOnly;
  $("#draft").textContent=offlineBundle && !draftOnly?"云端尚未支持完整包。你可以在本机预览、编辑和下载 ZIP。单文件仍可正常发布。":"仅在本机处理文件。关闭前请下载草稿，登录后可重新导入。";
  editor.classList.toggle("draft",exportOnly);
  editor.querySelector(".metadata").hidden=exportOnly;
  fields.title.required=!exportOnly;
  if (exportOnly) {
    editor.querySelector("[type=submit]").textContent=bundle?"下载 ZIP 草稿":"下载草稿";
    return false;
  }
  const cat = category(fields.category.value);
  const visibility=fields.visibility.value;
  const open = (visibility==="inherit"?cat?.visibility:visibility)==="public";
  const label=editor.querySelector(".metadata .audience");
  label.classList.toggle("open",open);
  label.textContent=(bundle?"整包 "+bundle.files.length+" 个文件 · ":"")+(visibility==="inherit"?"跟随「"+cat.name+"」。":"")+
    (open?"任何人都能查看和下载。"+(cat?.visibility==="private"?"所属私密分类仍会隐藏。":""):"私密链接也需登录后查看。");
  editor.querySelector("[type=submit]").textContent = (local?"演示 · ":"")+
    (fields.status.value==="unuploaded"?"保存条目":open?"公开发布":"保存为私密");
  return open;
}
fields.category.onchange=fields.visibility.onchange=audience;
fields.status.onchange=audience;
function mode(preview) {
  $("#write").hidden=savedSource===null;
  $("#write").setAttribute("aria-pressed",!preview);
  $("#preview").setAttribute("aria-pressed",preview);
  body.hidden=preview;
  $("#rendered").hidden=!preview;
  if (!preview) return;
  if (currentFile) filesUI.show($("#rendered"),bundle,currentFile,source(),file=>selectFile(file));
  else {
    $("#rendered").className="markdown";
    markdown($("#rendered"),source(),"");
  }
}
$("#write").onclick=()=>mode(false);
$("#preview").onclick=()=>mode(true);
// Textareas normalize line endings. Preserve the original bytes until edited.
function source() {
  return savedSource===null || savedSource.replace(/\r\n?/g,"\n")===body.value ? savedSource : body.value;
}
function updateSize() {
  const bytes=savedSource===null?filesUI.bytes(currentFile):new Blob([source()]).size;
  $("#size").textContent=filesUI.size(bytes);
}
function flushFile() {
  if (!currentFile || savedSource===null) return;
  const value=source();
  if (value!==savedSource) {
    currentFile.data=filesUI.encode(value);
    savedSource=value;
    bundleChanged=true;
  }
}
function loadSource(pack,content="") {
  bundle=pack;
  currentFile=selectFile=null;
  savedSource=body.value=content;
  const nav=$("#workspace .file-tree");
  nav.replaceChildren();
  nav.hidden=$("#current-path").hidden=!pack;
  $("#export-package").hidden=!pack || draftOnly || library.bundleVersion!==1;
  edit.classList.toggle("with-package",!!pack);
  $("#write").textContent=pack?"编辑":"正文";
  $("#drop strong").textContent=pack?pack.name+" · "+pack.files.length+" 个文件 · 可重新选择替换":"也可将文件或整个 Skill 文件夹拖到这里";
  if (pack) {
    selectFile=filesUI.tree(nav,pack,file=>{
      flushFile();
      currentFile=file;
      savedSource=filesUI.text(file);
      body.value=savedSource??"";
      $("#current-path").textContent=file.path;
      updateSize();
      mode(true);
    });
  } else {
    updateSize();
    mode(false);
  }
  audience();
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
  if ((!currentFile || currentFile.path===filesUI.entry) && body.value.length>10 && body.value.length<limit) infer(body.value.slice(0,4096));
  updateSize();audience();
};
$("#pick").onclick=()=>$("#file").click();
$("#pick-folder").onclick=()=>$("#folder-input").click();
$("#file").onchange=e=>{if (e.target.files.length) importFile(e.target.files[0]);e.target.value="";};
$("#folder-input").onchange=e=>{
  if (e.target.files.length) importFile(null,[...e.target.files].map(file=>({file,path:file.webkitRelativePath})));
  e.target.value="";
};
async function directoryFiles(root) {
  const files=[];
  let visited=0;
  async function visit(entry,path) {
    if (++visited>1024 || path.split("/").length>17) throw Error("目录过深或文件过多，请检查文件夹。");
    if (entry.isFile) {
      const file=await new Promise((resolve,reject)=>entry.file(resolve,reject));
      files.push({path,file});
    } else {
      const reader=entry.createReader();
      while (true) {
        const entries=await new Promise((resolve,reject)=>reader.readEntries(resolve,reject));
        if (!entries.length) break;
        for (const child of entries) await visit(child,path+"/"+child.name);
      }
    }
  }
  await visit(root,root.name);
  return files;
}
for (const type of ["dragenter","dragover","dragleave","drop"]) {
  edit.addEventListener(type,event=>{
    if (!event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    $("#drop").classList.toggle("drag",type==="dragenter"||type==="dragover");
    if (type!=="drop" || editor.inert) return;
    const transfer=event.dataTransfer;
    if (transfer.files.length!==1) {
      editor.querySelector(".error").textContent="一次请选择一个 Markdown、ZIP 或文件夹。";
      return;
    }
    const entry=transfer.items[0]?.webkitGetAsEntry?.();
    if (entry?.isDirectory) importFile(null,directoryFiles(entry));
    else importFile(transfer.files[0]);
  });
}
async function importFile(file,folder) {
  const sequence=++fileRun;
  const error=editor.querySelector(".error");
  error.textContent="";
  busy(editor,true);
  try {
    let pack,content;
    if (folder || /\.zip$/i.test(file.name)) {
      pack=folder ? await SkillBundle.fromFolder(await folder) : await SkillBundle.fromZip(file);
      content=filesUI.text(pack.files.find(f=>f.path===filesUI.entry));
    } else {
      if (!/\.(md|markdown)$/i.test(file.name)) throw Error("请选择 Markdown、ZIP 或整个 Skill 文件夹。");
      if (!file.size || file.size>limit) throw Error("请选择非空且不超过 1 MiB 的文件。");
      content=new TextDecoder("utf-8",{fatal:true,ignoreBOM:true}).decode(await file.arrayBuffer());
      if (!content.trim() || content.includes("\0")) throw Error("请选择非空的 UTF-8 Markdown 文件。");
    }
    if (sequence!==fileRun || !edit.open) return;
    flushFile();
    if (bundle && !pack) {
      if (!confirm("切换为单文件将移除包内所有附件。若只想修改正文，请选择 SKILL.md 后点「编辑」。继续切换吗？")) return;
    } else if ((bundle ? bundleChanged : source()!==original && source().trim()) && !confirm("替换当前未保存的内容？")) return;
    bundleChanged=!!pack;
    loadSource(pack,pack?"":content);
    infer(content);
    if (!fields.title.value.trim()) fields.title.value=(pack?.name||file.name.replace(/\.[^.]+$/,"")).slice(0,80);
    if (fields.status.value==="unuploaded") fields.status.value="maintenance";
    if (!pack) {
      $("#drop strong").textContent=file.name+" · 重新选择替换";
      mode(true);
    }
    dirty=true;
    audience();
  } catch (e) {
    if (sequence===fileRun) {
      error.textContent=e instanceof TypeError?"无法读取，请检查文件编码和格式。":e.message;
      error.scrollIntoView({block:"center"});
    }
  } finally { if (sequence===fileRun) busy(editor,false); }
}
async function exportPackage() {
  const error=editor.querySelector(".error");
  error.textContent="";
  flushFile();
  busy(editor,true);
  const active=bundle;
  try {
    SkillBundle.validate(active);
    const zip=await SkillBundle.toZip(active);
    if (edit.open && bundle===active) {
      saveFile(zip,active.name+".zip");
      if (draftOnly || library.bundleVersion!==1) dirty=false;
    }
  } catch(e) { error.textContent=e.message; }
  finally { busy(editor,false); }
}
$("#export-package").onclick=exportPackage;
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
async function openEditor(item,previewOnly=false) {
  if (edit.open || !library || (!auth.active && !fallback && !previewOnly) || ((fallback || previewOnly) && item)) return;
  const snapshot=library;
  const result=item?.available?await read(item.id):{};
  if (snapshot!==library || (!auth.active && !fallback && !previewOnly) || edit.open) return;
  if (result.bundle) SkillBundle.validate(result.bundle);
  resetEditor();
  draftOnly=previewOnly || fallback;
  $("#editor-title").textContent=draftOnly?"本地预览与草稿":item?"编辑 Skill":"上传 Skill";
  editor.querySelector(".error").textContent="";
  fields.title.value=item?.title||"";
  fields.summary.value=item?.summary||"";
  fields.visibility.value=item?.visibility||"private";
  fields.status.value=item?.status||"maintenance";
  fields.status.querySelector("[value=unuploaded]").disabled=Boolean(item?.available);
  fields.version.value=item?.version||"";
  setCategories(item?.category||param("category"));
  original=result.content||"";
  loadSource(result.bundle,original);
  editor.onsubmit=async e=>{
    e.preventDefault();
    if (editor.inert) return;
    const error=editor.querySelector(".error");
    const data=Object.fromEntries(new FormData(editor));
    data.title=data.title.trim();
    data.summary=data.summary.replace(/\s+/g," ").trim();
    data.version=data.version.trim();
    flushFile();
    if (bundle && (draftOnly || library.bundleVersion!==1)) return exportPackage();
    const content=bundle?"":source();
    if (draftOnly) {
      if (!content.trim() || content.includes("\0") || new Blob([content]).size>limit)
        return error.textContent="请选择文件或粘贴不超过 1 MiB 的 Markdown 正文。";
      error.textContent="";
      saveMarkdown(content,"SKILL.md");
      dirty=false;
      return;
    }
    if (!data.title) return error.textContent="请填写名称。";
    if (bundle) {
      try { SkillBundle.validate(bundle); }
      catch (e) { return error.textContent=e.message; }
      if (bundleChanged) data.bundle=bundle;
    } else if (result.bundle) data.replaceBundle=true;
    if (!bundle && !content.trim() && (item?.available||data.status==="maintenance")) return error.textContent="请上传文件或粘贴正文。只创建条目时可选择「未上传」。";
    if ((bundle || content.trim()) && data.status==="unuploaded") return error.textContent="已填写正文，请改为正在维护或停止维护。";
    if (content.includes("\0")||new Blob([content]).size>limit) return error.textContent="请使用不超过 1 MiB 的 Markdown 文本。";
    if (!bundle && content.trim() && content!==original) data.content=content;
    if (audience() && !confirm("公开「"+data.title+"」后，任何人都能查看和下载"+(bundle?"全部 "+bundle.files.length+" 个文件":"")+"。请确认已移除个人资料和密钥。")) return;
    const slug=data.title.toLowerCase().replace(/[^a-z0-9]+/g,"-").slice(0,48).replace(/^-|-$/g,"");
    data.id=item?.id||((slug||"skill")+"-"+crypto.randomUUID().slice(0,12));
    if (!await publish(editor,data.bundle?"bundle":"skill",data,library.revision)) return;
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
