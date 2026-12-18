"use strict";

function colleagues() {
  return records.filter((r) => r.kind === "contact" && !r.removed)
    .sort((a, b) => a.name.localeCompare(b.name, "zh-CN") || a.role.localeCompare(b.role, "zh-CN"));
}

function matchingContacts(list, query) {
  const term = query.trim().toLowerCase();
  return list.filter((person) => [person.name, person.role, person.phone].join(" ").toLowerCase().includes(term));
}

function editContact(original) {
  beginDialog(original ? "编辑同事" : "添加同事", "保存同事", async (data) => {
    const contact = {
      kind: "contact", id: original?.id || crypto.randomUUID(), group: "company",
      name: data.name.trim(), role: data.role.trim(), phone: data.phone.trim(),
      day: today, updated: Math.max(Date.now(), (original?.updated || 0) + 1),
    };
    await persist([contact]);
    resetFilters();
    refreshView();
  });
  field("name", "姓名", "text", original?.name, true, true).maxLength = 60;
  field("role", "岗位", "text", original?.role).placeholder = "例如：数值策划";
  field("phone", "电话", "tel", original?.phone).placeholder = "手机号或分机号";
  recordDialog.showModal();
}

async function removeContact(person) {
  if (!await ask("移除同事？", "将从通讯录中移除「" + person.name + "」。历史反馈保留原始姓名。", "确认移除", true)) return;
  try {
    await persist([{ kind: "contact", id: person.id, group: "company", removed: true, day: today,
      updated: Math.max(Date.now(), person.updated + 1) }]);
    renderContacts();
  } catch (error) {
    message($("#notice"), error.message);
  }
}

function renderContacts() {
  const list = colleagues();
  const shown = matchingContacts(list, $("#record-search").value);
  const grid = el("div", "resource-grid");
  results.replaceChildren(grid);
  if (!shown.length) {
    const empty = el("div", "paper no-records");
    empty.append(el("h2", "", list.length ? "没有匹配的同事" : "通讯录里还没有同事"));
    if (list.length) empty.append(button("重置筛选", () => $("#clear-filters").click(), "link-button"));
    else empty.append(button("添加同事", () => editContact(), "primary"));
    results.replaceChildren(empty);
  }
  for (const person of shown) {
    const card = el("article", "paper contact");
    const badge = el("span", "contact-badge", Array.from(person.name)[0]);
    badge.setAttribute("aria-hidden", "true");
    const bio = el("div");
    bio.append(el("h2", "", person.name), el("small", "", person.role || "岗位未填写"));
    const phone = el("div", "contact-phone", person.phone || "电话未填写");
    if (person.phone) phone.append(copyButton("复制电话", person.phone));
    const actions = el("div", "entry-actions");
    actions.append(button("关联记录", () => preview(person)), button("编辑", () => editContact(person)), button("移除", () => removeContact(person)));
    card.append(badge, bio, phone, actions);
    grid.append(card);
  }
}

function frequentContacts(list) {
  const byName = new Map();
  for (const person of list) {
    byName.set(person.name, byName.has(person.name) ? null : person.id);
  }
  const usage = new Map();
  for (const entry of records) {
    if (entry.kind !== "feedback") continue;
    const id = entry.contactId || byName.get(entry.person?.trim());
    if (!id) continue;
    const stats = usage.get(id) || { count: 0, last: 0 };
    stats.count++;
    stats.last = Math.max(stats.last, entry.updated);
    usage.set(id, stats);
  }
  return [...list].sort((a, b) => {
    const first = usage.get(a.id);
    const second = usage.get(b.id);
    return (second?.count || 0) - (first?.count || 0) ||
      (second?.last || 0) - (first?.last || 0) || b.updated - a.updated;
  }).slice(0, 3);
}

function feedbackPerson(source, base) {
  const input = field("person", "反馈人", "text", base.person, true);
  input.placeholder = "输入姓名或选择同事";
  input.autocomplete = "off";
  const id = el("input");
  id.type = "hidden";
  id.name = "contactId";
  id.value = base.contactId || "";
  recordFields.append(id);
  input.addEventListener("input", () => { id.value = ""; });
  const list = colleagues();
  if (!list.length) return;
  const shortcuts = el("div", "full colleague-chips");
  shortcuts.append(el("small", "", "常用同事"));
  const picker = el("div", "full colleague-picker");
  const search = el("input");
  search.type = "search";
  search.placeholder = "搜索姓名、岗位或电话";
  search.setAttribute("aria-label", search.placeholder);
  const choices = el("div", "colleague-options");
  picker.append(search, choices);
  picker.hidden = true;
  const toggle = button("全部同事（" + list.length + "）", () => {
    picker.hidden = !picker.hidden;
    toggle.setAttribute("aria-expanded", String(!picker.hidden));
    if (!picker.hidden) search.focus();
  }, "link-button");
  toggle.setAttribute("aria-expanded", "false");
  function choose(person) {
    input.value = person.name;
    input.setCustomValidity("");
    id.value = person.id;
    source.value = sources.find((name) => person.role.includes(name)) || "其他";
    picker.hidden = true;
    toggle.setAttribute("aria-expanded", "false");
    input.focus();
  }
  for (const person of frequentContacts(list)) {
    const chip = button(person.name, () => choose(person), "colleague-chip");
    chip.title = [person.name, person.role, person.phone].filter(Boolean).join(" · ");
    shortcuts.append(chip);
  }
  function showMatches() {
    choices.replaceChildren();
    for (const person of matchingContacts(list, search.value)) {
      const choice = button("", () => choose(person));
      choice.append(el("strong", "", person.name), el("span", "", person.role), el("small", "", person.phone));
      choices.append(choice);
    }
    if (!choices.childElementCount) choices.append(el("p", "", "没有匹配的同事，可直接填写反馈人。"));
  }
  search.oninput = showMatches;
  search.onkeydown = (event) => {
    if (event.key !== "Enter" || event.isComposing) return;
    event.preventDefault();
    if (choices.querySelectorAll("button").length === 1) choices.querySelector("button").click();
  };
  showMatches();
  shortcuts.append(toggle);
  recordFields.append(shortcuts, picker);
}
