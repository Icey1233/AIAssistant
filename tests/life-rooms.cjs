"use strict";

// Run with Playwright and Chrome installed. A new profile and loopback preview
// exercise real IndexedDB, including reload, with synthetic records only.
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const { chromium } = require("playwright");
const port = 48631;
const origin = "http://127.0.0.1:" + port;
const action = (scope, name) => scope.getByRole("button", { name, exact: true }).click();
const form = page => page.locator("#record-dialog");

async function save(page, title) {
  if (title) await form(page).locator("[name=title]").fill(title);
  await form(page).locator("[type=submit]").click();
  await form(page).waitFor({ state: "hidden" });
}

async function open(page, section) {
  const url = origin + "/projects/?space=personal#" + section;
  if (page.url() === url) await page.reload();
  else await page.goto(url);
  await page.waitForSelector("html[data-section=" + section + "]");
}

async function room(page, name) {
  await open(page, "rooms");
  const back = page.getByRole("button", { name: "全部房间", exact: true });
  if (await back.isVisible()) await back.click();
  await page.locator(".room-enter").filter({ hasText: name }).click();
}

async function checkRooms(page) {
  for (const name of ["厨房", "卫生间"]) {
    await open(page, "rooms");
    await action(page, "添加房间");
    await save(page, name);
  }
  await room(page, "厨房");
  await action(page, "添加家务");
  await form(page).locator("[name=cycle]").selectOption("每周");
  await save(page, "擦冰箱");
  await page.locator(".chore-row .life-name").filter({ hasText: "擦冰箱" }).click();
  await save(page, "擦冰箱外壳");
  await action(page, "添加物资");
  await form(page).locator("[name=stockType]").selectOption("consumable");
  await save(page, "垃圾袋");
  await room(page, "卫生间");
  await action(page, "添加物资");
  await form(page).locator("[name=title]").fill("垃圾袋");
  await action(form(page), "关联现有物资");
  await form(page).waitFor({ state: "hidden" });
  const status = page.getByLabel("物资状态 · 垃圾袋", { exact: true });
  await status.selectOption("low");
  await page.waitForFunction(() => lifeItems("buy").some(x => x.title === "垃圾袋" && !x.checked));
  await room(page, "厨房");
  assert.equal(await status.inputValue(), "low");
  await status.selectOption("empty");
  await page.waitForFunction(() => lifeItems("stock").some(x => x.title === "垃圾袋" && x.stockState === "empty"));
  await action(page, "编辑房间");
  await save(page, "新厨房");
  await open(page, "pantry");
  assert.deepEqual(await page.evaluate(() => lifeRoomNames(lifeItems("chore").find(x => x.title === "擦冰箱外壳"))), ["新厨房"]);
  assert.deepEqual(await page.evaluate(() => {
    const rows = lifeItems("stock").filter(x => x.title === "垃圾袋");
    const purchases = lifeItems("buy").filter(x => x.stockId === rows[0].id && !x.checked);
    return [rows.length, lifeRoomNames(rows[0]).sort(), purchases.length, lifeRoomNames(purchases[0]).sort()];
  }), [1, ["卫生间", "新厨房"], 1, ["卫生间", "新厨房"]]);
  await page.locator(".stock-tab").filter({ hasText: "待买" }).click();
  await page.getByLabel("已买 垃圾袋", { exact: true }).check();
  await page.waitForFunction(() => lifeItems("stock").some(x => x.title === "垃圾袋" && x.stockState === "ready"));
  await room(page, "卫生间");
  assert.equal(await status.inputValue(), "ready");
  console.log("✓ 房间改名、网页新增和编辑家务、同名关联、跨房间低量和用完、待买去重、勾选补货和刷新");
}

async function checkSupplies(page) {
  await room(page, "新厨房");
  await action(page, "添加心愿");
  await save(page, "小烤箱");
  await page.locator(".stock-info").filter({ hasText: "小烤箱" }).click();
  await save(page, "烤箱");
  for (const name of ["新厨房", "卫生间"]) {
    await room(page, name);
    await action(page, "添加物资");
    await form(page).locator("[name=title]").fill("垃圾桶");
    if (name === "卫生间") await action(form(page), "单独添加一份");
    await form(page).locator("[name=stockType]").selectOption("durable");
    await form(page).locator("[name=stockState]").selectOption(name === "新厨房" ? "empty" : "ready");
    await save(page);
  }
  await page.evaluate(async () => {
    const bag = lifeItems("stock").find(x => x.title === "垃圾袋");
    const linked = id => lifeItems("buy").filter(x => x.stockId === id);
    const pending = id => linked(id).filter(x => !x.checked);
    const stock = id => lifeItems("stock").find(x => x.id === id);
    await lifeBuy(bag);
    await lifeBuy(bag);
    if (pending(bag.id).length !== 1 || linked(bag.id).length !== 2 || stock(bag.id).stockState !== "ready") {
      throw Error("提前采购应保留已有状态和上一次购买记录");
    }
    await lifeUpdate(bag, { stockState: "low" });
    if (pending(bag.id).length !== 1) throw Error("自动补货与手动采购重复");
    let staleRejected = false;
    try { await lifeUpdate(bag, { title: "不应覆盖" }); } catch { staleRejected = true; }
    if (!staleRejected || stock(bag.id).title !== "垃圾袋") throw Error("过期编辑覆盖了新状态");
    const wish = lifeItems("stock").find(x => x.title === "烤箱");
    if (!wish?.wish || pending(wish.id).length) throw Error("未来添置不应自动进入待买");
    await lifeBuy(wish);
    await lifeUpdate(pending(wish.id)[0], { checked: true });
    if (stock(wish.id).wish || stock(wish.id).stockState !== "ready") throw Error("未来添置买到后未转为已有");
    await lifeUpdate(linked(wish.id)[0], { checked: false });
    if (!stock(wish.id).wish) throw Error("撤销买到时未恢复心愿");
    const bins = lifeItems("stock").filter(x => x.title === "垃圾桶");
    const bin = bins.find(x => x.area === "新厨房"), other = bins.find(x => x.area === "卫生间");
    if (bins.length !== 2 || pending(bin.id).length !== 1 || pending(other.id).length) throw Error("同名独立物资的状态不应联动");
  });
  console.log("✓ 提前采购、购买历史、陈旧写入保护、未来添置、同名独立物资");
}

async function checkChores(page) {
  await page.evaluate(async () => {
    const monday = lifeWeek(today).monday;
    const sunday = addDays(monday, -1);
    const early = addDays(sunday, -4);
    const base = { category: "chore", area: "新厨房", areas: ["新厨房"] };
    const chore = { ...newLifeRecord({ ...base, title: "清洗微波炉", cycle: "周末" }), day: addDays(early, -30) };
    await persist([chore]);
    const live = () => lifeItems("chore").find(x => x.id === chore.id);
    await lifeToggle(chore, early, true);
    if (lifeMarked(live(), sunday) !== early || lifeMarked(live(), monday)) throw Error("提前完成应只计当周");
    const report = day => checkinDay(day, checkinHistory(), "23:59", [live()]);
    if (report(early).done.length !== 1 || report(sunday).missed.length) throw Error("提前完成与打卡统计不一致");
    if (roomChoreSet([live()], sunday).weekly.length !== 1) throw Error("已完成家务应保留在当周记录中");
    await toggleChoreSkip(live(), today);
    const weekend = addDays(monday, 6);
    if (!choreSkipped(live(), weekend) || lifeDue(live(), weekend) || lifeMarked(live(), weekend) ||
      live().marks.join() !== early || choreSkipped(live(), addDays(weekend, 7))) throw Error("跳过不应重写完成时间或跨周");
    await toggleChoreSkip(live(), today);
    if (choreSkipped(live(), weekend) || !lifeDue(live(), weekend)) throw Error("撤销跳过没有恢复周末任务");
    const daily = await lifeUpdate({ ...base, title: "擦台面", cycle: "每日" });
    const sets = roomChoreSet([daily, live()], today);
    if (sets.daily[0]?.id !== daily.id || sets.weekly[0]?.id !== chore.id) throw Error("每日和本周分组错误");
    await toggleChoreSkip(daily, today);
    const current = lifeItems("chore").find(x => x.id === daily.id);
    const result = checkinDay(today, null, "23:59", [current]);
    if (result.done.length || result.missed.length || result.open.length || !lifeDue(current, addDays(today, 1))) {
      throw Error("日任务跳过不应计为完成、漏打或影响次日");
    }
    const monthly = { ...base, cycle: "每月", rolling: true, day: "2024-01-01", marks: ["2024-01-31"] };
    if (lifeDue(monthly, "2024-02-28") || !lifeDue(monthly, "2024-02-29")) throw Error("月末滚动维护应适配闰年");
    const fixed = { ...monthly, rolling: false, marks: ["2025-01-31"] };
    if (lifeMarked(fixed, "2025-01-04") !== "2025-01-31" || lifeMarked(fixed, "2025-02-01") ||
        roomChoreMarked(fixed, "2025-01-30")) throw Error("旧月末勾选不能自动移至次月");
    const earlyFixed = { ...fixed, marks: [...fixed.marks, "2025-01-30"], earlyMarks: ["2025-01-30"] };
    if (lifeMarked(earlyFixed, "2025-02-01") !== "2025-01-30" || lifeMarked(earlyFixed, "2025-01-04") !== "2025-01-31" ||
        !choreSkipped({ ...fixed, skips: ["2025-01-30"] }, "2025-02-01")) throw Error("跨月提前打卡或跳过未归入新周期");
  });
  console.log("✓ 每日与每周分组、提前完成、跨周、跳过与恢复、打卡统计、跨月和闰年");
}

async function checkCleaning(page) {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, "cleaning");
  const group = name => page.locator(".clean-room").filter({ has: page.locator("summary strong", { hasText: name }) });
  const kitchen = group("新厨房"), bathroom = group("卫生间");
  // This week's state changes already inspected the shared item. The current
  // order is still pending, so even undoing a check should not show it twice.
  assert.equal(await page.evaluate(() => {
    const bag = lifeItems("stock").find(x => x.title === "垃圾袋");
    return inspectionDay(bag) === today && !needsInspection(bag);
  }), true);
  await page.evaluate(async () => {
    await persist([newLifeRecord({category: "stock", area: "卫生间", areas: ["卫生间","新厨房"],
      title: "抹布", stockType: "consumable", inspectCycle: "weekly"}, "shared-cleaning")]);
    refreshView();
  });
  await kitchen.locator("summary").click();
  await kitchen.getByLabel("完成 擦冰箱外壳", { exact: true }).check();
  await kitchen.getByLabel("取消完成 擦冰箱外壳", { exact: true }).waitFor();
  assert.deepEqual(await kitchen.locator(".stock-info strong").allTextContents(), ["抹布"]);
  await action(kitchen, "确认本房间消耗品已检查");
  await bathroom.locator("summary").getByText(/本周已检查/).waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  assert.deepEqual(await page.evaluate(() => lifeItems("stock").filter(x => x.inspections?.length).map(x => x.title).sort()), ["垃圾袋","抹布"].sort());
  await bathroom.locator("summary").click();
  await action(bathroom, "调整检查记录");
  await form(page).getByLabel("抹布").uncheck();
  await save(page);
  await kitchen.locator("summary").getByText(/待查/).waitFor();
  await action(kitchen, "查看房间");
  assert(await page.getByLabel("取消完成 擦冰箱外壳", { exact: true }).isChecked());
  await action(page, "编辑房间");
  await action(form(page), "移入回收站");
  await form(page).getByRole("alert").filter({ hasText: /关联/ }).waitFor();
  await page.keyboard.press("Escape");
  await action(page, "全部房间");
  await action(page, "添加房间");
  await form(page).locator("[name=position]").selectOption("0");
  await save(page, "空房");
  assert.equal(await page.locator(".room-enter").first().getAttribute("aria-label"), "进入空房");
  await action(page, "编辑房间 空房");
  await action(form(page), "移入回收站");
  await action(page.locator("#confirm"), "移入回收站");
  await form(page).waitFor({ state: "hidden" });
  await open(page, "trash");
  await action(page, "恢复");
  await page.waitForFunction(() => lifeItems("room").some(x => x.title === "空房"));
  console.log("✓ 手机端清洁打卡、共用消耗品检查及撤销、非空房间保护、排序和回收站恢复");
}


async function checkHomeAndBackup(page) {
  await open(page, "today");
  const capture = page.locator(".life-capture");
  await capture.getByLabel("记录类型").selectOption("buy");
  await capture.getByLabel("快速记录内容").fill("牙膏");
  await action(capture, "记下");
  await page.waitForFunction(() => lifeItems("buy").some(x => x.stockId === "shared-paste"));
  await action(page, "物资补货");
  const quick = page.locator("#drawer");
  await quick.getByPlaceholder("输入物资或房间名").fill("牙膏");
  await quick.getByLabel("物资状态 · 牙膏").selectOption("low");
  await quick.waitFor({state:"hidden"});
  await page.waitForFunction(() => lifeItems("stock").find(x => x.id === "shared-paste").stockState === "low");
  await page.reload();
  await page.waitForSelector("html[data-section=today]");
  const queued = await page.evaluate(() => lifeItems("buy").filter(r => r.title === "牙膏" && !r.checked));
  assert.equal(queued.length, 1);
  // The homepage shows the first three pending purchases. Complete one
  // directly there and verify a subsequent row takes its place.
  await page.getByLabel("完成 垃圾袋", {exact: true}).check();
  await page.waitForFunction(() => lifeItems("stock").find(x => x.title === "垃圾袋").stockState === "ready");
  await page.getByLabel("完成 牙膏", {exact: true}).check();
  await page.waitForFunction(() => lifeItems("stock").find(x => x.id === "shared-paste").stockState === "ready");
  const ok = await page.evaluate(async () => {
    // No external network or actual account. Exercise the same snapshot path with no attachments.
    const files = new Map();
    const local = await localSnapshot(files);
    const result = await mergeSnapshots([local, JSON.parse(JSON.stringify(local))]);
    const restored = await cloudFiles(null, result.records, files);
    return restored.length === local.records.length && restored.find(x => x.id === "shared-paste").areas.length === 2
      && restored.some(x => x.category === "room") && restored.some(x => x.title === "牙膏" && x.checked && x.stockId === "shared-paste");
  });
  assert(ok);
  console.log("✓ 首页快捷记录和补货、关联待买勾选、离线快照合并解码");
}

async function run() {
  const preview = spawn(process.execPath, [require.resolve("../cloud/site-preview.cjs"), port], { stdio: ["ignore", "pipe", "inherit"] });
  let browser;
  try {
    await Promise.race([once(preview.stdout, "data"), once(preview, "exit").then(() => { throw Error("无法启动独立预览"); })]);
    browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || "chrome" });
    const page = await browser.newPage({ locale: "zh-CN", serviceWorkers: "block" });
    const errors = [];
    page.setDefaultTimeout(6500);
    page.on("pageerror", e => errors.push(e.stack));
    await page.route("**/*", route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    await page.goto(origin + "/projects/?space=personal#pantry");
    await page.click("#try-login");
    await page.waitForSelector("html[data-section=pantry]");
    const original = await page.evaluate(async () => {
      const legacy = [
        newLifeRecord({ category: "stock", area: "阳台", section: "园艺", title: "铲子", place: "木架", checked: true }, "old-stock"),
        newLifeRecord({ category: "buy", title: "铲子", stockId: "old-stock", checked: true }, "old-buy"),
        newLifeRecord({ category: "chore", title: "整理花盆", section: "阳台", cycle: "周末", marks: [addDays(today, -8)] }, "old-chore")
      ];
      await persist(legacy);
      return legacy;
    });
    await checkRooms(page);
    await checkSupplies(page);
    await checkChores(page);
    await checkCleaning(page);
    await page.evaluate(() => persist([newLifeRecord({
      category: "stock", title: "牙膏", area: "卫生间", areas: ["卫生间", "新厨房"],
      stockType: "consumable", stockState: "ready"
    }, "shared-paste")]));
    await checkHomeAndBackup(page);
    const restored = await page.evaluate(async () => decodeRecords(await exportRecords()));
    for (const row of original) {
      assert.deepEqual(restored.find(x => x.id === row.id), row);
      assert(!restored.some(x => x.revisionOf === row.id));
    }
    assert.deepEqual(errors, []);
    console.log("✓ 手机宽度、导出解码、原有单房间物品与家务记录未被改写");
  } finally {
    await browser?.close();
    preview.kill();
  }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
