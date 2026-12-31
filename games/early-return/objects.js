"use strict";

const closetProps = {
  cabinet: { name: "保洁铁柜", w: 176, h: 237, art: 0, opened: 1, rows: 3, solid: true, heavy: true },
  crate: { name: "木板收纳箱", w: 142, h: 108, art: 3, opened: 2, rows: 2, heavy: true },
  mop: { name: "旧拖把", w: 88, h: 116, art: 4 },
  broom: { name: "扫帚", w: 83, h: 108, art: 5 },
  bucket: { name: "搪瓷水桶", w: 78, h: 79, art: 6, rows: 1, exposed: true },
  cleaner: { name: "半瓶清洁剂", w: 52, h: 63, art: 7 },
  rag: { name: "旧抹布", w: 59, h: 39, art: 8 },
  paper: { name: "卫生纸", w: 50, h: 50, art: 9 },
  caddy: { name: "保洁工具篮", w: 103, h: 72, art: 10, rows: 1, exposed: true },
  stool: { name: "矮木凳", w: 90, h: 79, art: 11, surface: true, heavy: true },
  desk: { name: "宿舍书桌", w: 261, h: 85, surface: true, fixed: true },
  shelf: { name: "宿舍置物架", w: 218, h: 177, rows: 3, exposed: true, fixed: true, art: "roomShelf" }
};

const furnitureProps = furnishings.map((item, index) => ({
  name: item.name, w: item.width, h: item.height, furniture: index,
  solid: [0, 4, 7].includes(index), heavy: [0, 4, 5, 7].includes(index),
  rows: index === 4 ? 2 : index === 7 ? 3 : 0, exposed: index === 7,
  surface: index === 2 || index === 5 || index === 7
}));

const supplyProps = Object.fromEntries(goods.map(item => {
  const size = item.unpack ? 104 : 47 + item.size * 7 + (item.id === "rice" ? 10 : 0);
  return [item.id, { name: item.name, w: size, h: size, rows: item.unpack ? 2 : 0 }];
}));

function prop(obj) {
  return obj.f !== undefined ? furnitureProps[obj.f] : obj.goods ? supplyProps[obj.goods] : closetProps[obj.kind];
}

function createObject(run, data) {
  const obj = { id: "o" + (++run.objectSeq), x: 0, y: 0, angle: 0, ...data };
  run.objects.push(obj);
  return obj;
}

function children(run, obj) {
  return run.objects.filter(item => item.parent === obj.id);
}

function objIn(run, obj) {
  while (obj.parent) {
    obj = run.objects.find(item => item.id === obj.parent);
    if (!obj) return null;
  }
  return obj.scene;
}

function supplyObject(run, goods, location, remaining) {
  const product = products[goods];
  return createObject(run, { goods, remaining: remaining ?? (product.portions || 1), ...location });
}

function physicalSave(run) {
  if (run.objects) {
    addDesk(run);
    return run;
  }
  run.objects = [];
  run.objectSeq = 0;
  run.carried = null;
  run.pack = [];
  run.ration = {};
  const shelf = createObject(run, { kind: "shelf", scene: "room", x: 1351, y: 318, open: true });
  createObject(run, { kind: "crate", scene: "room", x: 1429, y: 693, open: true });
  addDesk(run);

  const junk = [
    ["cabinet", 363, 424], ["cabinet", 1094, 460], ["crate", 1288, 572], ["crate", 407, 621],
    ["mop", 225, 540], ["broom", 273, 528], ["bucket", 373, 549], ["cleaner", 491, 497],
    ["rag", 518, 565], ["paper", 514, 642], ["caddy", 607, 516], ["stool", 699, 536],
    ["broom", 765, 446], ["rag", 869, 517], ["bucket", 933, 590], ["cleaner", 1019, 559],
    ["paper", 1155, 594], ["mop", 1389, 512], ["stool", 1417, 643], ["rag", 1217, 693],
    ["caddy", 271, 721], ["paper", 360, 747], ["cleaner", 550, 747], ["bucket", 1087, 755],
  ];
  const containers = junk.slice(0, 4).map(([kind, x, y], i) =>
    createObject(run, { kind, x, y, scene: "closet", open: i === 0 || i === 2 }));
  junk.slice(4).forEach(([kind, x, y], i) =>
    createObject(run, { kind, x, y, scene: "closet", angle: [0, -.18, .1, -.08][i % 4] }));
  for (const [i, parts] of [["rag", "cleaner", "paper"], ["paper", "rag", "cleaner", "paper"],
    ["rag", "paper"], ["rag", "paper", "rag"]].entries()) {
    for (const [slot, kind] of parts.entries()) {
      const offset = shelfSlots(containers[i])[slot];
      createObject(run, { kind, parent: containers[i].id, ...offset });
    }
  }
  const existing = (run.placed || []);
  const keep = new Set([5, 1, ...(run.owned || []), ...existing.map(item => item.id)]);
  for (const f of keep) {
    if (!furnishings[f]) continue;
    const saved = existing.find(item => item.id === f);
    const defaults = [[1050, 683], [873, 625], [513, 507], [597, 415], [1065, 413],
      [839, 441], [1188, 464], [1261, 486]][f];
    createObject(run, { f, scene: "room", x: saved?.x ?? defaults[0], y: saved?.y ?? defaults[1],
      open: f === 7, on: f === 2, comfort: f !== 5 || !!saved });
  }
  let slot = 0;
  for (const [goods, n] of Object.entries(run.pantry || {})) {
    if (!products[goods] || !n) continue;
    const unit = products[goods].unpack || goods;
    const portions = products[unit].portions || 1;
    for (let i = 0; i < n; i += portions) {
      const point = shelfSlots(shelf)[slot];
      const location = point ? { parent: shelf.id, ...point } :
        { scene: "room", x: 481 + (slot - 12) % 14 * 62, y: 460 + Math.floor((slot - 12) / 14) % 7 * 43 };
      supplyObject(run, unit, location, Math.min(portions, n - i));
      slot++;
    }
  }
  delete run.pantry;
  delete run.placed;
  delete run.owned;
  return run;
}

function addDesk(run) {
  if (!run.objects.some(obj => obj.kind === "desk")) {
    createObject(run, { kind: "desk", scene: "room", x: 286, y: 299 });
  }
}

function shelfArea(obj) {
  const { w, h, rows, fixed, surface } = prop(obj);
  if (obj.kind === "desk") return { l: -w * .42, r: w * .45, t: -h + 13, b: -h + 63 };
  if (fixed) return { l: -w * .43, r: w * .43, t: -h + 8, b: -h + 175 };
  if (obj.kind === "cabinet" || (obj.f !== undefined && rows)) {
    return { l: -w * .31, r: w * .31, t: -h * .80, b: -h * .11 };
  }
  if (rows) return { l: -w * .36, r: w * .36, t: -h * .64, b: -h * .28 };
  if (surface) return { l: -w * .30, r: w * .30, t: -h * .84, b: -h * .57 };
  return null;
}

function shelfSlots(obj) {
  const { l, r, t, b } = shelfArea(obj);
  const { rows, w } = prop(obj);
  const cols = obj.goods ? 3 : w >= 120 ? 4 : w >= 75 ? 3 : 2;
  return Array.from({ length: cols * (rows || 1) }, (_, i) => ({
    x: l + (r - l) / cols * (i % cols + .5),
    y: t + (b - t) / (rows || 1) * (Math.floor(i / cols) + .85)
  }));
}

function storedPosition(obj, parent, p = parent) {
  return { x: p.x + obj.x, y: p.y + obj.y };
}

function storedScale(parent, obj) {
  if (parent.kind === "desk") return .83;
  if (parent.kind === "shelf") return .72;
  if (parent.kind === "cabinet") return .61;
  if (parent.f !== undefined) return .52;
  return obj.goods && products[obj.goods].size <= 2 ? .5 : .46;
}

function exposed(obj) {
  return !prop(obj).rows || prop(obj).exposed || obj.open;
}

function stashable(obj) {
  if (obj.goods) return !products[obj.goods].unpack && products[obj.goods].size <= 3;
  return ["rag", "paper", "cleaner"].includes(obj.kind) || [3, 6].includes(obj.f);
}

function packingSize(run) {
  return run.objects.reduce((n, obj) => n + (obj.scene === "pack" ? products[obj.goods].size : 0), 0);
}

function objectShape(obj, p = obj, scale = 1, angle = obj.angle || 0) {
  const { w, h } = prop(obj);
  const px = p.x;
  const py = p.y;
  const cy = -h * scale / 2;
  const rw = w * scale / 2;
  const rh = h * scale / 2;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return [[-rw, -rh], [rw, -rh], [rw, rh], [-rw, rh]].map(([x, y]) =>
    ({ x: px + x * cos - y * sin, y: py + cy + x * sin + y * cos }));
}

function pointOnObject(point, obj, position = obj, scale = 1, angle = obj.angle || 0) {
  const { w, h } = prop(obj);
  const x = point.x - position.x;
  const y = point.y - position.y + h * scale / 2;
  return Math.abs(x * Math.cos(angle) + y * Math.sin(angle)) < w * scale * .46 &&
    Math.abs(-x * Math.sin(angle) + y * Math.cos(angle)) < h * scale * .46;
}

function objectBlock(obj) {
  const { w, h } = prop(obj);
  return [obj.x - w * .39, obj.y - h * .24, obj.x + w * .39, obj.y + 10];
}

function rootsIn(run, scene) {
  return run.objects.filter(obj => obj.scene === scene && !obj.parent);
}

function physicalFloor(scene, run) {
  return floorPlan(scene, rootsIn(run, scene).filter(obj => prop(obj).solid).map(objectBlock));
}

function placedCount(run) {
  return run.objects.filter(obj => obj.f !== undefined && obj.comfort && objIn(run, obj) === "room").length;
}

function stockObjects(run, include = "home") {
  return run.objects.filter(obj => {
    if (!obj.goods || !obj.remaining) return false;
    const scene = objIn(run, obj);
    if (include === "trip") return scene === "pack" || scene === "hand";
    return scene === "room" || scene === "closet" || (include === "all" && ["hand", "pack"].includes(scene));
  });
}

function objectStock(objects) {
  const stock = {};
  for (const obj of objects) {
    const key = products[obj.goods].unpack || obj.goods;
    stock[key] = (stock[key] || 0) + obj.remaining;
  }
  return stock;
}

function deleteObject(run, obj) {
  run.objects = run.objects.filter(item => item !== obj);
  if (run.carried === obj.id) run.carried = null;
}

function held(run = state.run) {
  return run.objects.find(obj => obj.id === run.carried);
}

const shopDisplays = {
  foodA: [[448, 530, 36, 7], [448, 599, 36, 7]],
  foodB: [[1010, 530, 36, 7], [1010, 599, 36, 7]],
  waterA: [[515, 169, 37, 6], [515, 222, 37, 6], [515, 272, 37, 6]],
  dairy: [[746, 169, 37, 6], [746, 222, 37, 6], [746, 272, 37, 6]],
  waterB: [[973, 169, 37, 6], [973, 222, 37, 6], [973, 272, 37, 6]],
  firstAid: [[119, 453, 39, 3], [119, 510, 39, 3], [119, 566, 39, 3]],
  cases: [[1254, 301, 73, 3], [1270, 247, 73, 3]],
  snacks: [[1543, 201, 41, 2], [1537, 275, 41, 2], [1529, 350, 41, 2],
    [1521, 431, 41, 2], [1515, 510, 41, 2], [1506, 589, 41, 2], [1497, 675, 41, 2]]
};

function shopObjects(run) {
  const result = [];
  for (const [shelf, rows] of Object.entries(shopDisplays)) {
    const stock = run.shelves[shelf];
    const layout = rows.flatMap(([x, y, spacing, count]) => Array.from({ length: count },
      (_, i) => ({ x: x + i * spacing, y, spacing })));
    const items = displayOrder(stock, layout.length);
    for (const [i, goods] of items.entries()) {
      const { x, y, spacing } = layout[i];
      result.push({ id: shelf + i, goods, shelf, x, y, scale: Math.min(1, (spacing + 9) / supplyProps[goods].w) });
    }
  }
  return result;
}
