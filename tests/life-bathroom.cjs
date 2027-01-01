"use strict";

// Local fixture only. Do not connect the browser to a personal workspace.
const assert = require("node:assert/strict");
const {spawn} = require("node:child_process");
const {once} = require("node:events");
const {chromium} = require("playwright");
const port = 48663, origin = "http://127.0.0.1:" + port;
async function run() {
  const server = spawn(process.execPath,[require.resolve("../cloud/site-preview.cjs"),port],{stdio:["ignore","pipe","inherit"]});
  let browser;
  try {
    await Promise.race([once(server.stdout,"data"),once(server,"exit").then(()=>{throw Error("preview failed");})]);
    browser = await chromium.launch({channel:process.env.PLAYWRIGHT_CHANNEL || "chrome"});
    const p = await browser.newPage({locale:"zh-CN",serviceWorkers:"block",viewport:{width:390,height:845}});
    const errors = [];
    p.on("pageerror", e=>errors.push(e.message));
    p.setDefaultTimeout(5000);
    await p.route("**/*", r=>new URL(r.request().url()).origin===origin ? r.continue() : r.abort());
    const click = (name,scope=p)=>scope.getByRole("button",{name,exact:true}).click();
    const form = p.locator("#record-dialog");
    const option = tag=>form.locator('[name="bathroom-task-'+tag+'"]');
    const checkbox = title=>form.getByRole("checkbox",{name:title,exact:true});
    const save = async()=>{
      await click("保存所选安排",form);
      await form.waitFor({state:"hidden"});
    };
    await p.goto(origin+"/projects/?space=personal#rooms");
    await p.click("#try-login");
    await p.waitForSelector("html[data-section=rooms]");
    const ids = await p.evaluate(async()=>{
      const stock = (title,props={})=>newLifeRecord({title,area:"卫生间",category:"stock",stockType:"durable",...props});
      const chore = (title,props={})=>newLifeRecord({title,area:"卫生间",category:"chore",cycle:"周末",...props});
      const towels = stock("浴巾"), brush = stock("马桶刷"), gel = stock("洁厕灵",{stockType:"consumable"});
      const prior = chore("刷马桶",{skips:[today],marks:[addDays(today,-10)],note:"旧任务",requiredStockIds:[brush.id]});
      const shared = stock("橡胶手套",{area:"厨房",stockState:"ready",note:"原备注"});
      const other = chore("厨房擦手巾",{area:"厨房"});
      await persist([stock("牙刷",{stockType:"consumable"}),stock("擦手巾"),stock("洗衣机清洗剂",{stockType:"consumable"}),
        stock("浴室拖鞋",{wish:true}), towels, brush, gel, prior, shared, other,
        chore("旧名称仍保留",{sourceKey:"bathroom-task-mirror"}), chore("擦卫生间窗户",{cycle:"暂停"})]);
      refreshView();
      return {prior,shared,towels,gel,other};
    });
    await click("进入卫生间");
    await click("选择卫生间家务");
    assert.equal(await form.locator("input:checked").count(),0);
    for (const tag of ["mirror","toilet","window","filter","blade","slippers"]) assert.equal(await option(tag).count(),0,tag);
    assert.equal(await option("towel").count(),1);
    await click("勾选每日和周末",form);
    assert(await option("close").isChecked());
    assert(await option("bath-towel").isChecked());
    assert.equal(await option("toothbrush").isChecked(),false);
    assert.equal(await checkbox("刷马桶").isChecked(),false);
    await click("清空选择",form);
    assert.equal(await form.locator("input:checked").count(),0);
    await option("close").check();
    await click("取消",form);
    assert.equal(await p.evaluate(()=>lifeItems("chore").length),4);
    await click("选择卫生间家务");
    await form.getByText("按需补充物品",{exact:true}).click();
    await checkbox("橡胶手套").check();
    await checkbox("洗衣网袋").check();
    await option("close").check();
    await option("drain").check();
    await option("washer").check();
    await option("bath-towel").check();
    await checkbox("刷马桶").check();
    await form.getByLabel("周期 · 检查牙刷是否需要更换",{exact:true}).selectOption("每半年");
    // A selection in the optional supplies panel should preserve all chosen
    // chores and also allow a newly added blade to be linked straight away.
    await checkbox("脱毛刀片").check();
    assert(await option("toothbrush").isChecked());
    await option("blade").check();
    await form.getByText("可选 · 未来添置",{exact:true}).click();
    await checkbox("浴袍挂钩").check();
    assert.equal(await form.locator(".bath-plan-actions small").innerText(),"已选 11 项");
    await form.evaluate(el=>{ el.scrollTop = 0; });
    for (const width of [320,390,1366]) {
      await p.setViewportSize({width,height:845});
      assert(await form.evaluate(row=>row.scrollWidth<=row.clientWidth+1));
      if (process.env.BATH_PICS) await p.screenshot({path:process.env.BATH_PICS+"/bath-tasks-"+width+".png"});
    }
    await save();
    await p.reload();
    await click("进入卫生间");
    const result = await p.evaluate(()=>{
      const chores = lifeItems("chore"), stock = lifeItems("stock");
      const task = tag=>chores.find(c=>c.sourceKey==="bathroom-task-"+tag);
      const get = title=>stock.find(r=>r.title===title);
      const shared = get("橡胶手套"), prior = chores.find(c=>c.title==="刷马桶");
      return {count:chores.length,shared,prior,other:chores.find(c=>c.title==="厨房擦手巾"),
        replacement:task("toothbrush"),blade:task("blade").maintenanceId===get("脱毛刀片").id,
        drain:task("drain").requiredStockIds,washer:task("washer").requiredStockIds.includes(get("洗衣机清洗剂").id),
        towel:task("bath-towel"),purchases:lifeItems("buy").length,added:stock.filter(r=>r.title==="洗衣网袋").length,
        wishes:stock.filter(s=>s.wish).map(s=>s.title).sort(),
        paused:chores.find(c=>/窗户/.test(c.title)).cycle};
    });
    assert.equal(result.count,10);
    assert.equal(result.paused,"暂停");
    assert.equal(result.purchases,0);
    assert.deepEqual(result.wishes,["浴袍挂钩","浴室拖鞋"].sort());
    assert.equal(result.added,1);
    assert.equal(result.washer,true);
    assert.equal(result.blade,true);
    assert.deepEqual(result.drain,[ids.shared.id]);
    assert.deepEqual(result.other,ids.other);
    assert.deepEqual(result.shared,{...ids.shared,areas:["厨房","卫生间"],updated:result.shared.updated});
    assert.deepEqual(result.prior,{...ids.prior,requiredStockIds:[...ids.prior.requiredStockIds,ids.gel.id],updated:result.prior.updated});
    assert.deepEqual([result.replacement.cycle,result.replacement.rolling,result.replacement.replacementCheck,result.replacement.marks],
      ["每半年",true,true,undefined]);
    assert.deepEqual([result.towel.cycle,!!result.towel.replacementCheck,result.towel.maintenanceId],["周末",false,ids.towels.id]);
    await click("步骤");
    assert.equal(await p.locator("#drawer .bath-steps li").count(),5);
    await p.keyboard.press("Escape");
    await p.getByRole("button",{name:"清洁提示",exact:true}).first().click();
    assert.match(await p.locator("#drawer").innerText(),/切勿与洁厕灵/);
    await p.keyboard.press("Escape");
    await click("选择卫生间家务");
    for (const tag of ["close","toilet","blade","toothbrush","bath-towel","washer","drain"]) {
      assert.equal(await option(tag).count(),0,tag);
    }
    assert.equal(await checkbox("刷马桶").count(),0);
    assert.equal(await form.locator('[name="bathroom-stock-gloves"]').count(),0);
    await option("floor").check();
    await p.evaluate(async()=>persist([newLifeRecord({category:"chore",area:"卫生间",title:"临时拖地"})]));
    await click("保存所选安排",form);
    assert.match(await form.locator('[role=alert]').innerText(),/已变化/);
    assert.equal(await p.evaluate(()=>lifeItems("chore").filter(c=>c.sourceKey==="bathroom-task-floor").length),0);
    assert.deepEqual(errors,[]);
    console.log("✓ 卫生间模板去重、旧关联补齐、跨房间共用、换洗与更换检查、日收尾、未来添置、取消与冲突保护、窄屏布局");
  } finally { await browser?.close(); server.kill(); }
}
run().catch(e=>{console.error(e);process.exitCode=1;});
