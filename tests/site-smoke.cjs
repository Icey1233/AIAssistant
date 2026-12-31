"use strict";

// Run with Playwright and Chrome installed. A disposable preview is started on loopback.
// No accounts, cloud files or existing browser profiles are used.
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const { chromium } = require("playwright");
const port = 48629;
const url = "http://127.0.0.1:" + port;
const click = (page, name) => page.getByRole("button", { name, exact: true }).first().click();
// Simulate an HTTPS Pages subdirectory. Intercept every browser request.
// Only the disposable loopback handler receives the test password proof.
async function checkHosted(browser) {
  const host = "https://portal.test";
  const root = host + "/AIAssistant/";
  const context = await browser.newContext({ serviceWorkers: "block", locale:"zh-CN" });
  context.setDefaultTimeout(6500);
  const errors = [];
  let legacyFunction = true;
  context.on("page", page => page.on("pageerror", e => errors.push(e.message)));
  await context.route("**/*", async route => {
    const req = route.request();
    const dest = new URL(req.url());
    if (dest.origin === host && req.url().startsWith(root)) {
      const relative = dest.pathname.slice("/AIAssistant".length);
      const response = await fetch(url + relative, { redirect:"error" });
      return route.fulfill({ status: response.status, contentType: response.headers.get("content-type") || "text/plain",
        body: Buffer.from(await response.arrayBuffer()) });
    }
    if (dest.hostname.endsWith(".cn-beijing.fcapp.run") && req.method() === "POST") {
      const action = req.postDataJSON()?.action;
      if (legacyFunction && action === "games-list") {
        return route.fulfill({ status:400, headers:{"access-control-allow-origin":host},
          contentType:"application/json", body:"{}" });
      }
      const kind = action?.startsWith("games-") ? "games" : action?.startsWith("skills-") ? "skills" : "account";
      const response = await fetch(url + "/api/" + kind, {
        method:"POST", headers:{ origin:url }, body:req.postData(), redirect:"error",
      });
      return route.fulfill({ status: response.status, headers: { "access-control-allow-origin":host },
        contentType:"application/json", body:await response.text() });
    }
    // Do not load the production OSS SDK or connect to mail.
    return route.abort();
  });
  const owner = await context.newPage();
  await owner.goto(root + "projects/?demo=1&space=personal#checkins");
  await owner.waitForSelector("#login-password");
  assert(!owner.url().includes("demo="));
  assert(!await owner.locator("#try-login").isVisible());
  await owner.fill("#login-password", "demo-skills-2026");
  await owner.click("#login-fields [type=submit]");
  await owner.waitForSelector('html[data-space="personal"][data-section="checkins"]');
  const publicPage = await context.newPage();
  await publicPage.goto(root);
  await publicPage.waitForSelector(".signed-in [data-signout]");
  await publicPage.click(".library");
  await publicPage.waitForSelector("#folders:visible");
  assert(await publicPage.evaluate(() => window.SkillAuth.shared));
  await publicPage.click("a.brand");
  await publicPage.click(".arcade");
  await publicPage.getByRole("heading",{name:"提前返校"}).waitFor();
  await publicPage.waitForSelector('#game-list:not([aria-busy])');
  assert(await publicPage.locator("#catalog-message").isHidden());
  await publicPage.click("#upload-game");
  await publicPage.getByText(/游戏上传服务正在升级/).waitFor();
  assert.equal(await publicPage.locator(".pub-editor").count(), 0);
  legacyFunction = false;
  await publicPage.click("#catalog-message button");
  await publicPage.click("#upload-game");
  await publicPage.waitForSelector(".pub-editor");
  await owner.click(".site-links summary");
  await owner.click("#space-logout");
  await owner.waitForSelector("#login-password");
  await publicPage.waitForSelector(".pub-editor", {state:"detached"});
  await publicPage.click('nav a[href="../skills/"]');
  await publicPage.click("#account");
  await publicPage.fill("#password", "demo-skills-2026");
  await publicPage.click("#login [type=submit]");
  await publicPage.waitForSelector("#folders:visible");
  assert(!await publicPage.evaluate(() => window.SkillAuth.shared));
  await publicPage.click("a.brand");
  await publicPage.click(".work");
  await publicPage.waitForSelector("#login-password");
  assert.deepEqual(errors, []);
  console.log("✓ 模拟 HTTPS 子路径、工作会话共享、退出时关闭上传、独立 Skill 登录不能解锁工作");
  await context.close();
}

async function run() {
  const preview = spawn(process.execPath, [require.resolve("../cloud/site-preview.cjs"), port], { stdio: ["ignore","pipe","inherit"] });
  let browser;
  try {
    await Promise.race([once(preview.stdout, "data"), once(preview,"exit").then(() => { throw Error("无法启动独立预览"); })]);
    browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || "chrome" });
    const errors = [];
    async function user(width) {
      const context = await browser.newContext({ viewport: { width, height: 900 }, locale: "zh-CN" });
      context.setDefaultTimeout(6000);
      context.on("page", page => page.on("pageerror", error => errors.push(error.stack)));
      await context.route("**/*", route => {
        const dest = new URL(route.request().url());
        if (/^https?:$/.test(dest.protocol) && dest.origin !== url) {
          errors.push(dest.origin);
          return route.abort();
        }
        return route.continue();
      });
      return context;
    }
    const owner = await user(1366);
    const p = await owner.newPage();
    const guest = await (await user(390)).newPage();
    await guest.goto(url);
    await guest.click(".library");
    await guest.waitForSelector("#cards .card");
    await guest.click("a.brand");
    await guest.click(".life");
    await guest.waitForSelector("#try-login");
    await guest.keyboard.press("Escape");
    assert(await guest.locator("#account-login").isVisible());
    assert.match(await guest.innerText("#login-destination"), /生活/);
    await guest.goto(url + "/projects/?demo=1#todos");
    await guest.waitForSelector("#try-login");
    assert(!await guest.locator(".modules").isVisible());
    assert.equal(await guest.evaluate(() => document.querySelectorAll(".modules a").length),0);
    console.log("✓ 匿名 Skill、生活登录和旧示例深链接");
    await p.goto(url);
    await p.click(".work");
    await p.click("#try-login");
    await p.click('.modules [href="#overview"]');
    await p.click("#first-create");
    await p.fill("#editor input[name=title]", "海边工作室");
    await p.selectOption("#editor [name=status]", "active");
    await click(p, "保存项目");
    await p.waitForSelector("#editor", {state:"hidden"});
    await p.click('.modules [href="#today"]');
    const input = p.locator(".quick-task input");
    await input.fill("核对海上灯塔材质");
    assert.match(await p.locator(".quick-task select").first().innerText(), /海边工作室/);
    await p.locator(".quick-task select").first().selectOption({ index: 1 });
    await p.locator(".week-date:not([aria-current])").first().click();
    assert.equal(await input.inputValue(), "");
    await p.locator(".week-date[aria-current]").click();
    assert.equal(await input.inputValue(), "核对海上灯塔材质");
    await input.press("Enter");
    await click(p, "接着做");
    await p.fill(".eng-handoff textarea","继续核对灯塔贴图");
    await p.keyboard.press("Escape");
    await p.reload();
    await p.getByText("核对海上灯塔材质", {exact:true}).first().waitFor();
    await p.keyboard.press("Control+k");
    await p.fill("#drawer input","灯塔贴图");
    await p.waitForSelector("#drawer .eng-result");
    await p.fill("#drawer input","工程与资料");
    await p.keyboard.press("ArrowDown");
    await p.keyboard.press("Enter");
    await click(p, "浏览示例");
    await p.fill(".eng-search input", "冷启动");
    await p.press(".eng-search input", "Enter");
    assert.match(await p.locator(".eng-detail code").first().innerText(), /todo.md:24/);
    console.log("✓ 新建项目、跨日草稿、关联待办、接着做、刷新、交接搜索和工程示例");
    await p.click('.modules [href="#todos"]');
    await p.waitForSelector('html[data-section="todos"]');
    await p.selectOption("#space","personal");
    await p.waitForSelector('html[data-space="personal"]');
    await click(p, "添加待办");
    await p.fill('#record-dialog [name="title"]', "晚上买花");
    let confirmed = false;
    p.once("dialog", async dialog => { confirmed = dialog.type() === "confirm"; await dialog.dismiss(); });
    await p.goBack();
    await p.waitForURL(/space=personal#today/);
    assert(confirmed);
    assert.equal(await p.inputValue('#record-dialog [name="title"]'), "晚上买花");
    await click(p, "保存待办");
    await p.waitForSelector("#record-dialog", {state:"hidden"});
    await p.goBack();
    await p.waitForSelector('html[data-space="company"][data-section="todos"]');
    assert(!await p.locator("#records").getByText("晚上买花").count());
    await p.goForward();
    await p.waitForSelector('html[data-space="personal"][data-section="today"]');
    await p.click('#find');
    await p.fill('#drawer input',"晚上买花");
    await p.waitForSelector(".search-results .summary-row");
    await p.keyboard.press("Escape");
    console.log("✓ 编辑时后退保留表单，保存后前进与后退恢复正确空间");
    await p.click("#find");
    await p.fill("#drawer input","灯塔");
    assert.equal(await p.locator(".search-results button").count(),0);
    await p.keyboard.press("Escape");
    await p.click('.modules [href="#checkins"]');
    await p.waitForSelector('[data-section="checkins"]');
    await p.click("#find");
    await p.fill("#drawer input","晚上买花");
    await p.click(".search-results .summary-row");
    await p.waitForSelector("#drawer .row-tools");
    const home = await owner.newPage();
    await home.goto(url);
    await home.click("[data-signout]");
    await p.waitForSelector("#try-login");
    assert(!await p.evaluate(() => document.body.textContent.includes("晚上买花")));
    assert.equal(await p.locator("dialog[open]").count(),1);
    await p.reload();
    await p.waitForSelector("#try-login");
    assert.equal(await p.locator(".modules a").count(),0);
    console.log("✓ 生活搜索隔离、打卡页、跨标签退出后刷新仍锁定");
    await p.close();
    await home.click(".arcade");
    await home.click("#upload-game");
    await home.click("#try-login");
    await home.waitForSelector(".pub-editor");
    await home.setInputFiles(".pub-file input", {
      name:"海边试验.html", mimeType:"text/html",
      buffer:Buffer.from('<!doctype html><meta charset="utf-8"><button onclick="this.textContent=123">开始</button>'),
    });
    await home.fill('textarea[name=description]', "仅供自动化测试");
    await click(home,"本机试玩");
    await home.waitForSelector(".pub-player iframe");
    await home.click(".pub-player .pub-close");
    await click(home,"公开发布");
    await home.waitForSelector(".pub-remove");
    await guest.goto(url+"/games/");
    await click(guest,"在线试玩");
    const player = guest.frameLocator(".pub-player iframe");
    assert.equal(await guest.getAttribute(".pub-player iframe","sandbox"),"allow-scripts");
    assert.equal(await player.locator("body").evaluate(() => self.origin),"null");
    await player.getByRole("button",{name:"开始"}).click();
    await player.getByText("123").waitFor();
    await guest.click(".pub-player .pub-close");
    assert.equal(await guest.locator(".pub-remove:visible").count(),0);
    await click(home,"下架");
    await click(home,"确认下架");
    await home.waitForSelector(".pub-remove",{state:"hidden"});
    await guest.reload();
    await guest.getByRole("heading",{name:"提前返校"}).waitFor();
    assert.equal(await guest.getByText("海边试验").count(),0);
    console.log("✓ 访客登录回跳、上传、隔离试玩、匿名手机浏览和下架");
    await guest.click('[data-filter="web"]');
    const night = guest.getByRole("article", {name:"你别这样"});
    await night.getByRole("button", {name:"下一项"}).click();
    await night.getByText("2 / 4").waitFor();
    await night.locator(".slide img").evaluateAll(images => Promise.all(images.map(img => img.decode())));
    const shiftEntry = guest.context().waitForEvent("page");
    await night.getByRole("link",{name:/在线开玩/}).click();
    const shift = await shiftEntry;
    await shift.waitForURL(url+"/games/ni-bie-zhe-yang/");
    await shift.getByRole("button",{name:"开始值班"}).click({timeout:15000});
    await shift.waitForSelector('body[data-state="playing"] #goal:visible');
    assert.equal(await shift.innerText("#goal"),"五点前逃出去");
    await shift.close();
    console.log("✓ 匿名浏览你别这样、载入四张截图、打开独立页面并开始值班");
    const campus = guest.getByRole("article", {name:"提前返校"});
    await campus.getByRole("button", {name:"下一项"}).click();
    await campus.getByText("2 / 4").waitFor();
    const entry = guest.context().waitForEvent("page");
    await campus.getByRole("link",{name:/在线开玩/}).click();
    const game = await entry;
    await game.waitForURL(url+"/games/early-return/");
    await game.click("#start:enabled");
    await game.locator("#place").getByText("602 宿舍").waitFor();
    await game.reload();
    await game.getByText("继续生存").click();
    await game.waitForSelector("#hud:visible");
    await game.close();
    console.log("✓ 网页游戏筛选、实机截图轮播、匿名打开提前返校、进入 602 和恢复存档");
    assert.deepEqual(errors, []);
    await checkHosted(browser);
  } finally {
    preview.kill();
    await browser?.close();
  }
}
run().catch(e => { console.error(e); process.exitCode = 1; });
