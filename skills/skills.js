"use strict";

const statusNames = { maintenance: "正在维护", unuploaded: "未上传", stopped: "停止维护" };
const categoryNames = {};
let catalog;
let activeCategory = "all";

const $skill = (selector) => document.querySelector(selector);
const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
function skillVisibility(skill) {
  return skill.visibility || catalog.categories.find((category) => category.id === skill.category)?.visibility || "private";
}

function setNotice(text = "", href = "") {
  const node = $skill("#page-notice");
  node.replaceChildren(document.createTextNode(text));
  if (href) {
    const link = document.createElement("a"); link.href = href; link.textContent = "查看或复制链接"; link.className = "notice-link";
    node.append(" ", link);
  }
  node.hidden = !text;
}

function inlineMarkdown(source) {
  const links = [];
  let text = String(source).replace(/\[([^\]]+)\]\(([^)]+)\)/g, (match, label, destination) => {
    const href = destination.trim();
    if (!/^(https?:\/\/|mailto:|\.\.?\/|\/)/i.test(href)) return label;
    const index = links.push(`<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(label)}</a>`) - 1;
    return "\u0000LINK" + index + "\u0000";
  });
  text = escapeHtml(text)
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[^*])\*([^*]+)\*/g, "$1<em>$2</em>")
    .replace(/\u0000LINK(\d+)\u0000/g, (_, index) => links[Number(index)]);
  return text;
}

function markdownHtml(source) {
  const lines = String(source || "").replaceAll("\r", "").split("\n");
  const output = [];
  let list = null;
  let code = false;
  const closeList = () => { if (list) { output.push("</" + list + ">"); list = null; } };
  for (const line of lines) {
    if (line.startsWith("```")) { closeList(); if (code) output.push("</code></pre>"); else output.push("<pre><code>"); code = !code; continue; }
    if (code) { output.push(escapeHtml(line) + "\n"); continue; }
    const heading = line.match(/^(#{1,3})\s+(.+)$/);
    const item = line.match(/^\s*[-*]\s+(.+)$/);
    const ordered = line.match(/^\s*\d+\.\s+(.+)$/);
    const quote = line.match(/^>\s?(.*)$/);
    if (heading) { closeList(); const level = heading[1].length; output.push(`<h${level}>${escapeHtml(heading[2])}</h${level}>`); }
    else if (/^\s*---+\s*$/.test(line)) { closeList(); output.push("<hr>"); }
    else if (quote) { closeList(); output.push("<blockquote><p>" + inlineMarkdown(quote[1]) + "</p></blockquote>"); }
    else if (item || ordered) { const type = ordered ? "ol" : "ul"; if (list !== type) { closeList(); list = type; output.push("<" + type + ">"); } output.push("<li>" + inlineMarkdown((item || ordered)[1]) + "</li>"); }
    else if (!line.trim()) { closeList(); }
    else { closeList(); output.push("<p>" + inlineMarkdown(line) + "</p>"); }
  }
  closeList(); if (code) output.push("</code></pre>");
  return output.join("\n");
}

async function loadCatalog() {
  const response = await fetch("./catalog.json", { cache: "no-store" });
  if (!response.ok) throw new Error("Skill 目录暂时无法加载。");
  catalog = await response.json();
  for (const category of catalog.categories || []) categoryNames[category.id] = category.name;
}

function renderTabs() {
  const tabs = $skill("#category-tabs");
  tabs.replaceChildren();
  const allButton = document.createElement("button");
  allButton.textContent = "全部"; allButton.dataset.category = "all"; allButton.role = "tab"; allButton.setAttribute("aria-selected", String(activeCategory === "all"));
  tabs.append(allButton);
  for (const category of catalog.categories || []) {
    const button = document.createElement("button");
    button.textContent = category.name; button.dataset.category = category.id; button.role = "tab"; button.setAttribute("aria-selected", String(activeCategory === category.id)); tabs.append(button);
  }
  tabs.onclick = (event) => { const button = event.target.closest("button"); if (!button) return; activeCategory = button.dataset.category; renderTabs(); renderCards(); };
}

function card(skill) {
  const node = document.createElement("article");
  const visibility = skillVisibility(skill);
  node.className = "skill-card" + (visibility === "private" ? " private" : "");
  const isAvailable = skill.availability ? skill.availability === "uploaded" : skill.status !== "unuploaded";
  node.innerHTML = `<div class="skill-top"><div><p class="eyebrow">${escapeHtml(categoryNames[skill.category] || "未分类")}</p><h2>${escapeHtml(skill.title)}</h2></div><span class="lock">${visibility === "private" ? "私密" : "公开"}</span></div><p class="skill-summary">${escapeHtml(skill.summary)}</p><div class="skill-meta"><span class="pill status status-${escapeHtml(skill.status)}">${escapeHtml(statusNames[skill.status] || skill.status)}</span>${isAvailable ? "" : "<span class=\"pill status status-unuploaded\">正文未上传</span>"}<span>v${escapeHtml(skill.version || "—")}</span><span>更新 ${escapeHtml(skill.updatedAt || "—")}</span></div><div class="card-actions"><button class="primary preview-action" ${isAvailable ? "" : "disabled"}>预览</button><button class="download-action" ${isAvailable ? "" : "disabled"}>下载</button><button class="link-action">复制链接</button></div>`;
  node.querySelector(".preview-action").onclick = () => previewSkill(skill);
  node.querySelector(".download-action").onclick = () => downloadSkill(skill);
  node.querySelector(".link-action").onclick = async () => {
    const url = new URL("./", location.href);
    url.searchParams.set("skill", skill.id);
    try { await navigator.clipboard.writeText(url.href); setNotice("已复制「" + skill.title + "」的独立链接。"); }
    catch { setNotice("浏览器未开放剪贴板，请从链接中复制。", url.href); }
  };
  return node;
}

function visibleSkills() {
  const query = $skill("#skill-search").value.trim().toLowerCase();
  return (catalog.skills || []).filter((skill) => (activeCategory === "all" || skill.category === activeCategory) && (!query || [skill.title, skill.summary, categoryNames[skill.category]].join(" ").toLowerCase().includes(query)));
}

function renderCards() {
  const container = $skill("#catalog");
  container.replaceChildren(...visibleSkills().map(card));
  $skill("#empty").hidden = container.children.length > 0;
}

async function readSkill(skill) {
  if (skillVisibility(skill) === "private") {
    const result = await SkillAuth.privateRequest(skill.privateObject || skill.id, "content");
    return result.content;
  }
  const response = await fetch(skill.content, { cache: "no-store" });
  if (!response.ok) throw new Error("这个 Skill 的预览内容还没有上传。");
  return response.text();
}

async function previewSkill(skill) {
  if (skill.availability === "unuploaded" || (!skill.availability && skill.status === "unuploaded")) { setNotice("「" + skill.title + "」目前尚未上传正文。"); return; }
  const dialog = $skill("#skill-preview");
  $skill("#preview-title").textContent = skill.title;
  $skill("#preview-meta").textContent = [categoryNames[skill.category], statusNames[skill.status], "v" + (skill.version || "—")].join(" · ");
  $skill("#preview-body").innerHTML = "<p class=\"muted\">正在加载预览…</p>";
  dialog.showModal();
  try { $skill("#preview-body").innerHTML = markdownHtml(await readSkill(skill)); }
  catch (error) { $skill("#preview-body").innerHTML = `<p class="error">${escapeHtml(error.message)}</p>`; }
}

async function downloadSkill(skill) {
  if (skill.availability === "unuploaded" || (!skill.availability && skill.status === "unuploaded")) return setNotice("「" + skill.title + "」目前尚未上传正文。");
  try {
    let blob;
    if (skillVisibility(skill) === "private") {
      const result = await SkillAuth.privateRequest(skill.privateObject || skill.id, "download", { name: skill.downloadName, type: skill.downloadType });
      const bytes = Uint8Array.from(atob(result.data), (char) => char.charCodeAt(0));
      blob = new Blob([bytes], { type: result.type || skill.downloadType || "application/octet-stream" });
    } else {
      const response = await fetch(skill.download || skill.content, { cache: "no-store" });
      if (!response.ok) throw new Error("这个 Skill 的下载文件还没有上传。");
      blob = await response.blob();
    }
    const link = document.createElement("a"); link.href = URL.createObjectURL(blob); link.download = skill.downloadName || skill.id; link.click(); setTimeout(() => URL.revokeObjectURL(link.href), 5000);
  } catch (error) { setNotice(error.message); }
}

function openFromUrl() {
  const id = new URLSearchParams(location.search).get("skill");
  const skill = catalog.skills.find((item) => item.id === id);
  if (skill) setTimeout(() => previewSkill(skill), 0);
}

async function initSkills() {
  try {
    await loadCatalog(); renderTabs(); renderCards();
    $skill("#skill-search").oninput = renderCards;
    $skill("#close-preview").onclick = () => $skill("#skill-preview").close();
    openFromUrl();
    await SkillAuth.restore();
  } catch (error) { setNotice(error.message); }
}

window.addEventListener("DOMContentLoaded", initSkills);
