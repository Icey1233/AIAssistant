"use strict";

// A package stays in memory. Only text and raster images are rendered. Scripts,
// templates and HTML are displayed as source, never opened as documents.
const filesUI = (() => {
  const entry = "SKILL.md";
  const isMarkdown = file => /\.(md|markdown)$/i.test(file.path);
  const imageTypes = {png:"png",jpg:"jpeg",jpeg:"jpeg",webp:"webp",gif:"gif",avif:"avif"};
  function raster(file) {
    const ext = file.path.split(".").pop().toLowerCase();
    if (Object.hasOwn(imageTypes,ext)) return "data:image/"+imageTypes[ext]+";base64,"+file.data;
  }
  function bytes(file) {
    return file.data.length * 3 / 4 - (file.data.endsWith("==") ? 2 : file.data.endsWith("=") ? 1 : 0);
  }
  function size(n) {
    return n>=1048576 ? (n/1048576).toFixed(2)+" MiB" : n>=1024 ? (n/1024).toFixed(1)+" KiB" : n+" B";
  }
  function text(file) {
    if (raster(file)) return null;
    try {
      const raw=Uint8Array.from(atob(file.data),c=>c.charCodeAt(0));
      const value=new TextDecoder("utf-8",{fatal:true,ignoreBOM:true}).decode(raw);
      return value.includes("\0") ? null : value;
    } catch { return null; }
  }
  function encode(value) {
    const raw=new TextEncoder().encode(value);
    let binary="";
    for (let i=0;i<raw.length;i+=32768) binary+=String.fromCharCode(...raw.subarray(i,i+32768));
    return btoa(binary);
  }
  function tree(root,bundle,choose) {
    root.replaceChildren();
    const folders=new Map([["",root]]);
    const buttons=new Map();
    const sorted=[...bundle.files].sort((a,b)=>Number(b.path===entry)-Number(a.path===entry) ||
      a.path.localeCompare(b.path,"zh-CN",{numeric:true}));
    for (const file of sorted) {
      const parts=file.path.split("/");
      const name=parts.pop();
      let path="", parent=root;
      for (const part of parts) {
        path+=part+"/";
        if (!folders.has(path)) {
          const group=el("details"), label=el("summary","",part);
          label.prepend(icon("folder"));
          group.open=true;
          group.append(label);
          parent.append(group);
          folders.set(path,group);
        }
        parent=folders.get(path);
      }
      const node=button(name,()=>select(file),isMarkdown(file)?"file":raster(file)?"eye":"code");
      node.dataset.path=node.title=file.path;
      buttons.set(file,node);
      parent.append(node);
    }
    let current;
    function select(file) {
      if (current===file) return;
      choose(file);
      buttons.get(current)?.removeAttribute("aria-current");
      current=file;
      const node=buttons.get(file);
      node.setAttribute("aria-current","true");
      for (let group=node.parentElement;group!==root;group=group.parentElement) group.open=true;
    }
    select(sorted[0]);
    return select;
  }

  // Resolve relative Markdown references only against the current package.
  // No requests for remote images or site-relative paths are made.
  function packageMarkdown(view,source,bundle,file,select) {
    function resolve(ref) {
      if (!ref || /^(?:[a-z]+:|[/\\#])/i.test(ref)) return;
      let path;
      try { path=decodeURIComponent(ref.split(/[?#]/)[0]); } catch { return; }
      const parts=file.path.split("/").slice(0,-1);
      for (const part of path.split("/")) {
        if (part==="..") { if (!parts.length) return; parts.pop(); }
        else if (part && part!==".") parts.push(part);
      }
      const target=parts.join("/").normalize("NFC");
      return bundle.files.find(f=>f.path.normalize("NFC")===target);
    }
    const parser=window.markdownit({html:false,linkify:false}).disable(["autolink"]);
    parser.validateLink=href=>Boolean(resolve(href)) || md.validateLink(href);
    parser.renderer.rules.image=(tokens,i)=>{
      const token=tokens[i], target=resolve(token.attrGet("src"));
      const src=target && raster(target);
      const alt=parser.utils.escapeHtml(token.content||"图片");
      return src ? '<img alt="'+alt+'" src="'+src+'">' : alt;
    };
    const head=header(source);
    view.innerHTML=parser.render(head?source.slice(head[0].length):source);
    for (const a of view.querySelectorAll("a")) {
      const target=resolve(a.getAttribute("href"));
      if (target) {
        const jump=button(a.textContent||target.path,()=>select(target),null,"jump");
        jump.title=target.path;
        a.replaceWith(jump);
      } else if (md.validateLink(a.getAttribute("href"))) {
        a.target="_blank"; a.rel="noopener noreferrer";
      } else a.replaceWith(a.textContent);
    }
    if (!view.textContent.trim()&&!view.querySelector("img")) view.textContent="暂无正文";
  }
  function show(view,bundle,file,value,select,raw=false) {
    view.replaceChildren();
    view.className="file-view";
    if (value===null) {
      const src=raster(file);
      if (src) {
        const img=el("img");
        img.alt=file.path;
        img.onerror=()=>view.replaceChildren("无法预览图片，请下载完整包查看。");
        img.src=src;
        view.append(img);
      } else view.textContent="二进制文件 · "+size(bytes(file))+"，下载完整包后可查看。";
    } else if (!raw && isMarkdown(file)) {
      view.classList.add("markdown");
      packageMarkdown(view,value,bundle,file,select);
    } else {
      view.classList.add("raw");
      view.textContent=value;
    }
    view.scrollTop=0;
  }
  function readerPanel(paper,bundle) {
    const panel=el("div","file-panel"), side=el("aside","file-side");
    const nav=el("nav","file-tree"), main=el("div","file-main");
    const bar=el("div","row tabs"), view=el("div","file-view"), path=el("div","file-path");
    side.append(el("strong","",bundle.name),nav);
    main.append(path,bar,view);
    panel.append(side,main);
    paper.append(panel);
    const select=tree(nav,bundle,file=>{
      const value=text(file);
      path.textContent=file.path+"  ·  "+size(bytes(file));
      bar.replaceChildren();
      bar.hidden=value===null;
      const preview=button("预览",()=>render(false)), raw=button("原文",()=>render(true));
      function render(original) {
        preview.setAttribute("aria-pressed",!original);
        raw.setAttribute("aria-pressed",original);
        show(view,bundle,file,value,f=>select(f),original);
      }
      if (isMarkdown(file)) bar.append(preview,raw);
      else if (value!==null) bar.append(el("small","","纯文本 · 脚本不会运行"));
      if (value!==null) bar.append(button("复制正文",()=>copy(value,"已复制当前文件"),"copy","quiet push"));
      render(false);
    });
  }
  return {tree,text,encode,size,bytes,show,readerPanel,entry};
})();
