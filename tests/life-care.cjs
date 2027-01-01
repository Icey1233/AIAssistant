"use strict";
// Use a disposable local profile. Verify both the editor and the saved record.
const assert = require("node:assert/strict");
const {spawn} = require("node:child_process");
const {once} = require("node:events");
const {chromium} = require("playwright");
const port = 48678, origin = "http://127.0.0.1:" + port;
async function run() {
  const server = spawn(process.execPath, [require.resolve("../cloud/site-preview.cjs"), port], {stdio:["ignore","pipe","inherit"]});
  let browser;
  try {
    await Promise.race([once(server.stdout,"data"), once(server,"exit").then(()=>{throw Error("preview unavailable")})]);
    browser = await chromium.launch({channel:process.env.PLAYWRIGHT_CHANNEL || "chrome"});
    const page = await browser.newPage({locale:"zh-CN",viewport:{width:390,height:844},serviceWorkers:"block"});
    const errors = [];
    page.setDefaultTimeout(5000);
    page.on("pageerror", e=>errors.push(e.message));
    await page.route("**/*", r => new URL(r.request().url()).origin === origin ? r.continue() : r.abort());
    const field = name=>page.getByLabel(name,{exact:true});
    const button = name=>page.getByRole("button",{name,exact:true});
    const form = page.locator("#record-dialog");
    const save = async()=>{
      await form.getByRole("button",{name:"保存",exact:true}).click();
      await form.waitFor({state:"hidden"});
    };
    await page.goto(origin+"/projects/?space=personal#rooms");
    await page.click("#try-login");
    await page.waitForSelector("html[data-section=rooms]");
    await page.evaluate(async()=>{
      const stock=(title,area,stockState)=>newLifeRecord({title,area,category:"stock",stockType:"consumable",stockState});
      await persist([stock("织物清洗剂","洗衣区"),stock("擦拭纸","储物间","ready"),stock("净水滤芯","洗衣区","ready")]);
      refreshView();
    });
    await button("进入洗衣区").click();
    await button("添加本周大扫除").click();
    await field("名称").fill("清洗织物");
    await form.locator(".care-picker summary").click();
    await form.getByLabel("织物清洗剂 · 洗衣区",{exact:true}).check();
    await field("搜索全屋物资").fill("擦拭纸");
    await form.getByLabel("擦拭纸 · 储物间",{exact:true}).check();
    await save();
    assert.equal(await page.locator(".care-preflight").count(),1);
    assert.match(await page.locator(".care-preflight").innerText(),/待确认 1/);
    await page.evaluate(async()=>{
      const task=lifeItems("chore")[0];
      if(task.requiredStockIds.length !== 2 || lifeItems("buy").length) throw Error("只关联所选物资，不应生成待买");
      await lifeUpdate(lifeItems("stock").find(s=>s.title==="织物清洗剂"),{stockState:"empty"});
    });
    assert.match(await page.locator(".care-preflight").innerText(),/清洗织物.*织物清洗剂.*已在待买/);
    await button("清洗织物 · 所需物资").click();
    assert.equal(await page.locator("#drawer .stock-row").count(),2);
    await page.keyboard.press("Escape");
    await field("完成 清洗织物").check();
    await page.locator(".care-preflight").waitFor({state:"hidden"});
    await button("添加家务").click();
    await field("名称").fill("检查滤芯");
    await field("关联维护物资").selectOption({label:"净水滤芯 · 洗衣区"});
    await field("到期先检查，确认更换后再计时").check();
    assert.equal(await form.locator("select[name=cycle]").inputValue(),"每季度");
    await form.locator("select[name=cycle]").selectOption("每半年");
    await save();
    await page.reload();
    await button("进入洗衣区").click();
    const snapshot = await page.evaluate(async()=>{
      const rows=decodeRecords(await exportRecords());
      const task=rows.find(t=>t.title==="检查滤芯");
      const supply=rows.find(t=>t.title==="净水滤芯");
      const older=rows.find(t=>t.title==="清洗织物");
      return [task.replacementCheck,task.rolling,task.cycle,task.maintenanceId===supply.id,older.requiredStockIds.length,!!roomChoreMarked(older,today)];
    });
    assert.deepEqual(snapshot,[true,true,"每半年",true,2,true]);
    await page.locator('.life-name[title^="编辑 检查滤芯"]').click();
    await form.locator("select[name=cycle]").selectOption("暂停");
    await save();
    assert.equal(await page.evaluate(()=>lifeItems("chore").find(t=>t.title==="检查滤芯").cycle),"暂停");
    await page.locator('.life-name[title^="编辑 清洗织物"]').click();
    await form.locator(".care-picker summary").click();
    await form.locator(".care-options input").first().waitFor({state:"visible"});
    assert.equal(await form.locator(".care-options input:checked").count(),2);
    await form.getByLabel("擦拭纸 · 储物间",{exact:true}).uncheck();
    await save();
    assert.equal(await page.evaluate(()=>lifeItems("chore").find(t=>t.title==="清洗织物").requiredStockIds.length),1);
    for (const size of [1280,390,320]) {
      await page.setViewportSize({width:size,height:855});
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    }
    assert.deepEqual(errors,[]);
    console.log("✓ 家务表单、手动维护、跨房间工具、待买与未知状态、暂停、导出读回、解除关联、窄屏布局");
  } finally {await browser?.close();server.kill();}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
