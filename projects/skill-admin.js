"use strict";

const skillStatusChoices = [["maintenance", "正在维护"], ["unuploaded", "未上传"], ["stopped", "停止维护"]];
const skillAvailabilityChoices = [["unuploaded", "正文未上传"], ["uploaded", "正文已上传"]];
const skillVisibilityChoices = [["public", "公开"], ["private", "私密"]];
const skillEffectiveVisibility = (item, data) => item.visibility || data.categories.find((entry) => entry.id === item.category)?.visibility || "private";

function skillManagerPanel() {
  let catalog;
  let selectedId = "";
  const panel = box("Skill 管理", el("p", "", "在这里维护分类、公开状态、版本和正文。公开目录需要导出并发布 catalog.json，私密正文可直接安全上传到受控存储。"));
  const status = el("p", "sync-status", "正在读取公开目录…");
  const selector = el("select"); selector.setAttribute("aria-label", "选择 Skill");
  const title = el("input"); title.type = "text"; title.maxLength = 100; title.setAttribute("aria-label", "Skill 名称");
  const summary = el("input"); summary.type = "text"; summary.maxLength = 240; summary.setAttribute("aria-label", "Skill 说明");
  const category = el("select"); category.setAttribute("aria-label", "Skill 分类");
  const categoryEditor = el("select"); categoryEditor.setAttribute("aria-label", "选择要管理的分类");
  const categoryName = el("input"); categoryName.type = "text"; categoryName.maxLength = 60; categoryName.setAttribute("aria-label", "分类名称");
  const categoryVisibility = el("select"); categoryVisibility.setAttribute("aria-label", "分类默认权限");
  const visibility = el("select"); visibility.setAttribute("aria-label", "Skill 权限");
  const state = el("select"); state.setAttribute("aria-label", "Skill 状态");
  const availability = el("select"); availability.setAttribute("aria-label", "正文上传状态");
  const version = el("input"); version.type = "text"; version.maxLength = 40; version.setAttribute("aria-label", "Skill 版本");
  const updatedAt = el("input"); updatedAt.type = "date"; updatedAt.setAttribute("aria-label", "更新时间");
  const publicPath = el("input"); publicPath.type = "text"; publicPath.placeholder = "./content/example.md"; publicPath.setAttribute("aria-label", "公开正文路径");
  const objectName = el("input"); objectName.type = "text"; objectName.placeholder = "skill-id"; objectName.setAttribute("aria-label", "私密 OSS 对象名");
  const downloadName = el("input"); downloadName.type = "text"; downloadName.placeholder = "skill-id.md"; downloadName.setAttribute("aria-label", "下载文件名");
  const contentFile = el("input"); contentFile.type = "file"; contentFile.accept = ".md,.markdown,text/markdown,text/plain"; contentFile.setAttribute("aria-label", "Skill Markdown 正文");
  const importFile = el("input"); importFile.type = "file"; importFile.accept = "application/json,.json"; importFile.hidden = true;
  const row = (label, input) => { const wrap = el("label", "full", label); wrap.append(input); return wrap; };
  const grid = el("div", "fields");
  grid.append(row("选择 Skill", selector), row("所属分类", category), row("名称", title), row("说明", summary), row("访问权限", visibility), row("维护状态", state), row("正文上传状态", availability), row("版本", version), row("更新时间", updatedAt), row("公开正文路径", publicPath), row("私密对象名", objectName), row("下载文件名", downloadName), row("选择 Markdown 正文", contentFile));
  const categoryGrid = el("div", "fields skill-category-editor");
  categoryGrid.append(el("h3", "full", "分类默认权限"), row("选择分类", categoryEditor), row("分类名称", categoryName), row("分类默认访问权限", categoryVisibility));
  const actions = el("div", "actions");
  const save = button("保存目录设置", saveMetadata, "primary");
  const upload = button("安全上传私密正文", uploadPrivateContent, "primary");
  const newSkill = button("新增 Skill", createSkill, "link-button");
  const newCategory = button("新增分类", createCategory, "link-button");
  const exportButton = button("导出 catalog.json", exportCatalog, "link-button");
  const importButton = button("导入 catalog.json", () => importFile.click(), "link-button");
  const saveCategory = button("保存分类", updateCategory, "link-button");
  actions.append(save, upload, newSkill, newCategory, exportButton, importButton, saveCategory);
  panel.append(status, grid, categoryGrid, actions);

  function message(text) { status.textContent = text; }
  function current() { return catalog?.skills.find((item) => item.id === selectedId); }
  function refreshSelectors() {
    options(selector, catalog.skills.map((item) => [item.id, item.title + (skillEffectiveVisibility(item, catalog) === "private" ? " · 私密" : " · 公开")]), selectedId);
    options(category, catalog.categories.map((item) => [item.id, item.name]), current()?.category);
    options(categoryEditor, catalog.categories.map((item) => [item.id, item.name]), categoryEditor.value || catalog.categories[0]?.id);
    fillCategory();
  }
  function fillCategory() {
    const item = catalog?.categories.find((entry) => entry.id === categoryEditor.value);
    if (!item) return;
    categoryName.value = item.name;
    options(categoryVisibility, skillVisibilityChoices, item.visibility || "private");
  }
  function fill() {
    const item = current(); if (!item) return;
    title.value = item.title || ""; summary.value = item.summary || "";
    options(category, catalog.categories.map((entry) => [entry.id, entry.name]), item.category);
    options(visibility, !item.visibility ? [["inherit", "沿用分类设置"], ...skillVisibilityChoices] : skillVisibilityChoices,
      item.visibility || "inherit");
    options(state, skillStatusChoices, item.status || "unuploaded");
    options(availability, skillAvailabilityChoices, item.availability || (item.status === "unuploaded" ? "unuploaded" : "uploaded"));
    version.value = item.version === "—" ? "" : item.version || "";
    updatedAt.value = /^\d{4}-\d{2}-\d{2}$/.test(item.updatedAt || "") ? item.updatedAt : "";
    publicPath.value = item.content || ""; objectName.value = item.privateObject || item.id;
    downloadName.value = item.downloadName || item.id + ".md";
    contentFile.value = "";
    upload.disabled = skillEffectiveVisibility(item, catalog) !== "private";
    upload.textContent = skillEffectiveVisibility(item, catalog) === "private" ? "安全上传私密正文" : "公开正文随 Pages 文件发布";
  }
  async function load() {
    try {
      const response = await fetch("../skills/catalog.json", { cache: "no-store" });
      if (!response.ok) throw new Error("公开目录暂时无法读取。");
      catalog = await response.json();
      selectedId = catalog.skills[0]?.id || "";
      refreshSelectors(); fill();
      message("已加载 " + catalog.skills.length + " 个 Skill。修改后导出 catalog.json，再替换仓库中的目录文件并发布。");
    } catch (error) { message(error.message); }
  }
  function validateCatalog(value) {
    if (!value || !Array.isArray(value.categories) || !Array.isArray(value.skills)) throw new Error("目录格式需要包含 categories 和 skills 数组。");
    const ids = new Set();
    for (const category of value.categories) {
      if (!/^[a-z0-9][a-z0-9_-]{1,60}$/.test(category.id || "") || !category.name?.trim()) throw new Error("分类需要有效的英文 ID 和名称。");
      if (category.visibility && !["public", "private"].includes(category.visibility)) throw new Error("分类默认权限只能是公开或私密。");
    }
    for (const item of value.skills) {
      if (!/^[a-z0-9][a-z0-9_-]{1,80}$/.test(item.id || "") || ids.has(item.id)) throw new Error("Skill ID 必须唯一，并使用英文小写、数字、连字符或下划线。");
      ids.add(item.id);
      if (!value.categories.some((entry) => entry.id === item.category)) throw new Error("Skill「" + item.title + "」引用了不存在的分类。");
      if (item.visibility && !["public", "private"].includes(item.visibility)) throw new Error("访问权限只能是公开或私密。");
      if (!skillStatusChoices.some(([key]) => key === item.status)) throw new Error("请检查 Skill 状态字段。");
      if (item.availability && !skillAvailabilityChoices.some(([key]) => key === item.availability)) throw new Error("正文上传状态只能是已上传或未上传。");
      if (item.status === "unuploaded" && item.availability === "uploaded") throw new Error("维护状态为未上传时，正文上传状态也必须是未上传。");
      if (skillEffectiveVisibility(item, value) === "private" && item.availability === "uploaded" && !/^[a-z0-9][a-z0-9_-]{1,80}$/.test(item.privateObject || "")) throw new Error("私密 Skill「" + item.title + "」需要有效的私密对象名。");
      if (skillEffectiveVisibility(item, value) === "public" && item.availability === "uploaded" && !/^\.\/content\/[a-zA-Z0-9._-]+\.md$/.test(item.content || "")) throw new Error("公开 Skill「" + item.title + "」需要使用 ./content/文件名.md 正文路径。");
    }
  }
  function saveMetadata() {
    const item = current(); if (!item) return;
    if (!title.value.trim() || !summary.value.trim()) return message("名称和说明都需要填写。");
    item.title = title.value.trim(); item.summary = summary.value.trim(); item.category = category.value;
    if (visibility.value === "inherit") delete item.visibility; else item.visibility = visibility.value;
    item.status = state.value; item.version = version.value.trim() || "—";
    item.availability = state.value === "unuploaded" ? "unuploaded" : availability.value;
    item.updatedAt = updatedAt.value || "—";
    if (skillEffectiveVisibility(item, catalog) === "public") {
      if (state.value === "maintenance" && !/^\.\/content\/[a-zA-Z0-9._-]+\.md$/.test(publicPath.value.trim())) return message("公开正文路径请使用 ./content/文件名.md 格式。");
      item.content = publicPath.value.trim(); item.download = publicPath.value.trim();
    } else {
      if (!/^[a-z0-9][a-z0-9_-]{1,80}$/.test(objectName.value.trim())) return message("私密对象名只能包含英文小写、数字、连字符和下划线。");
      item.privateObject = objectName.value.trim();
    }
    if (!/^[a-zA-Z0-9._-]+$/.test(downloadName.value.trim())) return message("下载文件名只能包含字母、数字、点、连字符和下划线。");
    item.downloadName = downloadName.value.trim(); item.downloadType = "text/markdown";
    try { validateCatalog(catalog); } catch (error) { return message(error.message); }
    refreshSelectors(); fill();
    message("目录设置已在本页更新。请导出 catalog.json 并发布，线上目录才会改变。");
  }
  function downloadJson() {
    const blob = new Blob([JSON.stringify(catalog, null, 2) + "\n"], { type: "application/json" });
    downloadFile(blob, "catalog.json");
  }
  async function exportCatalog() { try { validateCatalog(catalog); downloadJson(); message("catalog.json 已下载，可替换仓库的 skills/catalog.json 后发布。"); } catch (error) { message(error.message); } }
  function createSkill() {
    const id = "new-skill-" + crypto.randomUUID().slice(0, 8);
    const item = { id, category: catalog.categories[0]?.id || "", title: "新 Skill", summary: "补充 Skill 说明。", visibility: "private", status: "unuploaded", version: "—", updatedAt: "—", privateObject: id, downloadName: id + ".md", downloadType: "text/markdown" };
    catalog.skills.unshift(item); selectedId = id; refreshSelectors(); fill(); message("已新增草稿。修改名称、分类和权限后导出 catalog.json。");
  }
  function createCategory() {
    const name = prompt("请输入新分类名称");
    if (!name?.trim()) return;
    const id = name.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "category-" + crypto.randomUUID().slice(0, 6);
    if (catalog.categories.some((item) => item.id === id)) return message("这个分类已经存在，请换一个名称。");
    catalog.categories.push({ id, name: name.trim(), description: "", visibility: "private" });
    categoryEditor.value = id; refreshSelectors(); message("分类已添加，默认私密。可在分类默认权限中切换公开或私密。");
  }
  function updateCategory() {
    const item = catalog.categories.find((entry) => entry.id === categoryEditor.value);
    if (!item || !categoryName.value.trim()) return message("请填写分类名称。");
    item.name = categoryName.value.trim(); item.visibility = categoryVisibility.value;
    refreshSelectors(); fill(); message("分类默认权限已更新。Skill 未显式设置权限时会跟随分类。");
  }
  async function uploadPrivateContent() {
    const item = current(); const file = contentFile.files[0];
    if (!item || !file) return message("请先选择一个 Skill 和 Markdown 文件。");
    if (skillEffectiveVisibility(item, catalog) !== "private") return message("公开正文应放入 skills/content/ 并通过 Pages 发布。");
    if (file.size > 1024 * 1024) return message("私密 Skill 正文限制为 1 MiB。请拆分成更小的 Skill。");
    upload.disabled = true; message("正在登录态校验并上传私密正文…");
    try {
      if (!activeLogin(cloudSession)) throw new Error("请先登录工具。");
      await loadCloudSdk();
      const auth = await authRequest("skill-storage", { token: cloudSession.token, generation: cloudSession.generation ?? 2 });
      const client = new window.OSS({ region: "oss-cn-beijing", bucket: "super-auto", secure: true, authorizationV4: true,
        accessKeyId: auth.AccessKeyId, accessKeySecret: auth.AccessKeySecret, stsToken: auth.SecurityToken, timeout: 12000 });
      const objectNameValue = objectName.value.trim();
      if (!/^[a-z0-9][a-z0-9_-]{1,80}$/.test(objectNameValue)) throw new Error("私密对象名格式无效。");
      await client.put(auth.prefix + objectNameValue, file, { headers: { "Content-Type": "text/markdown; charset=utf-8" } });
      item.privateObject = objectNameValue; item.downloadName = item.downloadName || item.id + ".md"; item.downloadType = "text/markdown";
      item.version = version.value.trim() || item.version || "1.0.0";
      item.updatedAt = updatedAt.value || today;
      item.status = "maintenance";
      item.availability = "uploaded";
      validateCatalog(catalog); fill();
      message("正文已安全上传到私有 OSS，未生成公开文件地址。请导出 catalog.json 并发布 Skill 元信息。");
    } catch (error) { message(error.message || "私密 Skill 上传失败。"); }
    finally { upload.disabled = skillEffectiveVisibility(item, catalog) !== "private"; }
  }
  importFile.onchange = async () => {
    const file = importFile.files[0]; importFile.value = ""; if (!file) return;
    try { const next = JSON.parse(await file.text()); validateCatalog(next); catalog = next; selectedId = catalog.skills[0]?.id || ""; refreshSelectors(); fill(); message("目录已导入。请检查后导出 catalog.json。"); }
    catch (error) { message("导入失败。" + error.message); }
  };
  selector.onchange = () => { selectedId = selector.value; fill(); };
  categoryEditor.onchange = fillCategory;
  category.onchange = () => {
    const item = current(); if (!item) return;
    const previous = skillVisibility(item); item.category = category.value;
    if (item.visibility && item.visibility === previous) delete item.visibility;
    fill();
  };
  panel.append(importFile);
  setTimeout(load, 0);
  return panel;
}
