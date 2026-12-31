"use strict";

const el = id => document.getElementById(id);
const panel = el("panel");
const storeKey = "campus-602:demo-1";
const keys = new Set();
const directions = {
  KeyA: [-1, 0], ArrowLeft: [-1, 0], KeyD: [1, 0], ArrowRight: [1, 0],
  KeyW: [0, -1], ArrowUp: [0, -1], KeyS: [0, 1], ArrowDown: [0, 1]
};
let state = null;
let record = { best: 0, save: null };
let persistent = true;
let cancelPanel;
let toastTime = 0;
let elapsed = 0;

try {
  const saved = JSON.parse(localStorage.getItem(storeKey));
  if (saved && Number.isInteger(saved.best)) record = saved;
} catch (error) {
  console.warn("本地存档无法读取", error);
  persistent = false;
}

function checkpoint(clear = false) {
  record.best = Math.max(record.best, state.run.night - 1);
  record.save = clear ? null : structuredClone(state.run);
  try {
    localStorage.setItem(storeKey, JSON.stringify(record));
    persistent = true;
  } catch (error) {
    persistent = false;
    console.warn("只能在当前页面保留进度", error);
  }
}

function toast(message, duration = 2.3, scary = false) {
  el("toast").textContent = message;
  el("toast").hidden = false;
  el("toast").classList.toggle("scary", scary);
  toastTime = duration;
}

function dismiss() {
  panel.close();
  panel.classList.remove("inventory");
  keys.clear();
}

function showPanel(title, body, answers, back) {
  keys.clear();
  cancelPanel = back;
  el("heading").textContent = title;
  el("story").innerHTML = body;
  el("answers").replaceChildren();
  el("close").hidden = !back;
  for (const [label, action] of answers) {
    const button = document.createElement("button");
    if (!el("answers").children.length) button.className = "stroke main-action";
    button.textContent = label;
    button.onclick = action;
    el("answers").append(button);
  }
  if (!panel.open) panel.showModal();
  el("answers").firstChild.focus({ preventScroll: true });
}

function guide() {
  const back = state ? pause : dismiss;
  showPanel("操作指南", `
    <p>从货架拿补给，带回 602 或右侧的保洁储藏间。柜里的和箱里的东西也能一件件拿出来。</p>
    <div class="row"><span>移步 · 跑</span><span><kbd>WASD</kbd> / 方向键 · <kbd>Shift</kbd></span></div>
    <div class="row"><span>拿起 · 放到光标位置</span><span>左键 / 轻点 · <kbd>E</kbd></span></div>
    <div class="row"><span>开盖 · 开电视 · 吃喝</span><span>右键 · <kbd>F</kbd></span></div>
    <div class="row"><span>转动手里的小件 · 对齐附近的物品</span><span><kbd>R</kbd> · <kbd>G</kbd></span></div>
    <div class="row"><span>放进背包 · 取出上一件</span><span><kbd>X</kbd> · <kbd>Z</kbd></span></div>
    <div class="row"><span>随身急救 · 暂停</span><span><kbd>Q</kbd> · <kbd>Esc</kbd></span></div>
    <p>触屏轻点拿放，长按使用。点门就能抱着东西穿过去。院子里有垃圾桶，也可以把旧物挪到别处。每晚吃一份、喝一份，再点床休息。</p>`,
    [["知道了", back]], back);
}

function pause() {
  showPanel("已暂停", `
    <p>存活 <strong>${state.run.night - 1} 夜</strong>　宿舍家具 <strong>${placedCount(state.run)} 件</strong></p>
    <p class="note">${persistent ? "搬运和摆放的进度已保存在当前浏览器。" : "当前进度保留在本页。"}</p>`,
    [["继续游戏", dismiss], ["操作指南", guide], ["回到标题", titleScreen]], dismiss);
}

function titleScreen() {
  dismiss();
  closeTV();
  state = null;
  el("game").classList.add("title");
  el("menu").hidden = el("cover").hidden = el("full").hidden = false;
  el("bag").hidden = el("pause").hidden = el("hud").hidden = true;
  el("restart").hidden = !record.save;
  el("start").querySelector("span").textContent = record.save ? "继续生存" : "开始生存";
  el("best").textContent = record.best ? "最长存活  " + record.best + " 夜" : "";
  el("view").style.cursor = "";
  if (!document.documentElement.requestFullscreen) el("full").hidden = true;
}

function play(save) {
  dismiss();
  ambience.start();
  el("game").classList.remove("title");
  el("menu").hidden = el("cover").hidden = el("full").hidden = true;
  el("bag").hidden = el("hud").hidden = el("pause").hidden = false;
  const run = physicalSave(save ? restoreRun(save) : newRun());
  state = { run, stamina: 1, tired: false };
  travel(locations[run.location] ? run.location : "room");
  if (!save) toast("右侧是保洁储藏间。点东西拿起，再点空地放下。", 3.5);
  if (!persistent) toast("当前浏览器只在本页保留进度", 4);
}

function travel(scene) {
  const from = state.scene;
  const { run } = state;
  const spawnAt = {
    room: from === "closet" ? [1432, 415] : from ? [837, 747] : [837, 588],
    closet: [837, 777],
    yard: from === "mart" ? [1350, 433] : [408, 433],
    mart: [831, 731]
  };
  const player = walker(...spawnAt[scene], 0);
  const floor = physicalFloor(scene, run);
  if (!floor.open(player)) {
    const spot = floor.destination(player);
    if (spot) Object.assign(player, spot);
  }
  if (scene === "mart" || (safeScene(scene) && from)) player.dy = -1;
  if (scene === "yard") {
    player.dx = from === "mart" ? -1 : 1;
    player.dy = 0;
  }
  Object.assign(state, {
    scene, player, floor, crowd: spawn(scene, run.night), shop: scene === "mart" ? shopObjects(run) : [],
    target: null, near: null, hover: null, hoverSpot: null, cursor: null, search: null, hurt: 0, scare: 0, grace: 1.1,
    sprintLock: false, sprinting: false, inStore: false, sitting: null, drop: null
  });
  run.location = scene;
  keys.clear();
  el("toast").hidden = true;
  el("game").style.setProperty("--place", "url(" + illustrations[scene].src + ")");
  view.style.cursor = "crosshair";
  if (scene === "room" && from === "yard" && !run.visitor && (run.taken.length || stockObjects(run, "trip").length)) {
    run.visitor = true;
    state.scare = 3.5;
    ambience.knock();
    toast("有人在敲窗……可这里是六楼。", 3.5, true);
  } else if (scene === "closet" && !run.foundCloset) {
    run.foundCloset = true;
    toast("柜子里也塞着旧东西。右键或 F 开关柜门。", 3.2);
  }
  ambience.enter(scene);
  checkpoint();
  refresh();
}

function endRun() {
  checkpoint(true);
  const survived = state.run.night - 1;
  showPanel("没能回到宿舍", `
    <p>第 ${state.run.night} 夜，你倒在了${locations[state.scene].name}。</p>
    <p>存活 <strong>${survived} 夜</strong>　最好成绩 <strong>${record.best} 夜</strong></p>
    <p class="note">拐过货架甩开追兵。急救用品在手里或背包里时，按 Q 使用。</p>`,
    [["再活一次", () => play()], ["回到标题", titleScreen]]);
}

function sleep() {
  const { run } = state;
  if (!run.ration.food || !run.ration.drink) {
    const needs = [!run.ration.food && "吃一份食物", !run.ration.drink && "喝一份饮水"].filter(Boolean);
    return toast("睡前要" + needs.join("、") + "。拿到手里按 F。", 3);
  }
  run.night++;
  run.health = Math.min(3, run.health + restBonus(run));
  run.ration = {};
  run.taken = [];
  run.shelves = stockStore();
  run.anomaly = run.night >= 3 && Math.random() < .09;
  state.stamina = 1;
  state.hurt = 0;
  state.scare = 0;
  state.sitting = null;
  checkpoint();
  ambience.sleep();
  refresh();
  const events = {
    2: "天亮前，整栋楼都响起了脚步声。<br>它们多了一个，还学会了记住你的位置。",
    3: "昨晚只有一只看见你，其余的却同时回了头。<br><strong>它们开始共享视野了。</strong>",
    5: "宿舍楼下又多了一个影子。它一直在等你。",
    6: "超市的广播自己响了起来。里面有第三个人的脚步声。",
    7: "今天本该是开学日。室友发来一句话。<br>「帮我开门，我没带钥匙。」"
  };
  const note = events[run.night] || "又熬过了一夜。雨停了一会儿，快递柜里多了个包裹。";
  showPanel("第 " + run.night + " 夜", `
    <p>${note}</p>
    <p class="note">已存活 ${run.night - 1} 夜　·　最长纪录 ${record.best} 夜</p>`,
    [["起床", dismiss]], dismiss);
}

function objective() {
  const { scene, run } = state;
  if (scene === "room") {
    return run.ration.food && run.ration.drink ? "吃饱喝足了，去床边休息" :
      !run.foundCloset ? "右侧通往保洁储藏间" : "吃一份、喝一份，去床边过夜";
  }
  if (scene === "closet") return "把旧物挪出去，空位就归你了";
  if (scene === "mart") return run.night >= 3 ? "当心共享视野　·　右上角能搬整箱" : "直接拿货架上的补给　·　右上角能搬整箱";
  return "左边回宿舍　·　右边进超市";
}

function contextObject() {
  return state.hover && reachable(state.hover) ? state.hover : state.nearObject;
}

function contextUse() {
  const target = state.hover || (held() ? null : state.nearObject);
  if (target && !target.obj.shelf) {
    const obj = target.obj;
    if (obj !== held() && (!held() || prop(obj).rows || obj.f === 5 || obj.f === 2) && activeVerb(obj)) {
      return approach(target, () => useObject(obj));
    }
  }
  if (held()) return useObject(held());
  if (state.near) return interact(state.near);
}

function updateAction() {
  const { near, search } = state;
  const item = held();
  const object = contextObject()?.obj;
  const name = search ? "翻找中…" : item ? "放下" : object && !prop(object).fixed ? "拿起" : near?.label;
  const option = item ? state.hover?.obj : object;
  const underHand = [option, item].find(obj => activeVerb(obj) && (!item || obj === item || prop(obj).rows || obj.f === 5 || obj.f === 2));
  const verb = activeVerb(underHand);
  const packed = packingSize(state.run);
  const signature = [name, verb, item?.id, item?.open, packed].join("|");
  if (state.actionSignature === signature) return;
  state.actionSignature = signature;
  el("action").hidden = !name;
  el("keys").hidden = !!name;
  el("action").querySelector("span").textContent = name || "";
  el("use-object").hidden = !verb;
  el("use-object").lastElementChild.textContent = verb || "";
  el("carry-tools").hidden = !item && !packed;
  el("rotate").hidden = !item || prop(item).rows || prop(item).solid || prop(item).surface;
  el("pack").hidden = !item?.goods || !!item.open;
  el("unpack").hidden = !!item || !packed;
}

function refresh() {
  const { run, scene } = state;
  el("night").textContent = "第 " + run.night + " 夜";
  el("place").textContent = locations[scene].name;
  el("goal").textContent = objective();
  const stores = totals(objectStock(stockObjects(run, "all")));
  el("food").textContent = stores.food;
  el("water").textContent = stores.drink;
  el("med").textContent = healsLeft();
  const bag = el("bag");
  bag.firstElementChild.dataset.icon = "bag";
  bag.title = "物资清单 (I)";
  bag.lastElementChild.textContent = packingSize(run) + "/" + capacity(run);
  bag.classList.toggle("filled", packingSize(run) === capacity(run));
  paintIcons(bag);
  el("life").innerHTML = [0, 1, 2].map(n =>
    '<i data-icon="heart" class="' + (n < run.health ? "" : "lost") + '"></i>').join("");
  el("life").setAttribute("aria-label", "生命 " + run.health + "/3");
  el("keys").innerHTML = matchMedia("(pointer: coarse)").matches
    ? "点地面移动 · 点物品拿放" : "<kbd>WASD</kbd> 移动　<kbd>F</kbd> 使用　<kbd>R</kbd> 旋转";
  el("mode").innerHTML = safeScene(scene) ? '<i data-icon="stock"></i> 整理 <kbd>G</kbd>'
    : '<i data-icon="run"></i> 奔跑';
  el("mode").classList.toggle("active", state.sprintLock);
  el("hand").hidden = !held();
  el("hand").textContent = held() ? "手上 · " + prop(held()).name : "";
  paintIcons(el("hud"));
  updateAction();
}

function medObjects() {
  return stockObjects(state.run, "trip").filter(obj => !obj.parent && products[obj.goods].medical);
}

function healsLeft() {
  const stock = objectStock(medObjects());
  return (stock.kit || 0) + Math.floor((stock.gauze || 0) / 2);
}

function heal() {
  if (!state || panel.open) return;
  const { run } = state;
  if (run.health >= 3) return toast("生命已满");
  if (!healsLeft()) return toast("先把急救包拿在手里，或装进背包");
  const meds = medObjects();
  const kit = meds.find(obj => obj.goods === "kit");
  if (kit) deleteObject(run, kit);
  else meds.filter(obj => obj.goods === "gauze").slice(0, 2).forEach(obj => deleteObject(run, obj));
  run.health++;
  ambience.handle("lift");
  toast("用了" + (kit ? "急救包" : "两卷纱布") + "，恢复一颗心");
  changed();
}

function standStill() {
  state.target = null;
  state.player.path = [];
  state.player.moving = false;
  state.sitting = null;
}

function canSpot(spot) {
  return !state.run.taken.includes(spot.id) && (spot.id !== "dump" || !!held());
}

function interact(spot) {
  if (!spot || !canSpot(spot) || state.search) return;
  standStill();
  keys.clear();
  if (spot.to) return travel(spot.to);
  if (spot.id === "bed") return sleep();
  if (spot.id === "dump") {
    const obj = held();
    if (!obj?.kind || !stashable(obj) && children(state.run, obj).some(item => !item.kind))
      return toast("这只收保洁间的旧物");
    if (children(state.run, obj).length) return toast("先把里面的东西取出来");
    deleteObject(state.run, obj);
    changed();
    ambience.handle("heavy");
    return toast("丢掉了" + prop(obj).name, 1.3);
  }
  state.search = { spot, progress: 0 };
  ambience.search();
  updateAction();
}

function searchLoot(dt) {
  const { search, run } = state;
  search.progress += dt / .72;
  if (search.progress < 1) return;
  state.search = null;
  const message = openParcel(run, search.spot);
  if (state.scene === "mart") noticeStore();
  else ambience.pickup();
  toast(message, 3);
  changed();
}

function movePlayer(dt) {
  const { player, floor } = state;
  let dx = 0, dy = 0;
  for (const key of keys) {
    const move = directions[key];
    if (move) {
      dx += move[0];
      dy += move[1];
    }
  }
  const length = Math.hypot(dx, dy);
  const rushing = state.sprintLock || keys.has("ShiftLeft") || keys.has("ShiftRight");
  state.sprinting = !!(rushing && !state.tired && (length || player.path.length));
  const load = held();
  const weight = load && (prop(load).heavy || children(state.run, load).length > 2 || products[load.goods]?.size >= 4);
  const speed = (state.sprinting ? 420 : 263) * (weight ? .72 : 1);
  const drain = state.run.energized ? .18 : .33;
  state.stamina = clamp(state.stamina + dt * (state.sprinting ? -drain : .23), 0, 1);
  if (state.stamina === 0) state.tired = true;
  if (state.stamina >= .3) state.tired = false;
  el("power").style.transform = "scaleX(" + state.stamina + ")";
  if (length) {
    standStill();
    if (state.search) {
      state.search = null;
      updateAction();
    }
    player.dx = dx / length;
    player.dy = dy / length;
    const to = { x: player.x + player.dx * speed * dt, y: player.y + player.dy * speed * dt };
    if (floor.open({ x: to.x, y: player.y })) {
      player.moving = player.x !== to.x;
      player.x = to.x;
    }
    if (floor.open({ x: player.x, y: to.y })) {
      player.moving ||= player.y !== to.y;
      player.y = to.y;
    }
    if (player.moving) player.phase += speed * dt / 15;
  } else follow(player, speed, dt);
}

function update(dt) {
  state.hurt = Math.max(0, state.hurt - dt);
  state.scare = Math.max(0, state.scare - dt);
  state.grace = Math.max(0, state.grace - dt);
  if (toastTime > 0) {
    toastTime -= dt;
    if (toastTime <= 0) el("toast").hidden = true;
  }
  if (state.drop) state.drop.age += dt;
  state.lift = (state.lift ?? 0) + dt;
  if (state.tv) return;
  movePlayer(dt);
  const { player, run, scene, target, crowd } = state;
  state.near = locations[scene].spots.filter(spot => canSpot(spot) && nearSpot(player, spot))
    .sort((a, b) => Math.hypot(a.tx - player.x, a.ty - player.y) - Math.hypot(b.tx - player.x, b.ty - player.y))[0];
  state.nearObject = sceneTargets().filter(entry => !prop(entry.obj).fixed && reachable(entry))
    .sort((a, b) => distance(player, atReach(a)) - distance(player, atReach(b)))[0];
  updateAction();
  if (target) {
    if (target.spot && nearSpot(player, target.spot)) interact(target.spot);
    else if (target.object && reachable(target.object)) {
      standStill();
      target.doIt();
    } else if (target.drop && distance(player, target.drop) <= reach && state.floor.visible(player, target.drop)) {
      standStill();
      target.doIt();
    } else if (!player.path.length) {
      state.target = null;
      toast("靠近一点才能碰到", 1.2);
    }
    if (state.scene !== scene || panel.open || state.tv) return;
  }
  if (state.search) searchLoot(dt);
  if (panel.open) return;
  if (state.grace <= 0) hunt(state, dt);
  const hit = crowd.find(z => !z.stun && distance(player, z) < 63 && state.floor.visible(z, player));
  if (hit && !state.hurt && !state.grace) {
    run.health--;
    state.hurt = 1.68;
    hit.stun = .74;
    ambience.scream();
    refresh();
    if (run.health <= 0) return endRun();
    checkpoint();
    toast(healsLeft() ? "被咬了！按 Q 急救" : "被咬了！快跑！", 1.5, true);
  }
  ambience.tick(player.moving, state.sprinting, crowd.some(z => z.alert));
}

function pointer(event) {
  const rect = view.getBoundingClientRect();
  return { x: (event.clientX - rect.left) / rect.width * width,
    y: (event.clientY - rect.top) / rect.height * height };
}

function spotAt(point) {
  return locations[state.scene].spots.find(spot => {
    if (!canSpot(spot)) return false;
    if (spot.id === "bed") return inside(point, [52, 325, 242, 809]);
    if (spot.id === "closetDoor") return inside(point, [1514, 341, 1642, 449]);
    if (spot.id === "out" || spot.id === "backRoom" || spot.id === "leave") {
      return Math.abs(point.x - spot.x) < 110 && point.y >= spot.y - 29;
    }
    if (spot.id === "dump") return inside(point, [1096, 243, 1170, 340]);
    return Math.abs(point.x - spot.x) < 78 && Math.abs(point.y - spot.y) < 68;
  });
}

function approachSpot(spot) {
  state.search = null;
  if (nearSpot(state.player, spot)) return interact(spot);
  return walkTo({ x: spot.tx, y: spot.ty }, { spot });
}

function primary() {
  if (state.search || state.tv) return;
  if (held()) {
    if (state.near?.to && !state.cursor) return interact(state.near);
    const { player, cursor } = state;
    return placeObject(cursor || { x: player.x + (player.dx || .6) * 91, y: player.y + player.dy * 67 });
  }
  const target = contextObject();
  if (target && !prop(target.obj).fixed) return approach(target, () => takeObject(target));
  if (state.near) return interact(state.near);
}

let drag = null;
let touch = null;
view.addEventListener("pointermove", event => {
  if (!state || panel.open || state.tv) return;
  const point = pointer(event);
  if (touch && distance(touch.point, point) > 38) { clearTimeout(touch.timer); touch = null; }
  state.cursor = point;
  state.hover = objectAt(point);
  state.hoverSpot = spotAt(point);
  view.style.cursor = held() ? "grabbing" : state.hover || state.hoverSpot ? "pointer" : "crosshair";
});
view.addEventListener("pointerleave", () => {
  if (!state) return;
  state.cursor = state.hover = state.hoverSpot = null;
  drag = null;
});

function clickScene(point, pointerId) {
  const target = objectAt(point);
  const spot = spotAt(point);
  state.cursor = point;
  state.hover = target;
  state.search = null;
  if (spot && (!target || (spot.to && held()) || spot.id === "dump")) return approachSpot(spot);
  if (held()) return placeObject(point);
  if (target) {
    const { obj } = target;
    if (obj.f === 5 && inside(point, [obj.x - 36, obj.y - 69, obj.x + 10, obj.y - 24])) {
      return approach(target, () => useObject(obj));
    }
    if (prop(obj).fixed) return approach(target, () => toast("这是一座固定的置物架", 1.2));
    return approach(target, () => {
      takeObject(target);
      if (pointerId != null && view.hasPointerCapture(pointerId)) drag = { id: pointerId, ...point };
    });
  }
  standStill();
  walkTo(point);
}

function useAt(point) {
  state.search = null;
  const target = objectAt(point);
  state.hover = target;
  if (target && activeVerb(target.obj)) return approach(target, () => useObject(target.obj));
  if (held()) useObject(held());
}

view.addEventListener("pointerdown", event => {
  if (!state || panel.open || state.tv || event.button !== 0) return;
  state.touchInput = event.pointerType === "touch";
  const point = pointer(event);
  if (state.touchInput) {
    if (touch) clearTimeout(touch.timer);
    touch = { point, id: event.pointerId, timer: setTimeout(() => {
      touch = null;
      if (state && !state.tv && !panel.open) useAt(point);
    }, 440) };
    return;
  }
  view.setPointerCapture(event.pointerId);
  clickScene(point, event.pointerId);
});
view.addEventListener("pointerup", event => {
  if (touch?.id === event.pointerId) {
    clearTimeout(touch.timer);
    if (state && !state.tv && !panel.open) clickScene(touch.point);
    touch = null;
  } else if (drag?.id === event.pointerId) {
    const point = pointer(event);
    if (state && held() && distance(drag, point) > 40) placeObject(point);
    drag = null;
  }
});
view.addEventListener("pointercancel", () => {
  drag = null;
  if (touch) clearTimeout(touch.timer);
  touch = null;
});
view.addEventListener("contextmenu", event => {
  event.preventDefault();
  if (!state || panel.open || state.tv || event.pointerType === "touch") return;
  useAt(pointer(event));
});

window.addEventListener("keydown", event => {
  if (event.metaKey || event.altKey || event.ctrlKey) return;
  const key = event.code;
  if (state?.tv) {
    if (key === "Escape") { event.preventDefault(); closeTV(); }
    return;
  }
  if (panel.open) {
    if (key === "KeyI" && panel.classList.contains("inventory")) dismiss();
    return;
  }
  if (!state) {
    if (!event.repeat && key === "Enter" && document.activeElement.tagName !== "BUTTON") el("start").click();
    return;
  }
  if (key === "Tab" || (key === "Enter" && document.activeElement.tagName === "BUTTON")) return;
  if (!directions[key] && !["Escape", "KeyR", "KeyG", "KeyQ", "KeyI", "KeyE", "KeyF", "KeyZ",
    "ShiftLeft", "ShiftRight", "KeyX", "Enter"].includes(key)) return;
  event.preventDefault();
  if (event.repeat) return;
  if (key === "Escape") return pause();
  if (key === "KeyI") return inventory();
  if (key === "KeyQ") return heal();
  if (key === "KeyR") return rotateHeld();
  if (key === "KeyG") return tidy();
  if (key === "KeyX") return packHeld();
  if (key === "KeyZ") return unpackToHand();
  if (key === "KeyF") return contextUse();
  if (key === "KeyE" || key === "Enter") return primary();
  keys.add(key);
});

window.addEventListener("keyup", event => keys.delete(event.code));
window.addEventListener("blur", () => keys.clear());
document.addEventListener("visibilitychange", () => {
  ambience.levels();
  if (document.hidden && state && !panel.open && !state.tv) pause();
});

el("guide").onclick = guide;
el("start").onclick = () => play(record.save);
el("restart").onclick = () => showPanel("重新开始", "<p>新的一局会覆盖当前宿舍和物资。<br>最长生存纪录会保留。</p>",
  [["开始新一局", () => play()], ["返回", dismiss]], dismiss);
el("bag").onclick = inventory;
el("heal").onclick = heal;
el("action").onclick = primary;
el("use-object").onclick = contextUse;
el("rotate").onclick = rotateHeld;
el("pack").onclick = packHeld;
el("unpack").onclick = unpackToHand;
el("mode").onclick = () => {
  if (safeScene(state.scene)) return tidy();
  state.sprintLock = !state.sprintLock;
  el("mode").classList.toggle("active", state.sprintLock);
};
el("pause").onclick = pause;
el("close").onclick = () => cancelPanel?.();
panel.addEventListener("cancel", event => {
  event.preventDefault();
  cancelPanel?.();
});

function toggleIcon(id, icon, label) {
  const button = el(id);
  button.firstElementChild.dataset.icon = icon;
  button.title = label;
  button.setAttribute("aria-label", label);
  paintIcons(button);
}

el("sound").onclick = () => {
  const silent = ambience.toggle();
  toggleIcon("sound", silent ? "mute" : "sound", silent ? "开启声音" : "关闭声音");
};
el("full").onclick = async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  } catch (error) {
    el("advice").textContent = "当前浏览器限制了全屏";
    console.warn("全屏不可用", error);
  }
};
document.addEventListener("fullscreenchange", () => {
  const full = !!document.fullscreenElement;
  toggleIcon("full", full ? "shrink" : "full", full ? "退出全屏" : "全屏");
});

let lastFrame = performance.now();
function frame(now) {
  const dt = clamp((now - lastFrame) / 1000, 0, .05);
  lastFrame = now;
  if (!panel.open) {
    elapsed += dt;
    if (state) {
      update(dt);
      drawWorld(state, elapsed);
    } else drawCover(elapsed);
  }
  requestAnimationFrame(frame);
}

titleScreen();
loadArt().then(() => {
  el("start").disabled = false;
  requestAnimationFrame(frame);
}).catch(error => {
  el("advice").textContent = "场景加载失败，请检查 art 资源目录后刷新。";
  console.error(error);
});
