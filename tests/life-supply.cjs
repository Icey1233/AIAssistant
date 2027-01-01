"use strict";
// Clean browser storage, local app and synthetic records only.
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const { chromium } = require("playwright");
const port = 48654;
const origin = "http://127.0.0.1:" + port;
const click = (page, name) => page.getByRole("button", {name, exact:true}).click();
async function run() {
  const server = spawn(process.execPath, [require.resolve("../cloud/site-preview.cjs"), port], {stdio:["ignore","pipe","inherit"]});
  let browser;
  try {
    await Promise.race([once(server.stdout, "data"), once(server, "exit").then(() => { throw Error("preview failed"); })]);
    browser = await chromium.launch({channel: process.env.PLAYWRIGHT_CHANNEL || "chrome"});
    const p = await browser.newPage({ locale:"zh-CN", serviceWorkers:"block" });
    const errors = [];
    p.setDefaultTimeout(5000);
    p.on("pageerror", e => errors.push(e.message));
    await p.route("**/*", r => new URL(r.request().url()).origin === origin ? r.continue() : r.abort());
    await p.goto(origin + "/projects/?space=personal#rooms");
    await p.click("#try-login");
    await p.waitForSelector("html[data-section=rooms]");
    await p.evaluate(async () => {
      const base = {category:"stock", area:"厨房", areas:["厨房"], stockType:"consumable"};
      const add = (title, extra = {}) => newLifeRecord({...base, title, section:"食物清单", ...extra});
      await persist([
        add("牛奶",{inspectCycle:"weekly"}), add("垃圾袋",{areas:["厨房","门厅"], section:"清洁"}),
        add("洗洁精",{section:"清洁"}), add("冰块"), add("肉末"), add("盐",{inspectCycle:"monthly", inspections:[addDays(today,-10)]}),
        add("香叶",{inspectCycle:"quarterly", inspections:[addDays(today,-35)]}), add("微波炉",{section:"电器",stockType:"durable"}),
        add("面包",{useFirst:true,stockState:"ready"}), add("老抽",{inspectCycle:"manual"}),
        add("调料盒",{wish:true,stockType:"durable"}),
        newLifeRecord({category:"stock", area:"厨房", title:"旧档案", section:"其他", checked:true, note:"保留备注"}),
        newLifeRecord({category:"chore", title:"洗毛巾", area:"厨房", cycle:"周末"})
      ]);
      refreshView();
    });
    await click(p,"进入厨房");
    assert.deepEqual(await p.evaluate(() => {
      const sample = {stockType:"consumable",category:"stock",title:"样例",inspectCycle:"monthly",inspections:["2024-01-31"]};
      return [supplyDueDate(sample),supplyDueDate({...sample, inspectCycle:"quarterly"}),
        ...["盐","香叶","老抽","肉末","微波炉","调料盒"].map(n=>needsInspection(lifeItems("stock").find(r=>r.title===n)))];
    }), ["2024-02-29","2024-04-30",false,false,false,false,false,false]);
    for (const width of [1280,390,320]) {
      await p.setViewportSize({width,height:850});
      assert.equal(await p.evaluate(()=> document.documentElement.scrollWidth<=innerWidth),true);
      if (process.env.SUPPLY_PICS) await p.screenshot({path:process.env.SUPPLY_PICS + "/room-" + width + ".png"});
    }
    await click(p, "物资补货");
    const drawer = p.locator("#drawer"), q=drawer.getByPlaceholder("输入物资或房间名");
    await q.fill("洗洁精快没了，洗洁精用完了");
    assert(await drawer.getByRole("button",{name:"确认记录"}).isDisabled());
    await q.fill("洗洁精快没了，牛奶喝完了，垃圾袋需要再买");
    await click(drawer, "确认记录");
    await drawer.waitFor({state:"hidden"});
    assert.deepEqual(await p.evaluate(()=>[lifeItems("buy").length,...["牛奶","洗洁精","垃圾袋"].map(name=>{
      const r=lifeItems("stock").find(x=>x.title===name);return [stockStatus(r),needsInspection(r)];
    })]), [3,["empty",false],["low",false],["",false]]);
    await p.evaluate(async()=>{
      const get=name=>lifeItems("stock").find(s=>s.title===name);
      const pending=()=>lifeItems("buy").filter(r=>!r.checked);
      const prep=get("冰块"), demand=get("肉末");
      await saveSupplyBatch([prep,demand].map(item=>({item,patch:{stockState:"empty"}})));
      if (pending().length!==3||!pendingSupplyPrep(prep)||supplySummary([get("肉末")]).empty) throw Error("物资补充方式不正确");
      await queueSupplyPrep(get("冰块"));
      const todo=pendingSupplyPrep(prep);
      if (records.filter(x=>x.prepStockId===prep.id&&x.kind==="todo").length!==1) throw Error("备菜待办重复");
      await saveTodo({...todo,state:"已完成"},todo);
      if(stockStatus(get("冰块"))!=="ready" || pendingSupplyPrep(prep))throw Error("未同步备菜状态");
      const done=records.find(r=>r.id===todo.id);
      await saveTodo({...done,state:"未开始"},done);
      if(stockStatus(get("冰块"))!=="empty")throw Error("撤销备菜失败");
      const buy=pending().find(x=>x.title==="垃圾袋");
      await lifeUpdate(buy,{checked:true});
      const bag=get("垃圾袋");
      if (inspectionDay(bag)!==today || !bag.areas.includes("门厅")) throw Error("共享物资未自动检查");
      await lifeUpdate(lifeItems("buy").find(x=>x.id===buy.id),{checked:false});
      if(inspectionDay(get("垃圾袋"))||stockStatus(get("垃圾袋"))) throw Error("采购撤销未精确恢复");
      const milk=pending().find(x=>x.title==="牛奶");
      await lifeUpdate(milk,{checked:true});
      await lifeUpdate(get("牛奶"),{note:"之后的备注"});
      await lifeUpdate(lifeItems("buy").find(x=>x.id===milk.id),{checked:false});
      if (get("牛奶").note!=="之后的备注" || stockStatus(get("牛奶"))!=="ready") throw Error("撤销覆盖后续编辑");
      let stale=false;
      try {await saveSupplyBatch([{item:get("旧档案"),patch:{stockState:"ready"}},{item:demand,patch:{stockState:"ready"}}]);} catch {stale=true;}
      if(!stale || get("旧档案").stockState || !get("旧档案").checked) throw Error("盘点写入不完整");
      const files=new Map(), snap=await localSnapshot(files);
      const decoded=await cloudFiles(null,(await mergeSnapshots([snap,JSON.parse(JSON.stringify(snap))])).records,files);
      if(!decoded.some(r=>r.useFirst)||!decoded.some(r=>r.kind==="todo"&&r.prepStockId))throw Error("同步快照字段丢失");
      if(transientSyncError({status:403}) || !transientSyncError(new TypeError("Failed to fetch")))throw Error("重试策略错误");
    });
    await p.reload();
    await p.waitForSelector("html[data-section=rooms]");
    await click(p,"进入厨房");
    await p.locator(".life-fold summary").filter({hasText:"食物清单"}).click();
    await p.locator(".stock-info strong").getByText("肉末",{exact:true}).click();
    const edit=p.locator("#record-form");
    await edit.locator("[name=supplyMode]").selectOption("regular");
    await edit.locator("[name=inspectCycle]").selectOption("weekly");
    await click(edit,"保存");
    await edit.waitFor({state:"hidden"});
    assert.equal(await p.evaluate(()=>lifeItems("buy").filter(r=>r.title==="肉末"&&!r.checked).length),1);
    await p.evaluate(async()=>{
      await persist([
        mealPlan(today, "早餐", {title:"测试早饭",minutes:10,ingredients:"面包、牛奶、火腿、冰块、黄油",prep:"",steps:""},false),
        mealRecord("ingredient",{title:"黄油",portions:1,expires:today}),
        newLifeRecord({category:"stock",title:"火腿",area:"厨房",stockType:"consumable",stockState:"empty"})
      ]);
      openMeals();
    });
    await click(p,"取消优先吃掉 面包");
    await p.waitForFunction(()=>!firstKitchenFoods().length);
    await click(p,"采购");
    const pick=name=>p.getByLabel("采购 "+name,{exact:true});
    assert.equal(await pick("面包").isChecked(),false);
    assert.equal(await pick("黄油").count(),0);
    assert.equal(await pick("牛奶").isDisabled(),true);
    assert.equal(await pick("火腿").isChecked(),true);
    assert.equal(await p.getByRole("button",{name:"查看备菜"}).count(),1);
    await click(p,"加入待买");
    await p.waitForFunction(()=>lifeItems("buy").some(r=>r.title==="火腿"));
    assert.equal(await pick("火腿").isDisabled(),true);
    await p.evaluate(async()=>{
      const buys=lifeItems("buy").filter(r=>r.title==="火腿");
      const get=()=>lifeItems("stock").find(r=>r.title==="火腿");
      if (buys.length!==1||buys[0].stockId!==get().id)throw Error("排餐采购未去重或关联");
      await lifeUpdate(buys[0],{checked:true});
      if(stockStatus(get())!=="ready"||mealInventory().some(r=>r.title==="火腿"))throw Error("买到没有同步或虚构份数");
    });
    console.log("✓ 采购抵扣登记份数，已有食材不默认选购，按需物资关联、备菜提示、取消优先吃掉");
    assert.deepEqual(errors,[]);
    console.log("✓ 手机与桌面、批量口述、按需/备菜/常备、月末与季度、采购和备菜撤销、快照与并发、重新打开编辑");
  } finally { await browser?.close(); server.kill(); }
}
run().catch(e=>{console.error(e);process.exitCode=1;});
