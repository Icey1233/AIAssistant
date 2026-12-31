"use strict";

const view = document.getElementById("view");
const ctx = view.getContext("2d");
const width = view.width;
const height = view.height;
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
const illustrations = {};
const glyphs = {
  bag: "M4 21V10Q4 5 10 5H14Q20 5 20 10V21ZM9 5V2H15V5M7 21V14H17V21M7 10H17",
  stock: "M3 6H21V21H3ZM2 3H22V7H2ZM9 12H15",
  play: "M5 2 L22 12 L5 22Z",
  heart: "M12 22 L2 12 Q-2 1 7 2 Q10 2 12 6 Q14 2 17 2 Q26 1 22 12Z",
  bolt: "M13 1H21L14 9H20L5 24L10 14H4Z",
  moon: "M16 1C2 2 1 17 11 22 C16 24 22 20 23 16 C11 19 8 8 16 1",
  sound: "M3 9H7L12 5V19L7 15H3Z M16 8Q20 12 16 16M19 4Q27 12 19 20",
  mute: "M3 9H7L12 5V19L7 15H3Z M16 9L22 15 M16 15L22 9",
  headphones: "M2 16V12C2 0 22 0 22 12V16 M3 14Q4 12 7 13V21Q2 21 3 17Z M21 14Q20 12 17 13V21Q22 21 21 17Z",
  guide: "M12 6Q6 3 2 5V19Q7 17 12 20Q17 17 22 19V5Q18 3 12 6V20 M5 9L9 10M5 13L9 14M15 10L19 9M15 14L19 13",
  restart: "M4 10A8.5 8.5 0 1 1 5 18 M4 4V10H10",
  full: "M3 9V3H9M15 3H21V9M21 15V21H15M9 21H3V15",
  shrink: "M3 9H9V3M15 3V9H21M21 15H15V21M9 21V15H3",
  pause: "M6 4H9V20H6Z M15 4H18V20H15Z",
  close: "M5 5L19 19M5 19L19 5",
  home: "M2 11L12 3L22 11M5 10V21H10V15H14V21H19V10",
  down: "M5 7L12 13L19 7M5 13L12 19L19 13",
  up: "M5 17L12 11L19 17M5 11L12 5L19 11",
  run: "M7 8L13 6L16 11H21M14 6L10 13L16 15L14 22M10 13L7 18H2 M16 2a1.5 1.5 0 1 1 -.01 0"
};

function glyph(c, name, x, y, size, color) {
  c.save();
  c.translate(x, y);
  c.scale(size / 24, size / 24);
  c.lineCap = "round";
  c.lineJoin = "round";
  c.fillStyle = c.strokeStyle = color;
  c.lineWidth = 2.1;
  const path = new Path2D(glyphs[name]);
  if (["heart", "play", "moon", "bolt", "pause"].includes(name)) c.fill(path);
  else c.stroke(path);
  c.restore();
}

// Generate one ragged mask for the title brushstrokes and reuse it across the UI.
function makeBrush() {
  const brush = document.createElement("canvas");
  brush.width = 680;
  brush.height = 156;
  const b = brush.getContext("2d");
  for (let i = 0; i < 850; i++) {
    const y = 5 + Math.random() * 144;
    const taper = Math.abs(y - 76) / 75;
    const left = 24 + taper * 57 + Math.random() * 26 - y * .13;
    const right = 656 - taper * 45 - Math.random() * 36 - y * .11;
    const streak = Math.random() < .13 ? Math.random() * 53 : 0;
    b.globalAlpha = streak ? .52 : .93;
    b.strokeStyle = "white";
    b.lineWidth = streak ? 1.8 : 5;
    b.beginPath();
    b.moveTo(left - streak, y + 3);
    b.quadraticCurveTo(230, y - 8, right + streak, y - 2);
    b.stroke();
  }
  b.globalCompositeOperation = "destination-out";
  b.globalAlpha = .48;
  for (let i = 0; i < 1100; i++) {
    b.fillRect(Math.random() * 680, Math.random() * 156, Math.random() * 3, Math.random() * 2);
  }
  document.documentElement.style.setProperty("--brush", "url(" + brush.toDataURL() + ")");
}

const icons = {};
function paintIcons(root = document) {
  for (const el of root.querySelectorAll("i[data-icon]")) {
    const name = el.dataset.icon;
    if (!icons[name]) {
      const buffer = document.createElement("canvas");
      buffer.height = buffer.width = 112;
      glyph(buffer.getContext("2d"), name, 4, 4, 104, "black");
      icons[name] = "url(" + buffer.toDataURL() + ")";
    }
    el.style.setProperty("--icon", icons[name]);
  }
  for (const el of root.querySelectorAll("[data-item]")) {
    const id = Number(el.dataset.item);
    el.style.backgroundPosition = (id % 4) * 100 / 3 + "% " + Math.floor(id / 4) * 50 + "%";
  }
}

async function loadArt() {
  makeBrush();
  paintIcons();
  await Promise.all(["room", "yard", "mart", "closet", "cast", "stuff", "supplies", "closet-props"].map(async name => {
    const img = new Image();
    img.src = "./art/" + name + ".webp";
    await img.decode();
    illustrations[name] = img;
  }));
  document.documentElement.style.setProperty("--goods", "url(" + illustrations.supplies.src + ")");
}

// Both atlases use four columns of 362px square transparent cells.
function sprite(atlas, index, x, y, w, h) {
  const side = atlas.naturalWidth / 4;
  ctx.drawImage(atlas, (index % 4) * side, Math.floor(index / 4) * side,
    side, side, x, y, w, h);
}

function glow(x, y, radius, color) {
  const light = ctx.createRadialGradient(x, y, 0, x, y, radius);
  light.addColorStop(0, color);
  light.addColorStop(1, "transparent");
  ctx.fillStyle = light;
  ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
}

function oval(x, y, rx, ry, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, 0, 2 * Math.PI);
  ctx.fill();
}

const drops = Array.from({length: 430}, () => ({
  x: Math.random() * 2030, y: Math.random() * 1140,
  speed: 750 + Math.random() * 700, size: 9 + Math.random() * 26
}));
function rain(time, count) {
  if (reducedMotion) return;
  ctx.lineWidth = 1.35;
  ctx.strokeStyle = "#a9e6ff47";
  ctx.beginPath();
  for (let i = 0; i < count; i++) {
    const d = drops[i];
    const y = ((d.y + time * d.speed) % 1140) - 70;
    const x = (d.x + 120 - y * .17) % 1920;
    ctx.moveTo(x, y);
    ctx.lineTo(x - d.size * .17, y + d.size);
  }
  ctx.stroke();
  ctx.lineWidth = 1.6;
  for (let i = 0; i < 20; i++) {
    const phase = (time * 1.6 + i * .236) % 1;
    const d = drops[i];
    ctx.strokeStyle = "rgba(167,214,239," + .29 * (1 - phase) + ")";
    ctx.beginPath();
    ctx.ellipse(d.x % 1640, 440 + d.y % 373, 1 + 15 * phase, 1 + 4 * phase, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
}

function drawCover(time) {
  ctx.clearRect(0, 0, width, height);
  if (reducedMotion) return;
  rain(time, 275);
  ctx.globalCompositeOperation = "lighter";
  const flash = Math.max(0, 1 - Math.abs((time % 15) - 9) * 1.6);
  glow(860, 142, 875, "rgba(62,143,197," + flash * .56 + ")");
  glow(1048, 694, 87, "rgba(254,185,92," + (.19 + .08 * Math.sin(time * 4)) + ")");
  ctx.globalCompositeOperation = "source-over";
}

function drawActor(a, time, state) {
  const moving = a.moving && !reducedMotion;
  const step = moving ? Math.sin(a.phase) : 0;
  const breath = Math.sin(time * 3 + a.kind * 2) * 1.5;
  const size = a.kind === 2 ? 131 : 125;
  const side = Math.abs(a.dx) > .52;
  const frame = side ? (step > 0 ? 1 : 3) : (a.dy < 0 ? 2 : 0);
  oval(a.x, a.y, 48, 13, "#05081155");
  oval(a.x, a.y - 1, 34, 9, "#02030970");
  ctx.save();
  ctx.translate(a.x, a.y - Math.abs(step) * 5);
  if (a.kind && a.alert) {
    glow(0, -68, 109, "#ff2b234a");
    ctx.rotate(.04 * Math.sin(time * 7));
  }
  if (!a.kind && state.hurt > 0) ctx.globalAlpha = .64;
  if (a.dx < 0 && side) ctx.scale(-1, 1);
  ctx.rotate(step * (side ? .044 : .087));
  sprite(illustrations.cast, a.kind * 4 + frame, -size / 2, -size + 2 + breath, size, size - breath);
  if (a.kind && a.alert && frame !== 2) {
    ctx.globalCompositeOperation = "lighter";
    glow(side ? 27 : 0, -size * .66, 48, "#fa231f9e");
  }
  ctx.restore();
}

function itemAt(id, x, y, w, h) {
  sprite(illustrations.stuff, id, x - w / 2, y - h, w, h);
}

function supplyAt(id, x, baseline, size) {
  const index = products[id].index;
  const col = index % 5;
  const row = Math.floor(index / 5);
  const edgesX = [0, 244, 498, 747, 994, 1254];
  const edgesY = [0, 259, 502, 758, 996, 1254];
  ctx.drawImage(illustrations.supplies, edgesX[col], edgesY[row],
    edgesX[col + 1] - edgesX[col], edgesY[row + 1] - edgesY[row],
    x - size / 2, baseline - size, size, size);
}

// Give each product one facing before repeating it in another slot.
function displayOrder(stock, limit) {
  const ids = [];
  for (let layer = 0; ids.length < limit; layer++) {
    const before = ids.length;
    for (const id in stock) {
      if (stock[id] > layer && ids.length < limit) ids.push(id);
    }
    if (ids.length === before) break;
  }
  return ids;
}

function drawProp(obj, pos = obj, scale = 1, time = 0) {
  const { w, h, art, furniture, opened } = prop(obj);
  if (prop(obj).fixed) return;
  ctx.save();
  ctx.translate(pos.x, pos.y - h * scale / 2);
  ctx.rotate(obj.angle || 0);
  ctx.scale(scale, scale);
  if (obj.goods) {
    const carton = products[obj.goods].unpack;
    if (carton && obj.open) {
      ctx.filter = "sepia(.54) saturate(1.18)";
      sprite(illustrations["closet-props"], 2, -w / 2, -h * .34, w, h * .84);
      ctx.filter = "none";
    } else if (carton) {
      itemAt(11, 0, h / 2, w, h);
      ctx.fillStyle = carton === "water" ? "#417879" : "#a34730";
      ctx.fillRect(-w * .26, -h * .02, w * .47, h * .24);
      ctx.fillStyle = "#fff2c7";
      ctx.textAlign = "center";
      ctx.font = '800 ' + (w * .15) + 'px "PingFang SC", sans-serif';
      ctx.fillText(carton === "water" ? "矿泉水" : "泡面", -w * .025, h * .144);
    } else supplyAt(obj.goods, 0, h / 2, w);
  } else if (furniture !== undefined) {
    if (furniture === 2 && obj.on) {
      ctx.globalCompositeOperation = "lighter";
      glow(0, -10, 187, "rgba(255,144,37," + (.28 + .012 * Math.sin(time * 4)) + ")");
      ctx.globalCompositeOperation = "source-over";
    }
    itemAt(furniture, 0, h / 2, w, h);
    if (furniture === 4 && obj.open) {
      ctx.fillStyle = "#91bcb6";
      ctx.strokeStyle = "#273836";
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.roundRect(-w * .34, -h * .25, w * .67, h * .65, 8);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#315b61";
      ctx.fillRect(-w * .29, h * .065, w * .57, h * .045);
    }
    if (furniture === 5 && obj.on) glow(-w * .09, h * .08, w * .68, "#78ddff79");
  } else {
    sprite(illustrations["closet-props"], obj.open && opened !== undefined ? opened : art,
      -w / 2, -h / 2, w, h);
  }
  ctx.restore();
}

function drawSceneObject(run, obj, time) {
  const { w, h } = prop(obj);
  if (obj.f !== rug && !prop(obj).fixed) {
    oval(obj.x, obj.y - 2, w * .43, Math.max(7, h * .103), "#04060787");
  }
  drawProp(obj, obj, 1, time);
  if (!exposed(obj)) return;
  for (const item of children(run, obj).sort((a, b) => a.y - b.y)) {
    const p = storedPosition(item, obj);
    const scale = storedScale(obj, item);
    oval(p.x, p.y - 3, Math.max(6, prop(item).w * scale * .32), 4, "#0305078a");
    drawProp(item, p, scale, time);
  }
}

function drawStore(state) {
  const scene = illustrations.mart;
  const racks = [
    [425, 476, 257, 50, "#392824"], [425, 543, 257, 52, "#332626"],
    [987, 476, 257, 50, "#392824"], [987, 543, 257, 52, "#332626"],
    ...[504, 735, 961].flatMap(x => [129, 180, 230].map(y => [x, y, 185, 40, "#174444"])),
    [82, 410, 146, 172, "#593328"], [1221, 199, 231, 106, "#41332a"]
  ];
  for (const [x, y, w, h, color] of racks) {
    const shade = ctx.createLinearGradient(x, y, x, y + h);
    shade.addColorStop(0, "#141b1d");
    shade.addColorStop(1, color);
    ctx.fillStyle = shade;
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = "#fce1ac22";
    ctx.fillRect(x, y + h - 3, w, 2);
  }
  ctx.drawImage(scene, 102, 267, 129, 116, 102, 267, 129, 116);
  for (const obj of state.shop) {
    drawProp(obj, obj, obj.scale);
  }
}

function drawClosetDoor() {
  ctx.save();
  ctx.translate(1538, 348);
  ctx.shadowColor = "#070707c0";
  ctx.shadowBlur = 12;
  ctx.fillStyle = "#251e19";
  ctx.strokeStyle = "#724f36";
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(1, 4);
  ctx.lineTo(104, -28);
  ctx.lineTo(104, 103);
  ctx.lineTo(1, 106);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#60452f";
  ctx.fillRect(10, 19, 60, 26);
  ctx.fillStyle = "#e6c290";
  ctx.font = 'bold 18px "PingFang SC", sans-serif';
  ctx.fillText("保洁间", 12, 39);
  oval(25, 70, 5, 5, "#baa26b");
  ctx.restore();
}

function sceneLabel(label, hint, x, y, color = "#ffe7aa") {
  ctx.save();
  ctx.font = 'bold 23px "PingFang SC", sans-serif';
  const labelWidth = ctx.measureText(label).width;
  ctx.font = '16px "PingFang SC", sans-serif';
  const w = Math.max(labelWidth + 30, hint ? ctx.measureText(hint).width + 28 : 45);
  ctx.font = 'bold 23px "PingFang SC", sans-serif';
  x = clamp(x, w / 2 + 14, width - w / 2 - 14);
  y = Math.max(73, y);
  ctx.beginPath();
  ctx.roundRect(x - w / 2, y - 35, w, hint ? 62 : 40, 8);
  ctx.fillStyle = "#0c171adf";
  ctx.fill();
  ctx.strokeStyle = "#e8c4916b";
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.textAlign = "center";
  ctx.fillText(label, x, y - 8);
  if (hint) {
    ctx.font = '16px "PingFang SC", sans-serif';
    ctx.fillStyle = "#d8cfb7";
    ctx.fillText(hint, x, y + 15);
  }
  ctx.restore();
}

function drawCarry(state, time) {
  const obj = held();
  if (!obj) return;
  const { player } = state;
  const { w, h } = prop(obj);
  const scale = Math.min(.9, 116 / Math.max(w, h));
  const bob = player.moving ? Math.sin(player.phase * 2) * 4 : Math.sin(time * 3) * 1.2;
  const lift = reducedMotion ? 0 : Math.max(0, 1 - (state.lift || 0) / .18) ** 2 * 26;
  const pos = { x: player.x + player.dx * 24, y: player.y - 31 + bob + lift };
  if (obj.f !== rug) oval(pos.x, player.y + 2, w * scale * .42, 8, "#02050952");
  drawProp(obj, pos, scale, time);
  if (exposed(obj)) for (const item of children(state.run, obj)) {
    drawProp(item, { x: pos.x + item.x * scale, y: pos.y + item.y * scale },
      storedScale(obj, item) * scale, time);
  }
  for (const side of [-1, 1]) {
    const grip = clamp(w * scale * .39, 11, 48);
    const y = pos.y - h * scale * .26;
    ctx.lineWidth = 8;
    ctx.strokeStyle = "#241b17";
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(player.x + side * 18, player.y - 35 + bob);
    ctx.lineTo(pos.x + side * grip, y);
    ctx.stroke();
    oval(pos.x + side * grip, y, 6, 5, "#c99870");
  }
  if (!state.cursor || state.hoverSpot?.to || state.hoverSpot?.id === "dump") return;
  const plan = dropPlan(state.cursor, state.hover);
  const { x, y } = plan.point;
  const ghostScale = plan.scale || 1;
  oval(x, y - 1, w * ghostScale * .43, 9, plan.error ? "#ff716b90" : "#ace6bc82");
  ctx.save();
  ctx.globalAlpha = plan.error ? .30 : .64;
  drawProp(obj, plan.point, ghostScale, time);
  ctx.restore();
}

function drawDrop(drop) {
  if (!drop || drop.age > .43) return;
  const phase = drop.age / .43;
  ctx.save();
  ctx.globalAlpha = (1 - phase) * .60;
  ctx.strokeStyle = "#f0d0a2";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.ellipse(drop.x, drop.y - 5, 17 + phase * (drop.heavy ? 46 : 25), 5 + phase * 9,
    0, 0, Math.PI * 2);
  ctx.stroke();
  for (let i = 0; i < 7; i++) {
    const r = 8 + phase * (drop.heavy ? 67 : 33);
    oval(drop.x + Math.cos(i * .9) * r, drop.y + Math.sin(i * .9) * r * .28 - phase * 14,
      3 - phase, 2, "#c6ad8d");
  }
  ctx.restore();
}

function drawHome(state, time) {
  const { scare } = state;
  ctx.save();
  ctx.beginPath();
  ctx.rect(600, 34, 479, 189);
  ctx.clip();
  rain(time, 405);
  if (scare > 0) {
    const rise = Math.min(1, (3.5 - scare) * 1.65, scare * 1.9);
    const y = 228 - rise * 178;
    ctx.globalAlpha = .91;
    sprite(illustrations.cast, 8, 628, y, 283, 283);
    ctx.globalAlpha = 1;
    ctx.fillStyle = "#11303a8a";
    ctx.fillRect(628, 42, 283, 198);
    ctx.drawImage(illustrations.room, 842, 36, 15, 188, 842, 36, 15, 188);
    ctx.globalCompositeOperation = "lighter";
    glow(752, y + 87, 22, "#f6f8ed");
    glow(800, y + 87, 22, "#f6f8ed");
  }
  ctx.restore();
  ctx.globalCompositeOperation = "lighter";
  glow(227, 222, 286, "rgba(237,119,34," + (.14 + Math.sin(time * 3) * .023) + ")");
  ctx.globalCompositeOperation = "source-over";
  for (const [x, y, w, h] of [[1379, 168, 65, 47], [1383, 227, 74, 66]]) {
    ctx.drawImage(illustrations.room, 1290, y, w, h, x, y, w, h);
  }
  drawClosetDoor();
}

function foreGround(scene) {
  const trims = {
    mart: [[411, 455, 296, 165],[970, 454, 300, 167]],
    yard: [[350, 503, 301, 153],[1027, 503, 300, 153]]
  };
  for (const [x, y, w, h] of trims[scene]) {
    ctx.drawImage(illustrations[scene], x, y, w, h, x, y, w, h);
  }
}

function nightLight(state, time) {
  const { player: p, scene, scare } = state;
  const x = p.x;
  const y = p.y - 44;
  const dark = ctx.createRadialGradient(x, y, 79, x, y, 798);
  dark.addColorStop(0, "#00000000");
  dark.addColorStop(.5, "#01091158");
  dark.addColorStop(1, scene === "mart" ? "#00051297" : "#01081872");
  ctx.fillStyle = dark;
  ctx.fillRect(0, 0, width, height);
  if (scene === "mart" && scare > .2) {
    ctx.fillStyle = "rgba(1,5,12," + Math.min(.68, scare / 2) + ")";
    ctx.fillRect(0, 0, width, height);
  }
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(Math.atan2(p.dy, p.dx));
  ctx.globalCompositeOperation = "lighter";
  const lamp = ctx.createRadialGradient(26, 0, 6, 50, 0, 398);
  lamp.addColorStop(0, "#ffc66d55");
  lamp.addColorStop(.6, "#ffe48630");
  lamp.addColorStop(1, "#ffe78e00");
  ctx.fillStyle = lamp;
  ctx.beginPath();
  ctx.moveTo(8, 0);
  ctx.lineTo(452, -173);
  ctx.lineTo(452, 173);
  ctx.fill();
  glow(220, 0, 155, "#ffda7947");
  ctx.restore();
  if (scene === "mart") {
    ctx.globalCompositeOperation = "lighter";
    glow(208, 140, 282, "rgba(237,18,19," + (.24 + Math.sin(time * 4) * .18) + ")");
    ctx.globalCompositeOperation = "source-over";
  }
}

function drawSpot(spot, state, time) {
  const active = state.near === spot || state.target?.spot === spot || state.hoverSpot === spot;
  const color = active ? "#ffdb89" : "#eddfc4";
  const x = spot.x;
  const y = spot.y + (reducedMotion ? 0 : Math.sin(time * 2.6 + x) * 3);
  const radius = active ? 30 : 22;
  ctx.save();
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fillStyle = active ? "#30241b" : "#091415d8";
  ctx.fill();
  ctx.strokeStyle = color;
  ctx.lineWidth = active ? 3 : 1.5;
  ctx.stroke();
  if (spot.item !== undefined) itemAt(spot.item, x, y + radius * .73, radius * 1.5, radius * 1.5);
  else glyph(ctx, spot.icon, x - radius * .55, y - radius * .55, radius * 1.1, color);
  if (state.search?.spot === spot) {
    ctx.strokeStyle = "#ffd465";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(x, y, radius + 7, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * state.search.progress);
    ctx.stroke();
  }
  ctx.restore();
  if (active || spot.id === "closetDoor") sceneLabel(spot.label, "", x, y - radius - 9);
}

function drawWorld(state, time) {
  const { player, run, scene, crowd, tv } = state;
  ctx.save();
  const shake = reducedMotion ? 0 : Math.max(0, state.hurt - 1.29) * 15;
  if (shake) ctx.translate(Math.sin(time * 96) * shake, Math.cos(time * 130) * shake);
  if (tv) {
    const ratio = reducedMotion ? 1 : Math.min(1, (time - tv.since) * 3.5);
    const zoom = (tv.near ? .32 : .14) * (1 - Math.pow(1 - ratio, 3));
    ctx.translate(width / 2, height * .48);
    ctx.scale(1 + zoom, 1 + zoom);
    ctx.translate(-width / 2 - (tv.obj.x - width / 2) * zoom * .65, -height * .48);
  }
  ctx.drawImage(illustrations[scene], 0, 0);
  if (scene === "room") drawHome(state, time);
  if (scene === "closet") {
    ctx.globalCompositeOperation = "lighter";
    glow(838, 170, 360, "rgba(213,203,109," + (.07 + .018 * Math.sin(time * 5.5)) + ")");
    ctx.globalCompositeOperation = "source-over";
  }
  for (const { x, y } of run.clean?.[scene] || []) oval(x, y, 30, 11, "#b9d9ba23");
  const pieces = rootsIn(run, scene);
  const carpet = pieces.find(obj => obj.f === rug);
  if (carpet) drawSceneObject(run, carpet, time);
  const sitting = state.sitting ? { ...player, ...state.sitting, dy: -1, dx: 0 } : player;
  const gaze = tv ? { ...player, x: tv.seatX, y: tv.near ? 807 : 745, dy: -1, dx: 0, moving: false } : sitting;
  const layers = crowd.concat(gaze, pieces.filter(obj => obj !== carpet)).sort((a, b) => a.y - b.y);
  const drawLayer = obj => {
    if (obj === gaze || obj.kind === 1 || obj.kind === 2) {
      if (tv && obj === gaze) {
        ctx.save();
        ctx.translate(obj.x, obj.y);
        ctx.scale(1.38, 1.38);
        drawActor({ ...obj, x: 0, y: 0 }, time, state);
        ctx.restore();
      } else drawActor(obj, time, state);
    } else drawSceneObject(run, obj, time);
  };
  if (safeScene(scene)) layers.forEach(drawLayer);
  else {
    const frontEdge = scene === "yard" ? 654 : 615;
    for (const obj of layers) if (obj.y <= frontEdge) drawLayer(obj);
    foreGround(scene);
    if (scene === "mart") drawStore(state);
    for (const obj of layers) if (obj.y > frontEdge) drawLayer(obj);
    nightLight(state, time);
    if (scene === "yard") rain(time, 385);
    for (const zombie of crowd) if (zombie.alert > 0 && !zombie.stun) {
      ctx.font = "1000 38px system-ui";
      ctx.textAlign = "center";
      ctx.lineWidth = 7;
      ctx.strokeStyle = "#270b13";
      ctx.strokeText("!", zombie.x, zombie.y - 132);
      ctx.fillStyle = "#ff5445";
      ctx.fillText("!", zombie.x, zombie.y - 132);
    }
  }
  if (tv) {
    glow(tv.seatX - 40, 438, 370, "#77c6dd2f");
    ctx.restore();
    return;
  }

  drawDrop(state.drop);
  drawCarry(state, time);
  for (const spot of locations[scene].spots) if (canSpot(spot)) drawSpot(spot, state, time);
  const hover = state.hover;
  if (hover && !held() && !state.hoverSpot && !prop(hover.obj).fixed) {
    const { obj, point, scale } = hover;
    const [a, b, c, d] = objectShape(obj, point, scale);
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    for (const next of [b, c, d]) ctx.lineTo(next.x, next.y);
    ctx.closePath();
    ctx.strokeStyle = "#ffd5948a";
    ctx.lineWidth = 2;
    ctx.setLineDash([5, 5]);
    ctx.stroke();
    ctx.restore();
    const verb = activeVerb(obj);
    const suffix = obj.remaining > 1 ? " · " + obj.remaining + "份" : "";
    sceneLabel(prop(obj).name + suffix, verb ? (state.touchInput ? "轻点拿起 · 长按" : "左键拿起 · 右键") + verb : "",
      point.x, point.y - prop(obj).h * scale - 8);
  }
  if (player.path.length && !state.target) {
    const goal = player.path.at(-1);
    ctx.strokeStyle = "#ffc25a";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(goal.x, goal.y, 19, 9, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  if (state.hurt > 0 || run.health <= 1) {
    const red = ctx.createRadialGradient(836, 470, 372, 836, 470, 967);
    red.addColorStop(0, "#71021100");
    red.addColorStop(1, "rgba(180,3,0," + (state.hurt > 0 ? state.hurt * .55 : .34) + ")");
    ctx.fillStyle = red;
    ctx.fillRect(0, 0, width, height);
  }
  ctx.restore();
}
