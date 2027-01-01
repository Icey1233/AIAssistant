"use strict";

// Disposable profile, local app and synthetic records only.
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const { chromium } = require("playwright");
const port = 48674;
const origin = "http://127.0.0.1:" + port;
async function run() {
  const server = spawn(process.execPath, [require.resolve("../cloud/site-preview.cjs"), port], {stdio:["ignore","pipe","inherit"]});
  let browser;
  try {
    await Promise.race([once(server.stdout,"data"), once(server,"exit").then(() => { throw Error("preview unavailable"); })]);
    browser = await chromium.launch({channel:process.env.PLAYWRIGHT_CHANNEL || "chrome"});
    const page = await browser.newPage({locale:"zh-CN", serviceWorkers:"block", viewport:{width:390,height:845}});
    const errors = [];
    page.setDefaultTimeout(5000);
    page.on("pageerror",e=>errors.push(e.message));
    await page.route("**/*",r=>new URL(r.request().url()).origin===origin ? r.continue():r.abort());
    const button = (name,scope=page)=>scope.getByRole("button",{name,exact:true});
    const form = page.locator("#record-dialog");
    const action = async name => {
      await button(name, form).click();
      await form.waitFor({state:"hidden"});
    };
    await page.goto(origin + "/projects/?space=personal#rooms");
    await page.click("#try-login");
    await page.waitForSelector("html[data-section=rooms]");
    const dates = await page.evaluate(async()=>{
      const stock = newLifeRecord({category:"stock",area:"洗漱间",title:"备用刷头",stockType:"consumable",stockState:"ready"});
      const due = addDays(lifeWeek(today).monday,-1);
      const task = newLifeRecord({category:"chore",area:"洗漱间",title:"检查刷头",cycle:"每季度",rolling:true,
        replacementCheck:true,maintenanceId:stock.id});
      task.day = due;
      await persist([stock,task]);
      refreshView();
      const base = {...task,cycle:"每月",marks:["2024-01-31"],skips:["2024-02-29"]};
      return {today,due,normal:rollingChoreDue({...base,replacementCheck:false},"2024-02-29"),
        replacement:rollingChoreDue(base,"2024-02-29"), next:rollingChoreDue({...task,marks:[today]},today)};
    });
    assert.equal(dates.normal, "2024-03-29");
    assert.equal(dates.replacement,"2024-02-29");
    const state = () => page.evaluate(()=>{
      const c = lifeItems("chore")[0];
      return [c.marks || [],c.skips || [],rollingChoreDue(c,today),stockStatus(lifeItems("stock")[0]),
        lifeItems("buy").filter(b=>!b.checked).length];
    });
    const before = [[],[],dates.due,"ready",0];
    await button("进入洗漱间").click();
    const check = "检查 · 检查刷头", undo = "撤销更换 · 检查刷头";
    assert.equal(await page.getByLabel("完成 检查刷头").count(),0);
    await button(check).click();
    await page.keyboard.press("Escape");
    assert.deepEqual(await state(),before);
    await button(check).click();
    await action("暂不更换");
    await button("撤销暂缓").waitFor();
    assert.deepEqual(await state(),[[],[dates.today],dates.due,"ready",0]);
    assert.deepEqual(await page.evaluate(()=>{
      const task=lifeItems("chore")[0];
      return [lifeDue(task,today),lifeDue(task,addDays(today,7))];
    }),[false,true]);
    await button("撤销暂缓").click();
    await button(check).click();
    const last = form.getByLabel("用掉最后一份备用，将「备用刷头」加入待买",{exact:true});
    assert.equal(await last.isChecked(),false);
    await last.check();
    for(const width of [320,390,1250]){
      await page.setViewportSize({width,height:850});
      assert(await form.evaluate(d=>d.scrollWidth<=d.clientWidth+1));
    }
    await action("已更换");
    await button(undo).waitFor();
    assert.deepEqual(await state(),[[dates.today],[],dates.next,"low",1]);
    await page.evaluate(()=>lifeUpdate(lifeItems("buy")[0],{checked:true}));
    assert.deepEqual(await state(),[[dates.today],[],dates.next,"ready",0]);
    await button(undo).click();
    await button(check).waitFor();
    assert.deepEqual(await state(),before);
    await page.evaluate(()=>openCleaning("洗漱间"));
    await button(check).click();
    assert.match(await form.innerText(),/下次检查/);
    await action("已更换");
    assert.deepEqual(await state(),[[dates.today],[],dates.next,"ready",0]);
    await page.reload();
    await button(undo).click();
    await button(check).waitFor();
    await page.evaluate(()=>{ location.hash="today"; });
    await button(check,page.locator(".life-overview")).click();
    await page.keyboard.press("Escape");
    assert.deepEqual(await state(),before);
    await page.evaluate(async day=>{
      const normals=["扫地","擦窗"].map(title=>({...newLifeRecord({category:"chore",title,area:"洗漱间",cycle:"每日"}),day}));
      await persist(normals);
      openCheckins(day);
    },dates.due);
    await button("随时补齐 2 项").click();
    await button("随时补齐 2 项").waitFor({state:"hidden"});
    assert.deepEqual(await state(),before);
    await button(check).click();
    assert.equal(await last.count(),0);
    await action("已更换");
    assert.deepEqual((await state()).slice(0,2),[[dates.due],[]]);
    assert.deepEqual((await state()).slice(3),["ready",0]);
    await page.locator(".stamp-detail summary").filter({hasText:"已打卡"}).click();
    await button(undo).click();
    await button(check).waitFor();
    await page.evaluate(()=>completeTogether(lifeItems("chore"),today));
    assert.deepEqual(await state(),before);
    await page.evaluate(()=>openRoom("洗漱间"));
    await button(check).click();
    const backdate = new Date(Date.parse(dates.due) - 86400000 * 8).toISOString().slice(0, 10);
    await form.getByLabel("实际更换日期").fill(backdate);
    assert(!await last.isVisible());
    await action("已更换");
    assert.deepEqual((await state()).slice(0,2),[[backdate],[]]);
    assert.deepEqual((await state()).slice(3),["ready",0]);
    await button(check).click();
    await last.check();
    await page.evaluate(()=>lifeUpdate(lifeItems("stock")[0],{note:"独立修改"}));
    await button("已更换",form).click();
    await form.getByText(/物资已变动/).waitFor();
    assert.deepEqual((await state()).slice(0,2),[[backdate],[]]);
    assert.deepEqual((await state()).slice(3),["ready",0]);
    await page.keyboard.press("Escape");
    await button(check).click();
    await action("已更换");
    assert.deepEqual(await state(),[[backdate,dates.today],[],dates.next,"ready",0]);
    await button(undo).click();
    await button(check).waitFor();
    assert.deepEqual((await state())[0],[backdate]);
    assert.deepEqual(errors,[]);
    console.log("✓ 更换确认、暂缓复查、末份补货、采购买回不重算、撤销、首页与大扫除、补卡和批量保护、窄屏");
  } finally {await browser?.close(); server.kill();}
}
run().catch(error=>{console.error(error);process.exitCode=1;});
