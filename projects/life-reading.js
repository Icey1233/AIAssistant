"use strict";

function bookStatus(item) {
  if (item.checked) return "已读";
  return item.reading ? "在读" : "想读";
}

function bookFields(item) {
  const status = field("bookStatus", "阅读状态", ["想读", "在读", "已读"], bookStatus(item), false, true);
  const page = field("bookPage", "读到第几页", "number", item.bookPage || "");
  page.min = "0";
  page.inputMode = "numeric";
  page.oninput = () => {
    if (page.valueAsNumber > 0 && status.value === "想读") status.value = "在读";
  };
  const total = field("bookPages", "总页数", "number", item.bookPages || "");
  total.min = "1";
  total.inputMode = "numeric";
  total.placeholder = "选填";
  field("note", "读书笔记", "textarea", item.note, false, true).rows = 5;
  return page;
}

function bookFieldsToValues(data) {
  const checked = data.bookStatus === "已读";
  const bookPages = Number(data.bookPages);
  const page = Number(data.bookPage);
  if (bookPages && page > bookPages) throw new Error("阅读页码不能超过总页数。");
  return {
    ...data, checked, reading: data.bookStatus === "在读",
    bookPages, bookPage: checked && bookPages ? bookPages : page,
  };
}

function bookProgress(item) {
  requireLifeSpace();
  beginDialog(item.title, "保存", (data) => lifeUpdate(item, bookFieldsToValues(data)));
  const page = bookFields(item);
  recordDialog.showModal();
  if (item.checked) recordFields.querySelector("textarea").focus();
  else page.select();
}

function readingRow(item) {
  const row = el("article", "reading-row");
  const status = bookStatus(item);
  row.dataset.status = status;
  const edit = button("", () => lifeEdit(item), "reading-title");
  edit.setAttribute("aria-label", "编辑书籍 " + item.title);
  const cover = el("span", "reading-cover");
  cover.setAttribute("aria-hidden", "true");
  const colors = ["#375f51", "#814c39", "#34546a", "#845d2c", "#5f4b61"];
  cover.style.backgroundColor = colors[item.title.trim().codePointAt(0) % colors.length];
  const info = el("span", "reading-info");
  info.append(el("strong", "", item.title));
  const meta = [status, item.author, item.section].filter(Boolean);
  if (item.bookPage || item.bookPages) {
    meta.push(item.bookPages ? (item.bookPage || 0) + " / " + item.bookPages + " 页" : "第 " + item.bookPage + " 页");
  }
  info.append(el("small", "", meta.join(" · ")));
  if (item.reading && !item.checked && item.bookPages) {
    const progress = el("progress");
    progress.max = item.bookPages;
    progress.value = item.bookPage || 0;
    progress.setAttribute("aria-label", "阅读进度");
    info.append(progress);
  }
  if (item.note) info.append(el("span", "reading-note", item.note));
  edit.append(cover, info);
  row.append(edit);
  const actions = el("div", "reading-actions");
  if (status === "在读") actions.append(button("记进度", () => bookProgress(item), "reading-action"));
  if (item.checked) {
    actions.append(button("读书笔记", () => bookProgress(item), "life-link"));
  } else {
    const start = status === "想读";
    const change = button(start ? "开始读" : "读完了", async () => {
      change.disabled = true;
      try {
        const patch = { reading: start, checked: !start };
        if (!start && item.bookPages) patch.bookPage = item.bookPages;
        await lifeUpdate(item, patch);
      } catch (error) {
        change.disabled = false;
        message($("#notice"), error.message);
      }
    }, start ? "reading-action" : "life-link");
    actions.append(change);
  }
  row.append(actions);
  return row;
}

function renderShelf() {
  const books = lifeItems("book");
  const order = ["在读", "想读", "已读"];
  books.sort((a, b) => order.indexOf(bookStatus(a)) - order.indexOf(bookStatus(b)) || b.updated - a.updated);
  const root = el("section", "reading-shelf");
  const toolbar = el("div", "reading-toolbar");
  const tabs = el("div", "reading-tabs");
  const searchBox = el("label", "search");
  const search = el("input");
  search.type = "search";
  search.autocomplete = "off";
  search.placeholder = "搜书名、作者、分组或笔记";
  search.setAttribute("aria-label", search.placeholder);
  search.value = results.querySelector(".reading-shelf input")?.value || "";
  searchBox.append(icon("search"), search);
  const list = el("div", "reading-list");
  let filter = results.querySelector(".reading-tabs [aria-pressed=true]")?.dataset.status || "全部";
  for (const label of ["全部", ...order]) {
    const tab = button(label, () => {
      filter = label;
      update();
    });
    tab.dataset.status = label;
    tabs.append(tab);
  }
  function update() {
    const keywords = search.value.toLowerCase().split(/\s+/).filter(Boolean);
    const matches = books.filter(item => {
      const text = [item.title, item.author, item.section, item.note].join(" ").toLowerCase();
      return keywords.every(word => text.includes(word));
    });
    for (const tab of tabs.children) {
      const status = tab.dataset.status;
      const count = status === "全部" ? matches.length : matches.filter(book => bookStatus(book) === status).length;
      tab.setAttribute("aria-pressed", String(status === filter));
      tab.replaceChildren(status, el("span", "", count));
    }
    const shown = matches.filter(book => filter === "全部" || bookStatus(book) === filter);
    list.replaceChildren(...shown.map(readingRow));
    if (!shown.length) {
      const empty = el("div", "reading-empty");
      if (!books.length) empty.append(el("p", "", "添加一本想读的书，只填书名就能收藏。"));
      else {
        empty.append(el("p", "", keywords.length ? "没找到匹配的书。" : "这里暂时没有书。"));
        empty.append(button("查看全部书籍", () => {
          filter = "全部";
          search.value = "";
          update();
        }, "life-link"));
      }
      list.append(empty);
    }
  }
  search.oninput = update;
  toolbar.append(tabs, searchBox);
  root.append(toolbar, list);
  results.replaceChildren(root);
  update();
}
