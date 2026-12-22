"use strict";

const principleView = { scene: "", query: "" };

function resetPrinciples() {
  principleView.scene = "";
  principleView.query = "";
}

function addPrinciple() {
  lifeEdit({ category: "rule", section: principleView.scene });
}

function principleRow(item) {
  const row = el("article", "principle-row");
  row.setAttribute("aria-label", item.title);
  const edit = button("", () => lifeEdit(item), "principle-text");
  edit.title = "编辑准则";
  edit.setAttribute("aria-label", "编辑准则 · " + item.title);
  if (item.section) edit.append(el("span", "principle-scene", item.section));
  edit.append(el("strong", "", item.title));
  if (item.note) edit.append(el("span", "principle-note", item.note));

  const actions = el("div", "principle-actions");
  const pin = button(item.checked ? "取消置顶" : "置顶", async () => {
    pin.disabled = true;
    try {
      await lifeUpdate(item, { checked: !item.checked });
    } catch (error) {
      pin.disabled = false;
      message($("#notice"), error.message);
    }
  });
  pin.setAttribute("aria-pressed", String(Boolean(item.checked)));
  const journal = button("写进日记", () => {
    openEntry("logs", null, { text: item.title + "\n\n" });
    const text = recordForm.elements.text;
    text.focus();
    text.setSelectionRange(text.value.length, text.value.length);
  });
  actions.append(pin, journal);
  row.append(edit, actions);
  return row;
}

function renderPrinciples() {
  const items = lifeItems("rule");
  const page = el("section", "life-principles");
  results.replaceChildren(page);
  if (!items.length) {
    resetPrinciples();
    page.append(el("p", "", "遇到一件难决定的事时，希望自己怎么做？"));
    return;
  }

  const toolbar = el("div", "principle-filters");
  const label = el("label", "search");
  const search = el("input");
  search.type = "search";
  search.placeholder = "搜索准则、场景或做法";
  search.setAttribute("aria-label", search.placeholder);
  search.autocomplete = "off";
  search.value = principleView.query;
  search.oninput = () => {
    principleView.query = search.value;
    renderList();
  };
  label.append(icon("search"), search);
  toolbar.append(label);

  const scenes = new Set(items.map(item => item.section).filter(Boolean));
  if (!scenes.has(principleView.scene)) principleView.scene = "";
  if (scenes.size) {
    const scene = selectBox("适用场景", [["", "全部场景"], ...scenes], principleView.scene, value => {
      principleView.scene = value;
      renderList();
    });
    toolbar.append(scene);
  }
  const list = el("div", "principle-list");
  page.append(toolbar, list);
  renderList();

  function renderList() {
    const { scene, query } = principleView;
    const found = items.filter(item => (!scene || item.section === scene) && matchesQuery(item, query));
    list.replaceChildren();
    if (!found.length) {
      list.append(el("p", "", "没找到符合条件的准则。"), button("清除筛选", () => {
        resetPrinciples();
        renderPrinciples();
      }, "life-link"));
      return;
    }
    const pinned = found.filter(item => item.checked);
    const others = found.filter(item => !item.checked);
    for (const item of [...pinned, ...others]) list.append(principleRow(item));
  }
}
