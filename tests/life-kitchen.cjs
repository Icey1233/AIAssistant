"use strict";
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const { chromium } = require("playwright");
const port = 48659;
const origin = "http://127.0.0.1:" + port;
async function run() {
  const server = spawn(process.execPath, [require.resolve("../cloud/site-preview.cjs"),port], {stdio:["ignore","pipe","inherit"]});
  let browser;
  try {
    await Promise.race([once(server.stdout,"data"),once(server,"exit").then(()=>{throw Error("preview unavailable")})]);
    browser = await chromium.launch({channel:process.env.PLAYWRIGHT_CHANNEL || "chrome"});
    const p = await browser.newPage({locale:"zh-CN",serviceWorkers:"block",viewport:{width:390,height:844}});
    const errors = [];
    p.setDefaultTimeout(4000);
    p.on("pageerror",e=>errors.push(e.message));
    await p.route("**/*", r=>new URL(r.request().url()).origin===origin ? r.continue():r.abort());
    const click = name=>p.getByRole("button",{name,exact:true}).click();
    const field = name=>p.getByLabel(name,{exact:true});
    const dialog = p.locator("#record-dialog");
    const photo = async name=>{
      if (process.env.SUPPLY_PICS) await p.screenshot({path:process.env.SUPPLY_PICS+"/"+name+".png"});
    };
    await p.goto(origin+"/projects/?space=personal&demo=1&room=kitchen#rooms");
    await p.click("#try-login");
    await p.waitForSelector(".supply-overview-card");
    await photo("demo-phone");
    await p.setViewportSize({width:1366,height:930});
    await photo("demo-desk");
    await click("集中盘点");
    await field("盘点范围").selectOption("all");
    await field("盘点顺序").selectOption("place");
    await field("盘点区域").selectOption("冷藏区");
    assert.equal(await p.locator(".audit-line").count(),2);
    await click("当前均缺少");
    await field("盘点状态 · 鸡蛋").selectOption("later");
    await field("盘点区域").selectOption("");
    await field("盘点状态 · 冰块").selectOption("empty");
    await field("盘点状态 · 肉末").selectOption("empty");
    await field("盘点状态 · 热水壶").selectOption("wish");
    await field("盘点状态 · 厨房纸").selectOption("ready");
    await field("检查频率 · 厨房纸").selectOption("monthly");
    await photo("audit-desk");
    for (const width of [390,320]) {
      await p.setViewportSize({width,height:844});
      await photo("audit-"+width);
      assert(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    }
    await click("预览更改");
    assert.equal(await p.locator(".audit-preview").count(),5);
    assert.equal(await p.evaluate(()=>lifeItems("buy").filter(x=>x.stockId).length),0);
    await photo("audit-preview");
    await click("返回调整");
    await click("预览更改");
    await click("确认保存 5 项");
    await dialog.waitFor({state:"hidden"});
    assert.deepEqual(await p.evaluate(()=>{
      const get=n=>lifeItems("stock").find(s=>s.title===n);
      return [lifeItems("buy").filter(r=>r.stockId).map(r=>r.title),get("鸡蛋").stockState,
        get("热水壶").wish,get("厨房纸").inspectCycle,!!pendingSupplyPrep(get("冰块")),stockStatus(get("肉末"))];
    }),[["牛奶"],"ready",true,"monthly",true,"empty"]);
    await field("完成 制冰").click();
    await p.waitForFunction(()=>lifeItems("stock").find(s=>s.title==="冰块").stockState==="ready");
    await p.reload();
    await p.waitForSelector(".supply-overview-card");
    await p.evaluate(async()=>{
      await lifeUpdate({category:"chore",title:"清理抽油烟机",cycle:"每季度",area:"厨房"});
    });
    await click("选择厨房家务");
    assert.equal(await dialog.getByText("清理抽油烟机",{exact:true}).count(),0);
    assert.equal(await dialog.getByText("厨房收尾",{exact:true}).count(),0);
    await dialog.locator("[name=kitchen-task-kettle]").check();
    await photo("chores-phone");
    await click("保存所选安排");
    await dialog.waitFor({state:"hidden"});
    assert.deepEqual(await p.evaluate(()=>{
      const chores=lifeItems("chore").filter(r=>r.area==="厨房");
      return [chores.filter(r=>/厨房收尾|油烟机/.test(r.title)).length,chores.find(r=>r.maintenanceId)?.cycle,
        chores.filter(r=>/水槽|灶台|厨房地面/.test(r.title)).length];
    }),[2,"每月",3]);
    await click("步骤");
    assert.equal(await p.locator("#drawer .kitchen-steps li").count(),5);
    await p.keyboard.press("Escape");
    await p.evaluate(()=>lifeUpdate(lifeItems("stock").find(s=>s.title==="热水壶"),{stockState:"empty"}));
    await click("查看维护建议 · 1 项关联有变化");
    await dialog.locator("[name^=pause-]").check();
    await click("保存所选安排");
    await dialog.waitFor({state:"hidden"});
    assert.equal(await p.evaluate(()=>lifeItems("chore").find(r=>r.maintenanceId).cycle),"暂停");
    assert.deepEqual(errors,[]);
    console.log("✓ 本地演示、分组盘点、位置筛选、稍后处理、预览保存、备菜完成、家务推荐去重及暂停");
  } finally { await browser?.close();server.kill(); }
}
run().catch(e=>{console.error(e);process.exitCode=1;});
