"use strict";
// No network, real records or deployment credentials needed. Run with Node 20+.
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { webcrypto, randomBytes } = require("node:crypto");
const read = file => fs.readFileSync(path.join(__dirname, file), "utf8");
const web = name => read("../projects/" + name + ".js");
const encoder = new TextEncoder();
const env = {};
const db = new Map();
class Store {
  async put(k, v, options) {
    if (options.headers["x-oss-forbid-overwrite"] && db.has(k)) throw {status:409};
    db.set(k, v);
  }
  async get(k) {
    if (!db.has(k)) throw {code:"NoSuchKey"};
    return { content:db.get(k) };
  }
}
class RPC {
  async request(_, args) {
    return { Credentials: { AccessKeyId:"test", AccessKeySecret:"mock", SecurityToken:args.Policy,
      Expiration:new Date(Date.now()+3600000).toISOString() } };
  }
}
const api = {};
vm.runInNewContext(read("index.js"), {exports:api, __dirname, Buffer, process:{env},
  require: name => ({ "node:fs":{readFileSync:()=>Buffer.alloc(32)}, "ali-oss":Store,
    "@alicloud/pop-core":RPC })[name] || require(name) });
async function request(action, fields, expected=200) {
  const res = await api.handler(JSON.stringify({ requestContext:{http:{method:"POST"}},
    headers:{origin:"https://icey1233.github.io"}, body:JSON.stringify({action,...fields}) }),
    {accountId:"1",credentials:{securityToken:"mock"}});
  assert.equal(res.statusCode, expected, action);
  return JSON.parse(res.body);
}
const ctx = vm.createContext({localPreview:false, URLSearchParams, location:{search:""}, crypto:webcrypto, TextEncoder, TextDecoder, Blob, btoa, $:()=>({}),
  validate:items=>assert(Array.isArray(items)), storageKey:"test", source:null});
vm.runInContext([web("resources").split("async function sealPassword")[0], web("cloud"),web("login"),
  web("migration"), "function setSession(s) { cloudSession = s; }"].join("\n"),ctx);
const random = ()=>randomBytes(32).toString("base64url");
const root = "aiassistant/auth-v2/";
test("admin confirmation, data readback, fail closed, v2 retirement and new login", async () => {
  const device = random(), salt = random();
  db.set(root+"first-device",Buffer.from(JSON.stringify({
    id:await ctx.cloudDigest(encoder.encode(device)),salt,until:Date.now()+60000})));
  const old = await ctx.loginKeys(random(),salt);
  const {token} = await request("login",{device,salt,proof:old.proof});
  const original = db.get(root+"owner");
  const live = root+"sessions/"+await ctx.cloudDigest(encoder.encode(token));
  db.set(live, Buffer.from(JSON.stringify({until:Date.now()+7200000}))); // legacy session
  await request("verify",{token});
  await request("stage",{token:random()},401);
  await request("stage",{token},403);
  env.AIASSISTANT_RESET_ID = (await ctx.cloudDigest(encoder.encode("approve-v3:"+token))).slice(0,24);
  const {salt:next,auth} = await request("stage",{token});
  assert.ok(auth.SecurityToken.includes("aiassistant/v3/"+next+"/*"));
  const secret=random(), {key,proof} = await ctx.loginKeys(secret,next);
  const target={generation:3,salt:next,key,verifyKey:(await ctx.loginKeys(secret,next)).key};
  await request("activate",{token,salt:random(),proof},403);
  function bucket() {
    const items = new Map();
    return {items, list:async({prefix})=>({objects:[...items.keys()].filter(k=>k.startsWith(prefix))
      .map(name=>({name,etag:"tag",size:items.get(name).byteLength}))}),
      put:async (k,v)=>{assert(!items.has(k));items.set(k,await v.arrayBuffer());},
      get:async k=>({content:items.get(k),res:{headers:{etag:'"tag"'}}})};
  }
  const src=bucket(), dest=bucket();
  const s={id:"demo",key:old.key,client:src,until:Date.now()+3600000,expires:Date.now()+3600000};
  ctx.setSession(s);
  const attachment=randomBytes(250), hash=await ctx.cloudDigest(attachment);
  const record=encoder.encode(JSON.stringify({format:"test",projects:[],records:[{files:[{digest:hash}]}]}));
  s.last=await ctx.cloudDigest(record);
  const content = [["devices/demo.bin",record],["files/"+hash,attachment],["mail/test/headers",randomBytes(100)]];
  const add=async([name,value])=>{const k=ctx.cloudRoot(s)+name;await src.put(k,await ctx.cloudEncrypt(s.key,k,value));};
  await add(content[0]);
  await assert.rejects(ctx.copyMigration(s,bucket(),target,()=>{}),/附件缺失/);
  await add(content[1]); await add(content[2]);
  src.items.set(ctx.cloudRoot(s)+"mail/test/checks/0-1",new Uint8Array([49]));
  const broken=bucket();
  broken.get=async()=>({content:new Uint8Array(40)});
  await assert.rejects(ctx.copyMigration(s,broken,target,()=>{}),/加密资料/);
  const initial = [...src.items];
  assert.equal(await ctx.copyMigration(s,dest,target,()=>{}),3);
  assert.deepEqual([...src.items],initial);
  await request("activate",{token,salt:next,proof});
  assert.deepEqual(db.get(root+"owner"),original);
  for(const action of ["verify","stage","activate","storage"]) await request(action,{token},401);
  const start=await request("start",{device});
  assert.equal(start.generation,3);
  await request("login",{device,salt,proof:old.proof,generation:2},409);
  const fresh=await ctx.loginKeys(secret,start.salt);
  const result=await request("login",{device,salt:start.salt,proof:fresh.proof,generation:3});
  assert.equal(result.generation,3);
  const granted=await request("storage",{token:result.token,generation:3});
  assert.ok(granted.SecurityToken.includes(ctx.cloudRoot(target)+"*"));
  for(const [name,expected] of content) {
    const k=ctx.cloudRoot(target)+name;
    assert.deepEqual(Buffer.from(await ctx.cloudDecrypt(fresh.key,k,dest.items.get(k))),Buffer.from(expected));
  }
});
