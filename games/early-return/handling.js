"use strict";

const reach = 133;

function changed() {
  state.floor = physicalFloor(state.scene, state.run);
  state.shop = state.scene === "mart" ? shopObjects(state.run) : [];
  checkpoint();
  refresh();
}

function sceneTargets() {
  const { run, scene, shop } = state;
  const targets = [];
  for (const obj of rootsIn(run, scene).sort((a, b) => a.y - b.y)) {
    targets.push({ obj, point: obj, scale: 1 });
    if (exposed(obj)) for (const child of children(run, obj)) {
      targets.push({ obj: child, parent: obj, point: storedPosition(child, obj), scale: storedScale(obj, child) });
    }
  }
  return targets.concat(shop.map(obj => ({ obj, point: obj, scale: obj.scale })));
}

function objectAt(point) {
  return sceneTargets().reverse().find(target =>
    pointOnObject(point, target.obj, target.point, target.scale));
}

function shelfReach(obj) {
  if (obj.shelf === "firstAid") return { x: 292, y: clamp(obj.y, 404, 580) };
  if (obj.shelf === "snacks") return { x: 1434, y: clamp(obj.y, 375, 708) };
  if (obj.shelf === "cases") return { x: obj.x, y: 367 };
  if (obj.shelf === "foodA" || obj.shelf === "foodB") {
    const y = state.player.y;
    if (y < 495) return { x: obj.x, y: 468 };
    return { x: obj.x, y: 658 };
  }
  return { x: obj.x, y: 348 };
}

function atReach(target) {
  const { obj, parent } = target;
  if (obj.shelf) return shelfReach(obj);
  if (parent?.kind === "desk" || obj.kind === "desk") return { x: 373, y: 421 };
  if (parent?.kind === "shelf" || obj.kind === "shelf") return { x: clamp(target.point.x, 1256, 1446), y: 391 };
  return parent || target.point;
}

function reachable(target) {
  const anchor = atReach(target);
  const outer = target.parent || target.obj;
  if (distance(state.player, anchor) > reach + prop(outer).w * .12) return false;
  if (target.obj.shelf || prop(outer).fixed) return state.floor.visible(state.player, anchor);
  const near = state.floor.destination(anchor);
  return near && state.floor.visible(state.player, near);
}

function approach(target, doIt) {
  standStill();
  if (reachable(target)) return doIt();
  walkTo(atReach(target), { object: target, doIt });
}

function walkTo(point, action = null) {
  const { player, floor } = state;
  const offsets = [{ x: 0, y: 0 }];
  if (action) for (const r of [39, 74, 107]) {
    for (let i = 0; i < 8; i++) offsets.push({ x: r * Math.cos(i * Math.PI / 4), y: r * Math.sin(i * Math.PI / 4) });
  }
  const candidates = offsets.map(offset => floor.destination({ x: point.x + offset.x, y: point.y + offset.y }))
    .filter(goal => goal && (!action || distance(goal, point) < reach))
    .sort((a, b) => distance(player, a) + distance(point, a) * 1.7 - distance(player, b) - distance(point, b) * 1.7);
  for (const goal of candidates) {
    const path = floor.route(player, goal);
    if (!path.length) continue;
    player.path = path;
    state.target = action;
    return;
  }
  state.target = null;
  toast("这里走不过去");
}

function takeObject(target) {
  const { run } = state;
  if (held()) return toast("手里还抱着东西");
  const { obj } = target;
  if (prop(obj).fixed) return toast("置物架固定在墙上");
  let item = obj;
  if (obj.shelf) {
    const stock = run.shelves[obj.shelf];
    if (!stock[obj.goods]) return;
    stock[obj.goods]--;
    const product = products[obj.goods];
    item = supplyObject(run, obj.goods, {}, (product.portions || 1) * (run.storage && !product.medical ? 2 : 1));
  }
  delete item.parent;
  delete item.top;
  item.scene = "hand";
  run.carried = item.id;
  state.hover = null;
  state.lift = 0;
  changed();
  if (obj.shelf) noticeStore();
  else ambience.handle(prop(item).heavy ? "heavy" : "lift");
  toast("拿起" + prop(item).name, 1);
}

function noticeStore() {
  if (state.inStore) return ambience.handle("lift");
  state.inStore = true;
  state.scare = 1.7;
  ambience.scream();
  for (const enemy of state.crowd) {
    enemy.alert = 4;
    enemy.rethink = 0;
    enemy.lastSeen = { x: state.player.x, y: state.player.y };
  }
}

function contact(a, b, gap = 0) {
  return Math.abs(a.x - b.x) < a.w + b.w + gap && Math.abs(a.y - b.y) < a.h + b.h + gap;
}

function footprint(obj, point, scale = 1) {
  const data = prop(obj);
  const twist = Math.abs(Math.sin(obj.angle || 0));
  return { x: point.x, y: point.y - 5,
    w: (data.w * (1 - twist * .23) + data.h * twist * .29) * scale * .41,
    h: (data.h * .23 + data.w * twist * .34) * scale };
}

function insideShelf(point, parent) {
  const { l, r, t, b } = shelfArea(parent);
  return inside(point, [parent.x + l, parent.y + t, parent.x + r, parent.y + b + 13]);
}

function dropPlan(point, target = objectAt(point)) {
  const { run, scene, floor } = state;
  const obj = held();
  const to = target?.parent || target?.obj;
  if (to?.shelf) {
    if (obj.goods && !obj.open && obj.remaining === (products[obj.goods].portions || 1) *
      (run.storage && !products[obj.goods].medical ? 2 : 1) && obj.goods in run.shelves[to.shelf]) {
      return { returnTo: to.shelf, point: target.point, target };
    }
    return { error: "这里是超市货架", point };
  }
  const root = to && prop(to);
  if (root?.rows && !exposed(to)) return { error: "先打开" + root.name, point };
  if (root && (root.rows || root.surface) && insideShelf(point, to)) {
    if (!stashable(obj) && !(to.kind === "desk" && obj.goods && !prop(obj).rows)) return { error: "这件太大，放在地面上吧", point };
    const scale = storedScale(to, obj);
    const { l, r, t, b } = shelfArea(to);
    const rows = root.rows || 1;
    const y = (b - t) / rows;
    const row = clamp(Math.floor((point.y - to.y - t) / y), 0, rows - 1);
    const pos = {
      x: clamp(point.x - to.x, l + prop(obj).w * scale * .35, r - prop(obj).w * scale * .35),
      y: t + y * (row + .85)
    };
    const occupied = children(run, to);
    const limit = shelfSlots(to).length;
    if (occupied.length >= limit || occupied.some(child =>
      Math.abs(child.y - pos.y) < y * .49 && Math.abs(child.x - pos.x) <
        (prop(child).w * storedScale(to, child) + prop(obj).w * scale) * .39)) {
      return { error: "这里已经放了东西，换个空位", point: storedPosition(pos, to), scale };
    }
    return { parent: to, pos, point: storedPosition(pos, to), scale, target };
  }

  const base = footprint(obj, point);
  const wall = !floor.open(point) || !floor.open({ x: point.x - base.w * .65, y: point.y })
    || !floor.open({ x: point.x + base.w * .65, y: point.y });
  if (wall) return { error: "要放在能站稳的地面上", point };
  if (prop(obj).solid && locations[scene].spots.some(s => s.to &&
    contact(base, { x: s.tx, y: s.ty, w: 23, h: 27 }))) {
    return { error: "给门口留条路", point };
  }
  if (prop(obj).solid && contact(base, { ...state.player, w: 15, h: 10 })) {
    return { error: "退半步再放", point };
  }
  if (obj.f !== rug && rootsIn(run, scene).some(other => other.f !== rug &&
    contact(base, footprint(other, other), -4))) {
    return { error: "这里已经放了东西", point };
  }
  return { point };
}

function placeObject(point) {
  const { run, scene } = state;
  const obj = held();
  if (!obj) return;
  const plan = dropPlan(point);
  if (plan.error) return toast(plan.error, 1.3);
  const put = () => {
    if (held() !== obj) return;
    const place = dropPlan(point);
    if (place.error) return toast(place.error, 1.3);
    run.carried = null;
    if (place.returnTo) {
      run.shelves[place.returnTo][obj.goods]++;
      deleteObject(run, obj);
    } else {
      Object.assign(obj, place.pos || place.point);
      if (place.parent) {
        obj.parent = place.parent.id;
        delete obj.scene;
      } else obj.scene = scene;
    }
    state.drop = { ...place.point, age: 0, heavy: prop(obj).heavy };
    state.hover = null;
    ambience.handle(prop(obj).heavy ? "heavy" : "drop");
    changed();
  };
  if (plan.target) return approach(plan.target, put);
  standStill();
  if (distance(state.player, point) <= reach && state.floor.visible(state.player, point)) return put();
  walkTo(point, { drop: point, doIt: put });
}

function unpackToHand() {
  const { run } = state;
  if (held()) return toast("先放下手里的东西");
  const obj = run.objects.findLast(obj => obj.scene === "pack");
  if (!obj) return toast("背包是空的");
  takeObject({ obj, point: obj });
}

function packHeld() {
  const { run } = state;
  const obj = held();
  if (!obj?.goods || children(run, obj).length || obj.open) return toast("背包只能装小件或没拆的补给箱");
  const used = packingSize(run);
  if (used + products[obj.goods].size > capacity(run)) return toast("背包满了");
  obj.scene = "pack";
  run.carried = null;
  ambience.handle("lid");
  changed();
  toast("装进背包 " + packingSize(run) + "/" + capacity(run), 1.1);
}

function rotateHeld() {
  const obj = held();
  if (!obj) return;
  if (prop(obj).rows || prop(obj).solid || prop(obj).surface) return toast("这件要保持正放");
  obj.angle = (obj.angle + Math.PI / 12) % (Math.PI * 2);
  checkpoint();
}

function activeVerb(obj) {
  if (!obj || obj.shelf) return null;
  const { rows, exposed } = prop(obj);
  if (obj.f === 5) return "看电视";
  if (obj.f === 2) return obj.on ? "关灯" : "开灯";
  if (obj.f === 0 || obj.kind === "stool") return "坐下";
  if (obj.f === 3) return "看看绿萝";
  if (obj.f === 6) return "捏一下";
  if (obj.f === 7) return "翻书";
  if (obj.kind === "mop") return "擦地";
  if (obj.kind === "broom") return "扫地";
  if (rows && !exposed) return obj.open ? "合上" : obj.goods ? "拆箱" : "打开";
  if (obj.goods) return products[obj.goods].medical ? "使用" : products[obj.goods].drink ? "喝一口" : "吃一份";
  if (obj.kind === "rag") return "掸一掸";
  if (obj.kind === "cleaner") return "摇一摇";
  if (obj.kind === "paper") return "拽一截";
  return null;
}

function useObject(obj) {
  if (!obj || obj.shelf) return;
  const { run, player } = state;
  const kind = prop(obj);
  if (obj.f === 5) {
    if (obj.scene === "hand") return toast("先把电视放稳");
    return openTV(obj);
  }
  if (obj.f === 2) {
    obj.on = !obj.on;
    ambience.handle("switch");
  } else if (obj.f === 0 || obj.kind === "stool") {
    if (obj.scene === "hand") return toast("先把它放稳");
    state.sitting = { x: obj.x, y: obj.y + 12 };
    state.stamina = Math.min(1, state.stamina + .3);
    ambience.handle("heavy");
    return toast("坐一会儿，缓口气。");
  } else if (obj.f === 3 || obj.f === 6 || obj.f === 7 || ["rag", "cleaner", "paper"].includes(obj.kind)) {
    const lines = { 3: "土还有些湿。", 6: "小熊发出一声闷响。", 7: "书里夹着一张上学期的车票。",
      rag: "抖下来一阵灰。", cleaner: "瓶底的液体晃了两下。", paper: "边缘已经受潮了。" };
    state.drop = { x: player.x, y: player.y - 16, age: 0, heavy: false };
    ambience.handle("lift");
    return toast(lines[obj.f ?? obj.kind], 1.5);
  } else if (["mop", "broom"].includes(obj.kind)) {
    if (obj.scene !== "hand") return toast("先拿起" + kind.name);
    run.clean ||= {};
    const marks = run.clean[state.scene] ||= [];
    if (marks.length >= 28) marks.shift();
    marks.push({ x: player.x + (player.dx || 0) * 42, y: player.y + player.dy * 24 });
    state.drop = { ...marks.at(-1), age: 0, heavy: false };
    ambience.handle("sweep");
  } else if (kind.rows && !kind.exposed) {
    if (obj.scene === "hand") return toast("先把它放下，再动盖子");
    if (obj.goods && !obj.split) {
      const slots = shelfSlots(obj);
      const unit = products[obj.goods].unpack;
      for (let i = 0; i < obj.remaining; i++) {
        const slot = slots[i % slots.length];
        supplyObject(run, unit, { parent: obj.id, x: slot.x, y: slot.y - Math.floor(i / slots.length) * 15 }, 1);
      }
      obj.remaining = 0;
      obj.split = true;
    }
    obj.open = !obj.open;
    ambience.handle("lid");
  } else if (obj.goods) {
    if (obj.scene !== "hand") return toast("先拿到手里");
    return products[obj.goods].medical ? heal() : eatObject(obj);
  }
  changed();
}

function eatObject(obj) {
  const { run } = state;
  const item = products[obj.goods];
  if (!obj.remaining) return;
  run.ration[item.drink ? "drink" : "food"] = true;
  run.health = Math.min(3, run.health + (item.heal || 0));
  if (item.energy) {
    run.energized = true;
    state.stamina = 1;
    state.tired = false;
  }
  if (--obj.remaining === 0) deleteObject(run, obj);
  ambience.handle(item.drink ? "drink" : "lift");
  changed();
  toast(item.name + (obj.remaining ? "　还剩 " + obj.remaining + " 份" : item.drink ? "　喝完了" : "　吃完了"), 1.5);
}

function tidy() {
  if (!safeScene(state.scene) || held()) return toast("空着手才能整理");
  const { player, run, scene } = state;
  const hover = state.hover?.parent || state.hover?.obj;
  const near = rootsIn(run, scene).filter(obj => (prop(obj).rows || prop(obj).surface) && exposed(obj) && reachable({ obj, point: obj }))
    .sort((a, b) => distance(player, a) - distance(player, b));
  const choices = near.includes(hover) ? [hover] : near;
  const target = choices.find(obj => children(run, obj).length);
  if (target) {
    const slots = shelfSlots(target);
    children(run, target).sort((a, b) => prop(a).name.localeCompare(prop(b).name, "zh-CN"))
      .forEach((item, i) => Object.assign(item, slots[i] || { x: slots[i % slots.length].x, y: slots[i % slots.length].y - 15 }, { angle: 0 }));
    ambience.handle("lift");
    changed();
    return toast(prop(target).name + "里的物品摆齐了");
  }

  const loose = rootsIn(run, scene).filter(obj => (obj.goods || stashable(obj)) && !prop(obj).rows &&
    distance(player, obj) <= 208).sort((a, b) => a.y - b.y);
  if (!loose.length) return toast("走到开着的柜子、箱子或散落的物品旁整理");
  for (const obj of loose) {
    const point = { x: Math.round(obj.x / 48) * 48, y: Math.round(obj.y / 28) * 28 };
    if (!state.floor.open(point)) continue;
    if (rootsIn(run, scene).some(other => other !== obj && other.f !== rug &&
      contact(footprint(obj, point), footprint(other, other)))) continue;
    Object.assign(obj, point, { angle: 0 });
  }
  ambience.handle("lift");
  changed();
  toast("把脚边的东西摆整齐了");
}
