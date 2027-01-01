"use strict";
// Simulate a dropped connection followed by recovery. No real login or network.
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const queue = new Map();
let seq = 0;
const sandbox = vm.createContext({
  document:{hidden:false, querySelectorAll:()=>[]}, $:()=>null, localPreview:false,
  demo:false, ready:true, navigator:{}, activeLogin:s=>s === sandbox.live,
  live: {}, clearTimeout:id=>queue.delete(id),
  setTimeout:(fn,ms)=>{queue.set(++seq,{fn,ms}); return seq;},
});
const run = js=>vm.runInContext(js,sandbox);
run(fs.readFileSync(require.resolve("../projects/cloud.js"),"utf8"));
async function check() {
  run('cloudSession = live; syncSnapshots = async () => { throw new TypeError("Failed to fetch") }');
  await run("syncCloud()");
  assert.match(run("cloudStatus"),/^同步暂停/);
  for (const ms of [10000,20000,40000,80000,160000,300000,300000]) {
    assert.equal(queue.size,1);
    const [id,task]=[...queue][0]; queue.delete(id);
    assert.equal(task.ms,ms);
    await task.fn();
    await new Promise(resolve=>setImmediate(resolve));
  }
  run("syncSnapshots = async () => {}");
  await run("syncCloud()");
  assert.match(run("cloudStatus"),/^已同步/);
  assert.equal(queue.size,0);
  assert.equal(sandbox.live.syncFailures,0);
  for (const status of [401,403,400]) {
    sandbox.status=status;
    run("syncSnapshots = async () => { throw {status} }");
    await run("syncCloud()");
    assert.equal(queue.size,0);
  }
  console.log("✓ 断网重试、间隔上限、恢复后清理定时器、权限和请求错误不重复");
}
check().catch(error=>{console.error(error);process.exitCode=1;});
