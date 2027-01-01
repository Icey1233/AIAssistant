"use strict";
// Two disposable profiles exercise the actual snapshot, merge and IndexedDB
// code. Only the network transport is replaced with an in-memory object store.
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const { chromium } = require("playwright");
const port = 48655;
const origin = "http://127.0.0.1:" + port;
async function run() {
  const server = spawn(process.execPath, [require.resolve("../cloud/site-preview.cjs"), port], {stdio:["ignore","pipe","inherit"]});
  let browser;
  const objects = new Map();
  const errors = [];
  try {
    await Promise.race([once(server.stdout,"data"),once(server,"exit").then(()=>{throw Error("preview unavailable")})]);
    browser = await chromium.launch({channel:process.env.PLAYWRIGHT_CHANNEL || "chrome"});
    const testKey = Array.from(crypto.getRandomValues(new Uint8Array(32)));
    async function profile(id) {
      const p = await browser.newPage({ locale:"zh-CN", serviceWorkers:"block" });
      p.on("pageerror",e=>errors.push(e.message));
      p.setDefaultTimeout(6500);
      await p.route("**/*", r => new URL(r.request().url()).origin === origin ? r.continue() : r.abort());
      await p.goto(origin+"/projects/?space=personal#pantry");
      await p.click("#try-login");
      await p.waitForSelector("html[data-section=pantry]");
      await p.exposeFunction("storeTestObject", (name,data)=>objects.set(name,data).size);
      await p.exposeFunction("getTestObject", name=>objects.get(name));
      await p.exposeFunction("listTestObjects", prefix=>[...objects.keys()].filter(n=>n.startsWith(prefix)));
      await p.evaluate(async ({id,testKey})=>{
        const client = {
          async put(path, blob) {return storeTestObject(path,Array.from(new Uint8Array(await blob.arrayBuffer())));},
          async list({prefix}) {return { objects:(await listTestObjects(prefix)).map(name=>({name})) };},
          async get(path) {return {content:Uint8Array.from(await getTestObject(path))};}
        };
        cloudSession = {id,client,cache:new Map(),expires:Date.now()+300000,until:Date.now()+300000,
          key:await crypto.subtle.importKey("raw",Uint8Array.from(testKey),"AES-GCM",false,["encrypt","decrypt"])};
      },{id,testKey});
      return p;
    }
    const a=await profile("a"), b=await profile("b");
    const sync=p=>p.evaluate(async()=>{document.activeElement?.blur(); await syncSnapshots(cloudSession);});
    await a.evaluate(async()=>{
      await lifeImport([{sourceKey:"two-rooms",category:"stock",title:"测试纸巾",area:"厨房",areas:["厨房","餐厅"],
        inspectCycle:"monthly",supplyMode:"regular",stockType:"consumable",stockState:"ready",note:"共享物资"}]);
      await lifeUpdate(lifeItems("stock")[0], {stockState:"low"});
    });
    await sync(a);
    assert.equal(objects.size,1);
    await sync(b);
    assert.deepEqual(await b.evaluate(()=>[lifeItems("buy").length,lifeItems("stock")[0].stockState]),[1,"low"]);
    await b.evaluate(()=>lifeUpdate(lifeItems("buy")[0],{checked:true}));
    await sync(b);
    await sync(a);
    assert.deepEqual(await a.evaluate(()=>{
      const item=lifeItems("stock")[0];
      return [item.stockState, item.areas.length, item.note, supplyCycleOf(item), inspectionDay(item)===today,
        lifeItems("buy").filter(r=>!r.checked).length, lifeItems("stock").length];
    }),["ready",2,"共享物资","monthly",true,0,1]);
    assert.deepEqual(errors,[]);
    console.log("✓ 两个隔离浏览器使用模拟存储往返同步，缺货、跨房间关联、买到、检查日期和备注一致");
  } finally {await browser?.close();server.kill();}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
