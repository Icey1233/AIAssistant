"use strict";

const presets = [
  "首屏渲染时间 (ms)", "可交互时间 (ms)", "平均帧率 (FPS)", "P95 帧耗时 (ms)", "峰值内存 (MB)",
  "场景加载时间 (ms)", "单帧 GC 分配 (KB)", "Draw Calls (次)", "首包大小 (MB)", "卡顿率 (%)",
];
const columns = ["测试时间", "版本", "设备", "平台", "场景", "备注"];

function perfEntry(kind) {
  return { kind, day: today, updated: Date.now(), projectId: projectSelect.value,
    group: scope.value, projectName: projectSelect.selectedOptions[0].textContent };
}

function metricsForProject() {
  return records.find((r) => r.kind === "metrics" && r.projectId === projectSelect.value && r.group === scope.value);
}

function chooseMetrics() {
  const saved = metricsForProject();
  const selected = saved?.labels || presets.slice(0, 5);
  const custom = [...(saved?.custom || [])];
  const choices = el("div", "metric-options full");
  beginDialog("选择性能指标", "保存指标", async () => {
    const labels = [...choices.querySelectorAll("input:checked")].map((node) => node.value);
    if (!labels.length) throw new Error("请至少选择一个指标。");
    const entry = perfEntry("metrics");
    await persist([{ ...entry, id: "metrics:" + entry.group + ":" + entry.projectId, labels, custom }]);
    renderPerformance();
  });
  function addChoice(name, checked) {
    const label = el("label", "check-field", name);
    const input = el("input");
    input.type = "checkbox";
    input.checked = checked;
    input.value = name;
    label.prepend(input);
    choices.append(label);
  }
  for (const name of [...presets, ...custom]) addChoice(name, selected.includes(name));
  recordFields.append(choices);
  const name = field("metric", "自定义指标", "text");
  name.placeholder = "例如：大厅加载时间";
  const unit = field("unit", "单位", "text");
  unit.placeholder = "例如：ms";
  recordFields.append(button("＋ 添加自定义指标", () => {
    const metric = name.value.trim();
    const suffix = unit.value.trim();
    if (!metric || !suffix || /^[=+@-]/.test(metric)) return message(editorError, "请填写有效的指标名称和单位。");
    const title = metric + " (" + suffix + ")";
    if ([...presets, ...custom].includes(title)) return message(editorError, "该指标已存在。");
    custom.push(title);
    addChoice(title, true);
    name.value = unit.value = "";
    message(editorError);
  }, "full link-button"));
  recordDialog.showModal();
}

function csvLine(fields) {
  return fields.map((value) => '"' + String(value).replaceAll('"', '""') + '"').join(",");
}

function downloadTemplate(labels) {
  const header = csvLine([...columns, ...labels]);
  const file = new Blob(["\ufeff", header, "\r\n"], { type: "text/csv;charset=utf-8" });
  const link = el("a");
  link.download = projectSelect.selectedOptions[0].textContent.replaceAll(" / ", "-") + "-性能模板.csv";
  link.href = URL.createObjectURL(file);
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

function parseCSV(text) {
  const input = text.replace(/^\uFEFF/, "").replaceAll("\r\n", "\n").replaceAll("\r", "\n");
  const rows = [];
  let row = [], value = "", quoted = false, closed = false;
  for (let i = 0; i <= input.length; i++) {
    const ch = input[i] ?? "\n";
    if (quoted) {
      if (ch !== '"') value += ch;
      else if (input[i + 1] === '"') { value += '"'; i++; }
      else { quoted = false; closed = true; }
      continue;
    }
    if (ch === "," || ch === "\n") {
      row.push(value.trim());
      value = "";
      closed = false;
      if (ch === "\n") {
        if (row.some(Boolean)) rows.push(row);
        row = [];
      }
    } else if (ch === '"' && !value && !closed) quoted = true;
    else if (closed || ch === '"') throw new Error("CSV 引号格式错误，请检查第 " + (rows.length + 1) + " 行。");
    else value += ch;
  }
  if (quoted) throw new Error("CSV 内容有未闭合的引号。");
  return rows;
}

function measurement(row, labels, line, original) {
  const [time, version, device, platform, scene, note, ...values] = row;
  const prefix = "第 " + line + " 行：";
  if (row.length !== columns.length + labels.length) throw new Error(prefix + "列数与表头不一致。");
  const date = time.replace("T", " ");
  if (!validDay(date.slice(0, 10)) || !/^\d{4}-\d\d-\d\d ([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(date)) {
    throw new Error(prefix + "测试时间请使用 YYYY-MM-DD HH:mm 或带秒的格式。");
  }
  if (!version) throw new Error(prefix + "必须填写版本。");
  const metrics = {};
  for (const [index, raw] of values.entries()) {
    if (!raw) continue;
    const label = labels[index];
    const number = Number(raw);
    if (!/^-?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(raw) || !Number.isFinite(number) ||
        (presets.includes(label) && number < 0) || (label === "卡顿率 (%)" && number > 100)) {
      throw new Error(prefix + label + " 的数值无效。只填数字，未知留空。");
    }
    metrics[label] = number;
  }
  if (!Object.keys(metrics).length) throw new Error(prefix + "至少填写一项实测值。");
  return { ...(original || perfEntry("sample")), updated: Date.now(), id: original?.id || crypto.randomUUID(), time: date.length === 16 ? date + ":00" : date,
    day: date.slice(0, 10), version, device, platform, scene, note, metrics };
}

function sampleKey(item) {
  return JSON.stringify([item.projectId, item.group, item.time, item.version, item.device,
    item.platform, item.scene, item.note, Object.entries(item.metrics).sort(([a], [b]) => a.localeCompare(b))]);
}

function sampleTable(items, labels, editable = false) {
  const scroll = el("div", "scroll-table");
  const table = el("table");
  const head = table.createTHead().insertRow();
  for (const name of [...columns.slice(0, 5), ...labels, "备注"]) head.append(el("th", "", name));
  if (editable) head.prepend(el("th", "", "项目 / 更正"));
  const body = table.createTBody();
  for (const item of items) {
    const row = body.insertRow();
    if (editable) row.insertCell().append(button(projectLabel(item) + " · 详情", () => preview(item), "link-button"));
    for (const value of [item.time, item.version, item.device, item.platform, item.scene, ...labels.map((key) => item.metrics[key]), item.note]) {
      row.append(el("td", "", value === "" || value == null ? "—" : String(value)));
    }
  }
  scroll.append(table);
  return scroll;
}

async function previewCSV(file, labels, note) {
  try {
    const rows = parseCSV(await file.text());
    const header = rows.shift() || [];
    const expected = [...columns, ...labels];
    if (expected.length !== header.length || header.some((name, index) => name !== expected[index])) {
      throw new Error("表头和当前项目的指标不一致，请确认项目、单位和列顺序，或重新下载模板。");
    }
    if (!rows.length) throw new Error("模板只有表头，请先填写数据。");
    const seen = new Set(records.filter((r) => r.kind === "sample").map(sampleKey));
    const samples = [];
    const errors = [];
    rows.forEach((row, index) => {
      try {
        const item = measurement(row, labels, index + 2);
        const key = sampleKey(item);
        if (!seen.has(key)) samples.push(item);
        seen.add(key);
      } catch (error) {
        errors.push(error.message);
      }
    });
    if (errors.length) throw new Error(errors.slice(0, 5).join("  ") + " 请修正后再导入，尚未写入数据。");
    if (!samples.length) throw new Error("全部 " + rows.length + " 行都是重复测量，本次无需导入。");
    beginDialog("预览性能数据", "确认导入", async () => {
      await persist(samples);
      resetFilters();
      renderPerformance();
    });
    recordFields.append(el("p", "full", samples[0].projectName + " · 将新增 " + samples.length + " 条，跳过 " + (rows.length - samples.length) + " 条重复数据。"));
    const preview = sampleTable(samples, labels);
    preview.classList.add("full");
    recordFields.append(preview);
    recordDialog.showModal();
  } catch (error) {
    message(note, error.message);
  }
}

function renderPerformance() {
  const host = detailProject ? $("#detail-performance") : results;
  host.replaceChildren();
  if (!projectSelect.value) {
    const card = el("div", "paper no-records");
    card.append(el("h2", "", "先选择或新建一个项目"), button("新建项目", createProjectHere, "primary"));
    host.append(card);
    return;
  }
  const labels = metricsForProject()?.labels || presets.slice(0, 5);
  const panel = el("section", "paper performance");
  const h = el("div", "dialog-heading");
  h.append(el("h2", "", detailProject ? "性能数据" : projectSelect.selectedOptions[0].textContent), button("选择指标", chooseMetrics, "link-button"));
  const tags = el("div", "metrics");
  for (const label of labels) tags.append(el("span", "", label));
  const actions = el("div", "report-buttons");
  const note = el("p");
  const input = el("input");
  input.type = "file";
  input.accept = ".csv,text/csv";
  input.hidden = true;
  input.onchange = () => {
    const file = input.files[0];
    input.value = "";
    if (file) previewCSV(file, labels, note);
  };
  actions.append(button("下载 CSV 模板", () => downloadTemplate(labels), "primary"),
    button("AI 填表提示词", () => showPrompt("AI 填表提示词",
      "请从我提供的性能日志或截图中提取数据，按附件中的 CSV 模板填写。保留列名、单位和顺序，每行代表一次测量。测试时间采用 YYYY-MM-DD HH:mm:ss，版本保留原文。设备、平台、场景和备注按来源填写。按表头换算单位，指标列仅填数字，百分数用 0 到 100。未知留空，不得推测。缺时间或版本的记录另列出来向我确认。输出 UTF-8 CSV 文件，含逗号、双引号或换行的单元格按 CSV 规范转义。\n\n" + csvLine([...columns, ...labels]))),
    button("导入 CSV", () => input.click()));
  panel.append(h, tags, el("p", "", "每行一次测试，时间与版本必填。指标只填数值，缺测留空。"), actions, input, note);
  const query = $("#record-search").value.trim().toLowerCase();
  const ids = detailProject ? detailIds() : new Set([projectSelect.value]);
  const rows = records.filter((r) => r.kind === "sample" && ids.has(r.projectId) && r.group === scope.value)
    .filter((r) => (!$("#from").value || r.day >= $("#from").value) && (!$("#to").value || r.day <= $("#to").value))
    .filter((r) => [r.version, r.device, r.scene, r.platform, r.note].join(" ").toLowerCase().includes(query))
    .sort((a, b) => b.time.localeCompare(a.time));
  const history = el("section", "paper performance");
  history.append(el("h2", "", "测试记录 · " + rows.length));
  if (rows.length) {
    const metrics = [...new Set(rows.flatMap((r) => Object.keys(r.metrics)))];
    history.append(performanceAnalysis(rows, metrics), sampleTable(rows, metrics, true));
  } else history.append(el("p", "", "暂无匹配的测试记录。导入后可按日期、版本、设备和场景查找。"));
  host.append(panel, history);
  if (detailProject) $("#sample-count").textContent = rows.length;
}

function correctSample(item) {
  const labels = Object.keys(item.metrics);
  const names = ["time", "version", "device", "platform", "scene", "note"];
  beginDialog("更正测量数据", "保存", async (data) => {
    const values = [...names.map((key) => data[key]), ...labels.map((_, i) => data["m" + i])];
    const fixed = { ...measurement(values, labels, 1, item), tags: data.tags };
    if (records.some((r) => r.kind === "sample" && r.id !== item.id && sampleKey(r) === sampleKey(fixed))) {
      throw new Error("已存在相同的测试记录。");
    }
    await persist([fixed]);
    refreshView();
  });
  names.forEach((key, i) => field(key, columns[i], "text", item[key], i < 2));
  labels.forEach((label, i) => { field("m" + i, label, "number", item.metrics[label]).step = "any"; });
  tagField(item);
  recordDialog.showModal();
}

function performanceAnalysis(rows, labels) {
  const tools = el("div", "row-tools");
  const chart = el("div", "stack");
  const panel = box("版本趋势 · 同条件均值", tools, chart);
  const groups = new Map();
  for (const row of rows) {
    const key = JSON.stringify([row.projectId, row.platform, row.device, row.scene]);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }
  const choices = [...groups.entries()].map(([key, [r]]) =>
    [key, [projectLabel(r), r.platform, r.device, r.scene].map((s) => s || "未填").join(" / ")]);
  const group = selectBox("测试条件", choices, "", updateMetrics);
  const metric = selectBox("对比指标", labels, "", () => {
    direction.value = metric.value.includes("FPS") ? "up" : "down";
    draw();
  });
  const direction = selectBox("指标方向", [["down", "越低越好"], ["up", "越高越好"]], "down", draw);
  const baseline = selectBox("对比基准", [], "", draw);
  const threshold = el("input");
  threshold.type = "number";
  threshold.min = 0;
  threshold.value = 10;
  threshold.setAttribute("aria-label", "退化阈值百分比");
  threshold.oninput = draw;
  tools.append(group, metric, baseline, direction, el("small", "", "退化提醒 (%)"), threshold);
  function updateMetrics() {
    options(metric, [...new Set(groups.get(group.value).flatMap((r) => Object.keys(r.metrics)))], metric.value);
    direction.value = metric.value.includes("FPS") ? "up" : "down";
    draw();
  }
  function draw() {
    const key = metric.value;
    const byVersion = new Map();
    for (const r of [...groups.get(group.value)].reverse()) {
      if (!Number.isFinite(r.metrics[key])) continue;
      if (!byVersion.has(r.version)) byVersion.set(r.version, []);
      byVersion.get(r.version).push(r.metrics[key]);
    }
    const points = [...byVersion.entries()].map(([version, values]) =>
      ({ version, value: values.reduce((sum, v) => sum + v, 0) / values.length, count: values.length }));
    options(baseline, [["", "与上一版本比较"], ...points.map((p) => [p.version, "对比 " + p.version])], baseline.value);
    const maximum = Math.max(...points.map((p) => Math.abs(p.value)), 1);
    const lines = [group.selectedOptions[0].textContent, key + " · " + direction.selectedOptions[0].textContent, baseline.selectedOptions[0].textContent];
    chart.replaceChildren();
    for (const [i, point] of points.entries()) {
      const previous = baseline.value ? points.find((p) => p.version === baseline.value)?.value : points[i - 1]?.value;
      const delta = previous ? (point.value - previous) * 100 / Math.abs(previous) : null;
      const bad = delta !== null && (direction.value === "up" ? -delta : delta) >= Math.max(0, Number(threshold.value)) && delta !== 0;
      const bar = el("progress");
      bar.max = maximum;
      bar.value = Math.abs(point.value);
      const label = point.version + " · " + Number(point.value.toFixed(3)) + "（" + point.count + " 次）" +
        (delta === null ? "" : "　" + (delta > 0 ? "+" : "") + delta.toFixed(1) + "%") + (bad ? "　⚠ 性能退化" : "");
      lines.push(label);
      chart.append(el("small", bad ? "overdue" : "", label), bar);
    }
    chart.append(button("导出性能报告", () => downloadFile(new Blob([lines.join("\n")], { type: "text/plain" }),
      "性能对比-" + today + ".txt"), "link-button"));
  }
  updateMetrics();
  return panel;
}
