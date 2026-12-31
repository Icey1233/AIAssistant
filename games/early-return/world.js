"use strict";

// Scene coordinates refer to the soles of a character on a 1672 × 941 painting.
// Each hotspot separates its marker from a reachable point on the floor.
const locations = {
  room: {
    name: "602 宿舍",
    floor: [264, 318, 1550, 837],
    walls: [[240, 255, 454, 393], [1126, 240, 1610, 361], [1474, 460, 1630, 704]],
    spots: [
      { id: "bed", label: "睡到明晚", icon: "moon", x: 148, y: 513, tx: 306, ty: 550, r: 154 },
      { id: "closetDoor", label: "保洁储藏间", icon: "up", x: 1577, y: 411, tx: 1440, ty: 417, r: 104, to: "closet" },
      { id: "out", label: "去庭院", icon: "down", x: 837, y: 810, tx: 837, ty: 797, r: 135, to: "yard" }
    ]
  },
  closet: {
    name: "保洁储藏间",
    floor: [120, 342, 1548, 842],
    walls: [],
    spots: [
      { id: "backRoom", label: "返回 602", icon: "down", x: 836, y: 816, tx: 836, ty: 803, r: 105, to: "room" }
    ]
  },
  yard: {
    name: "宿舍楼下",
    floor: [123, 361, 1545, 813],
    walls: [[0, 240, 247, 408], [1487, 239, 1672, 422],
      [337, 550, 663, 674], [1015, 550, 1338, 674]],
    spots: [
      { id: "back", label: "返回 602", icon: "home", x: 405, y: 244, tx: 405, ty: 388, r: 144, to: "room" },
      { id: "dump", label: "丢进垃圾桶", icon: "stock", x: 1134, y: 309, tx: 1132, ty: 412, r: 103 },
      { id: "parcel", label: "拆快递", item: 11, x: 945, y: 239, tx: 940, ty: 388, r: 143 },
      { id: "in", label: "进入超市", icon: "up", x: 1350, y: 244, tx: 1350, ty: 388, r: 146, to: "mart" }
    ]
  },
  mart: {
    name: "校园超市",
    floor: [117, 335, 1450, 803],
    walls: [[0, 210, 273, 668], [393, 494, 720, 636], [957, 494, 1283, 636]],
    spots: [
      { id: "crate", label: "搜家具箱", item: 11, x: 1337, y: 114, tx: 1330, ty: 364, r: 98 },
      { id: "leave", label: "离开超市", icon: "down", x: 831, y: 796, tx: 831, ty: 769, r: 130, to: "yard" }
    ]
  }
};

const furnishings = [
  { name: "南瓜沙发", width: 151, height: 151 },
  { name: "星月地毯", width: 229, height: 165 },
  { name: "暖光小夜灯", width: 127, height: 127 },
  { name: "绿萝", width: 100, height: 100 },
  { name: "薄荷小冰箱", width: 155, height: 155 },
  { name: "老电视", width: 110, height: 110 },
  { name: "小熊玩偶", width: 96, height: 96 },
  { name: "漫画书柜", width: 158, height: 158 }
];
const rug = 1;

function newRun() {
  return {
    night: 1, health: 3, pantry: { kit: 1 }, shelves: stockStore(),
    owned: [rug], placed: [], taken: [],
    storage: false, anomaly: false, visitor: false
  };
}

function restBonus(run) {
  const count = placedCount(run);
  return count >= 5 ? 2 : count >= 2 ? 1 : 0;
}

function openParcel(run, spot) {
  run.taken.push(spot.id);
  if (spot.id === "parcel" && run.anomaly && !run.storage) {
    run.storage = true;
    return "寄件人是明天的我……背包扩至 24 格，之后搜到的食水翻倍";
  }

  const f = [2, 0, 3, 4, 6, 7].find(id => !run.objects.some(obj => obj.f === id));
  const point = state.floor.destination({ x: state.player.x + 100, y: state.player.y + 37 });
  const location = { ...(point || state.player), scene: state.scene };
  if (f !== undefined) {
    createObject(run, { x: location.x, y: location.y, scene: location.scene, f, comfort: true, on: f === 2 });
    return "包裹里是" + furnishings[f].name + "。拿起来带走。";
  }
  supplyObject(run, "kit", { x: location.x, y: location.y, scene: location.scene });
  return "包裹里有一个急救包";
}

const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const safeScene = scene => scene === "room" || scene === "closet";

function nearSpot(player, spot) {
  return Math.hypot(spot.tx - player.x, spot.ty - player.y) <= spot.r;
}

function inside(p, [x1, y1, x2, y2]) {
  return p.x >= x1 && p.x <= x2 && p.y >= y1 && p.y <= y2;
}

// Parametric segment vs. the two slabs of an axis-aligned obstacle.
function crosses(a, b, [left, top, right, bottom]) {
  let enter = 0;
  let exit = 1;
  for (const [origin, delta, low, high] of [
    [a.x, b.x - a.x, left, right], [a.y, b.y - a.y, top, bottom]
  ]) {
    if (delta === 0) {
      if (origin < low || origin > high) return false;
      continue;
    }
    const first = (low - origin) / delta;
    const last = (high - origin) / delta;
    enter = Math.max(enter, Math.min(first, last));
    exit = Math.min(exit, Math.max(first, last));
    if (enter > exit) return false;
  }
  return true;
}

// Only a handful of obstacles per room. Rebuild the corner graph when furniture moves.
function floorPlan(scene, obstacles) {
  const { floor, walls } = locations[scene];
  const blocks = walls.concat(obstacles);
  const open = p => inside(p, floor) && !blocks.some(block => inside(p, block));
  const visible = (a, b) => !blocks.some(block => crosses(a, b, block));
  const corners = [];
  for (const [x1, y1, x2, y2] of blocks) {
    for (const x of [x1 - 2, x2 + 2]) {
      for (const y of [y1 - 2, y2 + 2]) {
        if (open({ x, y })) corners.push({ x, y });
      }
    }
  }
  const links = corners.map(a => corners.filter(b => b !== a && visible(a, b)));

  function route(start, goal) {
    if (!open(goal)) return [];
    if (visible(start, goal)) return [goal];
    const queue = corners.filter(c => visible(start, c)).map(c => ({
      node: c, cost: distance(start, c), path: [c]
    }));
    const seen = new Set();
    while (queue.length) {
      queue.sort((a, b) => a.cost - b.cost);
      const next = queue.shift();
      if (next.node === goal) return next.path;
      if (seen.has(next.node)) continue;
      seen.add(next.node);
      const neighbors = links[corners.indexOf(next.node)];
      const options = visible(next.node, goal) ? [goal] : neighbors;
      for (const point of options) {
        if (seen.has(point)) continue;
        queue.push({ node: point, cost: next.cost + distance(next.node, point), path: next.path.concat(point) });
      }
    }
    return [];
  }

  function destination(p) {
    const [left, top, right, bottom] = floor;
    const target = { x: clamp(p.x, left, right), y: clamp(p.y, top, bottom) };
    if (open(target)) return target;
    let best = null;
    let shortest = Infinity;
    for (const [x1, y1, x2, y2] of blocks) {
      if (!inside(target, [x1, y1, x2, y2])) continue;
      for (const edge of [{ x: x1 - 1 }, { x: x2 + 1 }, { y: y1 - 1 }, { y: y2 + 1 }]) {
        const candidate = { ...target, ...edge };
        if (open(candidate) && distance(target, candidate) < shortest) {
          shortest = distance(target, candidate);
          best = candidate;
        }
      }
    }
    return best;
  }
  return { open, visible, route, destination };
}

function walker(x, y, kind) {
  return { x, y, kind, dx: 0, dy: 1, phase: 0, moving: false, path: [] };
}

function infected(x, y, kind, patrolX, patrolY) {
  return { ...walker(x, y, kind), patrol: [{ x, y }, { x: patrolX, y: patrolY }],
    leg: 1, alert: 0, lastSeen: null, rethink: 0, stun: 0 };
}

function spawn(scene, night) {
  if (safeScene(scene)) return [];
  if (scene === "yard") {
    const crowd = [infected(1085, 748, 1, 794, 464)];
    if (night >= 2) crowd.push(infected(845, 494, 2, 770, 700));
    if (night >= 5) crowd.push(infected(565, 490, 1, 312, 678));
    return crowd;
  }
  const crowd = [infected(335, 410, 2, 803, 390)];
  if (night >= 2) crowd.push(infected(1388, 440, 1, 1390, 680));
  if (night >= 6) crowd.push(infected(735, 495, 1, 400, 386));
  return crowd;
}

function follow(actor, pace, dt) {
  actor.moving = false;
  let travel = pace * dt;
  while (actor.path.length && travel > 0) {
    const point = actor.path[0];
    const length = distance(actor, point);
    if (length > 0) {
      const step = Math.min(travel, length);
      actor.dx = (point.x - actor.x) / length;
      actor.dy = (point.y - actor.y) / length;
      actor.x += actor.dx * step;
      actor.y += actor.dy * step;
      actor.moving = true;
      actor.phase += step / 13;
      travel -= step;
    }
    if (length < .001 || travel > 0) {
      actor.x = point.x;
      actor.y = point.y;
      actor.path.shift();
    } else break;
  }
}

function hunt(state, dt) {
  const { crowd, player, run, floor, sprinting } = state;
  const perception = 304 + Math.min(96, 22 * (run.night - 1));
  const seen = crowd.some(z => z.stun <= 0 && distance(z, player) < perception && floor.visible(z, player));
  for (const z of crowd) {
    z.stun = Math.max(0, z.stun - dt);
    z.alert = Math.max(0, z.alert - dt);
    z.rethink -= dt;
    if (z.stun > 0) {
      z.moving = false;
      continue;
    }
    const close = distance(z, player) < perception;
    const hears = sprinting && distance(z, player) < 480;
    const linked = run.night >= 3 && seen;
    if (linked || hears || (close && floor.visible(z, player))) {
      if (!z.alert) z.rethink = 0;
      z.alert = run.night >= 2 ? 4 : 2.25;
      z.lastSeen = { x: player.x, y: player.y };
    }
    if (z.rethink <= 0) {
      if (distance(z.patrol[z.leg], z) < 6) z.leg = 1 - z.leg;
      z.path = floor.route(z, z.alert ? z.lastSeen : z.patrol[z.leg]);
      z.rethink = z.alert ? .16 : .52;
    }
    const speed = z.alert ? Math.min(224, 108 + run.night * 12) : 43;
    follow(z, speed, dt);
  }
}
