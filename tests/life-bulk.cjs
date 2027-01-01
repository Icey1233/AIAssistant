"use strict";
const assert = require("node:assert/strict");
const {spawn} = require("node:child_process");
const {once} = require("node:events");
const {chromium} = require("playwright");
const port = 48682, origin = "http://127.0.0.1:" + port;
async function run() {
  const server = spawn(process.execPath,[require.resolve("../cloud/site-preview.cjs"),port],{stdio:["ignore","pipe","inherit"]});
  let browser;
  try {
    await Promise.race([once(server.stdout,"data"),once(server,"exit").then(()=>{throw Error("preview unavailable")})]);
    browser=await chromium.launch({channel:process.env.PLAYWRIGHT_CHANNEL||"chrome"});
    const p=await browser.newPage({locale:"zh-CN",serviceWorkers:"block",viewport:{width:390,height:864}});
    p.setDefaultTimeout(5000);
    const errors=[];
    p.on("pageerror",e=>{errors.push(e.message);console.log(e.message);});
    await p.route("**/*",r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
    const click=(label,scope=p)=>scope.getByRole("button",{name:label,exact:true}).click();
    const field=label=>p.getByLabel(label,{exact:true});
    const modal=p.locator("#record-dialog");
    const save=async n=>{await click("确认保存 "+n+" 项",modal);await modal.waitFor({state:"hidden"});};
    const go=async name=>p.getByRole("link",{name,exact:true}).click();
    const pic=async name=>{if(process.env.SUPPLY_PICS)await p.screenshot({path:process.env.SUPPLY_PICS+"/"+name+".png"});};
    const widths=async key=>{
      for(const width of [1366,390,320]){
        await p.setViewportSize({width,height:875});
        await pic(key+width);
        assert(await modal.evaluate(m=>m.clientWidth+1>=m.scrollWidth),key+" overflow "+width);
      }
    };
    await p.goto(origin+"/projects/?space=personal#pantry");
    await p.click("#try-login");
    await p.waitForSelector("html[data-section=pantry]");
    await p.evaluate(async()=>{
      const row=(area,title)=>newLifeRecord({category:"stock",area,title,checked:true,section:"桌面",note:"保留",stockType:"consumable",stockState:"ready"});
      await persist([row("客厅","抽纸"),row("门厅","湿巾"),row("办公室","湿巾")]);
      refreshView();
    });
    const paste=async v=>{await click("批量新增");await field("粘贴清单").fill(v);await click("预览清单",modal);};
    await paste("厨房食物清单：\n1、麦片\n2、鸡蛋\n书房：键盘，抽纸");
    assert.equal(await field("名称 1").inputValue(),"麦片");
    assert.equal(await field("房间 2").inputValue(),"厨房");
    assert.equal(await field("分组 1").inputValue(),"食物清单");
    assert.equal(await field("分组 3").inputValue(),"");
    assert.equal(await field("物资类型 3").inputValue(),"durable");
    assert.equal(await field("物资类型 4").inputValue(),"consumable");
    await click("取消",modal);
    await paste("书房：抽纸，鼠标、鼠标，手垫，风扇（非必须）。客厅：防烫垫、抽纸\n门厅：鼠标，雨伞（大、小）");
    await widths("add");
    await field("物资类型 2").selectOption("durable");
    await field("物资类型 8").selectOption("durable");
    await field("物资类型 4").selectOption("durable");
    await field("物资状态 4").selectOption("empty");
    await field("选择第9项").uncheck();
    await click("预览更改",modal);
    await pic("before");
    assert.equal(await p.evaluate(()=>lifeItems("stock").length),3);
    await click("返回调整",modal);
    assert.equal(await field("选择第9项").isChecked(),false);
    await click("预览更改",modal);
    await save(5);
    assert.deepEqual(await p.evaluate(()=>{
      const stock=lifeItems("stock"), get=name=>stock.find(i=>i.title===name);
      return [stock.length,lifeRoomNames(get("抽纸")),get("抽纸").note,get("抽纸").checked,get("抽纸").stockState,
        lifeRoomNames(get("鼠标")),get("风扇").wish,lifeItems("buy").map(i=>i.title)];
    }),[7,["客厅","书房"],"保留",true,"ready",["书房","门厅"],true,["手垫"]]);
    await paste("书房：湿巾");
    await click("预览更改",modal);
    assert.match(await modal.innerText(),/请选择|选择要关联/);
    await field("处理方式 1").selectOption({label:"关联 · 门厅 · 已有"});
    await click("预览更改",modal);
    await save(1);
    await click("待买 1");
    await paste("书房：手垫、抽纸、贴纸");
    await click("预览更改",modal);
    await save(2);
    await click("批量编辑");
    await field("编辑 贴纸").fill("标签贴");
    await click("预览更改",modal);
    await save(1);
    assert.deepEqual(await p.evaluate(()=>lifeItems("buy").map(i=>i.title).sort()),["手垫","抽纸","标签贴"].sort());
    await p.setViewportSize({width:1366,height:885});
    await go("家务轮值");
    await paste("卫生间：清洁马桶，清洁马桶、擦地\n书房：擦地");
    await click("预览更改",modal);
    await save(3);
    await click("批量编辑");
    await field("筛选房间").selectOption("卫生间");
    await click("全选当前",modal);
    await field("修改周期").selectOption("双周");
    await field("编辑 清洁马桶").fill("刷马桶");
    await widths("edit");
    await click("预览更改",modal);
    await save(2);
    await p.reload();
    await p.waitForSelector("html[data-section=house]");
    assert.deepEqual(await p.evaluate(()=>lifeItems("chore").map(c=>c.area+c.title+c.cycle).sort()),["卫生间刷马桶双周","卫生间擦地双周","书房擦地周末"].sort());
    assert.deepEqual(errors,[]);
    console.log("✓ 分房间粘贴、同名复用、冲突选择、待买去重、未来添置、家务与待买批改、刷新持久化及三种屏宽");
  } finally {await browser?.close();server.kill();}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
