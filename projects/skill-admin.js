"use strict";

function skillLink(upload = false) {
  const a = el("a", "link-button", upload ? "上传 Skill" : "Skill 目录");
  a.href = upload ? "../skills/?upload=1" : "../skills/";
  a.target = "_blank";
  a.rel = "noopener noreferrer";
  a.prepend(icon(upload ? "plus" : "book"));
  return a;
}

function skillManagerPanel() {
  const actions = el("div", "actions");
  actions.append(skillLink(), skillLink(true));
  return box("Skill 管理", el("p", "", "在 Skill 库中上传 Markdown、编辑分类与权限。已登录的设备可以直接进入。"), actions);
}
