"use strict";

// Disposable browser and synthetic inventory. No account or remote requests.
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const { chromium } = require("playwright");
const port = 48668;
const origin = "http://127.0.0.1:" + port;
async function run() {
  const server = spawn(process.execPath, [require.resolve("../cloud/site-preview.cjs"), port], {stdio:["ignore","pipe","inherit"]});
  let browser;
  try {
    await Promise.race([once(server.stdout, "data"), once(server, "exit").then(() => {throw Error("preview failed");})]);
    browser = await chromium.launch({channel:process.env.PLAYWRIGHT_CHANNEL || "chrome"});
    const p = await browser.newPage({locale:"zh-CN", serviceWorkers:"block"});
    const errors = [];
    p.on("pageerror", e => errors.push(e.message));
    p.setDefaultTimeout(5000);
    await p.route("**/*", r => new URL(r.request().url()).origin === origin ? r.continue() : r.abort());
    const click = (name, scope = p) => scope.getByRole("button",{name,exact:true}).click();
    const dialog = p.locator("#record-dialog");
    await p.goto(origin + "/projects/?space=personal#pantry");
    await p.click("#try-login");
    await p.waitForSelector("html[data-section=pantry]");
    await p.evaluate(async () => {
      const sample = (title, extra = {}) => ({category:"stock", title, area:"卫生间", stockType:"consumable", ...extra});
      const old = ["沐浴球","毛巾","头发毛巾","擦脚巾","替换花洒过滤件","脱毛仪","小垃圾袋",
        "毛发过滤网","浴室地垫","扫把","牙线","洁面","抹布","脏衣篮子"];
      if (old.some(name => !supplyTypeHint(sample(name,{stockType:undefined})))) throw Error("缺少旧物资分类建议");
      for (const name of ["厕纸","湿厕纸","垃圾袋","洗脸巾","卫生巾","护垫","安睡裤"]) {
        if (supplyCycleOf(sample(name)) !== "weekly") throw Error(name);
      }
      for (const name of ["次氯酸钠消毒剂","磨砂膏","洗衣机清洗剂","替换花洒过滤件"]) {
        if (supplyCycleOf(sample(name)) !== "manual" || supplyReview(sample(name))) throw Error(name);
      }
      const sentence = supplySentences("开始用最后一瓶洗发水，牙膏开了最后一支，湿厕纸最后一包",
        [sample("洗发水",{id:"shampoo"}),sample("牙膏",{id:"paste"}),sample("厕纸",{id:"paper"})]);
      if (sentence[0].choice!=="low" || sentence[1].choice!=="low" || !sentence[2].error) throw Error("备用整句匹配失败");
      if (supplyCycleOf(sample("厕纸",{inspectCycle:"quarterly"})) !== "quarterly" ||
          supplyCycleOf(sample("厕纸",{wish:true})) !== "manual" ||
          supplyCycleOf(sample("厕纸",{stockType:"durable"})) !== "manual" ||
          supplyCycleOf(sample("洗发水",{area:"门厅"})) !== "weekly") throw Error("自定义周期或房间有误");
      const actual = today;
      try {
        // The next Saturday falls in January. Old, unchecked inventory must
        // enter the current rotation without a backlog of four groups.
        today = "2026-12-30";
        const monthlies = ["洗发水","牙膏","内衣清洗剂","浴室清洁剂"].map(name=>sample(name,{day:"2024-01-01"}));
        for (let i=0; i<4; i++) {
          const day = addDays("2027-01-02",i*7);
          if (supplyDueDate(monthlies[i]) !== day || needsInspection(monthlies[i]) !== (i===0)) throw Error(day);
        }
        today = "2027-01-10";
        if (supplyDueDate(monthlies[0]) !== "2027-02-06" || !needsInspection(monthlies[1])) throw Error("首月分组不正确");
        const early = {...monthlies[0],inspections:["2026-12-31"]};
        if (supplyDueDate(early) !== "2027-02-06" || needsInspection(early)) throw Error("跨月提前检查重复");
        today = "2027-02-15";
        if (!needsInspection(early)) throw Error("漏查后应继续提醒");
        today = "2027-01-30";
        if (monthlies.some(needsInspection)) throw Error("第五个周末不应重复四组首次检查");
      } finally { today = actual; }
      await persist([
        sample("洗发水",{stockState:"ready",checked:true,note:"保留备注"}),
        sample("厕纸"), sample("垃圾袋",{areas:["厨房","卫生间"]}),
        sample("消毒剂",{supplyMode:"demand"}), sample("浴巾",{stockType:"durable"}),
        sample("马桶垫",{stockType:"durable",wish:true}), sample("毛巾",{stockType:undefined}),
        sample("洁面",{stockType:undefined})
      ].map(data=>newLifeRecord(data)));
      refreshView();
    });
    await p.getByLabel("按房间筛选").selectOption("卫生间");
    assert.equal(await p.locator(".stock-reserve").count(),3);
    assert(!await p.getByLabel("按物资筛选").locator("option[value=first]").count());
    for (const width of [1366,390,320]) {
      await p.setViewportSize({width,height:850});
      assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      if (process.env.SUPPLY_PICS) await p.screenshot({path:process.env.SUPPLY_PICS+"/bath-stock-"+width+".png"});
    }
    await click("集中盘点");
    assert.equal(await dialog.getByLabel("类型 · 毛巾",{exact:true}).inputValue(),"durable");
    assert.equal(await dialog.getByLabel("类型 · 洁面",{exact:true}).inputValue(),"consumable");
    assert.equal(await dialog.locator(".audit-line option[value=prep]").count(),0);
    await p.keyboard.press("Escape");
    assert(await p.evaluate(()=>lifeItems("stock").filter(s=>!s.stockType).length===2));
    await click("洗发水 · 最后一份备用");
    await p.waitForFunction(()=>lifeItems("buy").some(b=>b.title==="洗发水"));
    await p.evaluate(()=>quickRestock("卫生间"));
    const drawer = p.locator("#drawer");
    const query = drawer.getByPlaceholder("输入物资或房间名");
    await query.fill("洗发水用了最后一瓶，洗发水用完了");
    assert(await drawer.getByRole("button",{name:"确认记录"}).isDisabled());
    await query.fill("洗发水用了最后一瓶，厕纸只剩最后一包，垃圾袋最后一份备用");
    assert(await drawer.getByText(/洗发水.*已在待买/).isVisible());
    await click("确认记录", drawer);
    await drawer.waitFor({state:"hidden"});
    await p.evaluate(async()=>{
      const get = title=>lifeItems("stock").find(item=>item.title===title);
      const buys = lifeItems("buy").filter(s=>!s.checked);
      if (buys.length!==3 || buys.some(b=>stockStatus(get(b.title))!=="low" || needsInspection(get(b.title)))) throw Error("补货去重失败");
      if (!get("洗发水").checked || get("洗发水").note!=="保留备注") throw Error("覆盖原有字段");
      const bag = buys.find(b=>b.title==="垃圾袋");
      if (lifeRoomNames(bag).length!==2) throw Error("共用物资未关联");
      if (needsInspection({...get("垃圾袋"), inspections:[]})) throw Error("待买物资重复提醒");
      await lifeUpdate(bag,{checked:true});
      if (stockStatus(get("垃圾袋"))!=="ready" || inspectionDay(get("垃圾袋"))!==today ||
          needsInspection(get("垃圾袋"))) throw Error("买到后仍需检查");
    });
    await p.locator(".stock-info strong").getByText("洗发水",{exact:true}).click();
    assert.equal(await dialog.locator("[name=supplyMode] option[value=prep]").count(),0);
    assert(!await dialog.locator("[name=useFirst]").isVisible());
    await dialog.locator("[name=inspectCycle]").selectOption("manual");
    await click("保存",dialog);
    await dialog.waitFor({state:"hidden"});
    await p.reload();
    await p.waitForSelector("html[data-section=pantry]");
    assert.equal(await p.evaluate(()=>supplyCycleOf(lifeItems("stock").find(s=>s.title==="洗发水"))),"manual");
    assert.deepEqual(errors,[]);
    console.log("✓ 卫生间周期分组、旧记录建议、最后一份备用、共享补货去重、手动修改、手机宽度及重新打开");
  } finally {await browser?.close();server.kill();}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
