"use strict";

// The index also identifies the illustration on the 5 × 5 supply sheet.
const goods = [
  { id: "noodles", name: "红烧牛肉面", size: 1 },
  { id: "bread", name: "切片面包", size: 2, portions: 3 },
  { id: "pork", name: "午餐肉", size: 2, portions: 2, heal: 1 },
  { id: "biscuit", name: "压缩饼干", size: 1, portions: 2 },
  { id: "riceball", name: "海苔饭团", size: 1, heal: 1 },
  { id: "chips", name: "海盐薯片", size: 1 },
  { id: "chocolate", name: "黑巧克力", size: 1, energy: true },
  { id: "banana", name: "香蕉", size: 1, energy: true },
  { id: "apple", name: "红苹果", size: 1, heal: 1 },
  { id: "rice", name: "袋装大米", size: 5, portions: 10 },
  { id: "water", name: "矿泉水", size: 1, drink: true },
  { id: "cola", name: "冰可乐", size: 1, drink: true, energy: true },
  { id: "milk", name: "纯牛奶", size: 1, drink: true, heal: 1 },
  { id: "sports", name: "运动饮料", size: 1, drink: true, energy: true },
  { id: "juice", name: "鲜橙汁", size: 1, drink: true, heal: 1 },
  { id: "jug", name: "桶装水", size: 3, drink: true, portions: 4 },
  { id: "waters", name: "整箱矿泉水", size: 5, unpack: "water", portions: 6, drink: true },
  { id: "cups", name: "整箱泡面", size: 4, unpack: "noodles", portions: 6 },
  { id: "kit", name: "急救包", size: 2, medical: true },
  { id: "gauze", name: "纱布", size: 1, medical: true },
  { id: "fish", name: "金枪鱼罐头", size: 2, portions: 2 },
  { id: "chicken", name: "烤鸡腿", size: 2, heal: 2 },
  { id: "peach", name: "黄桃罐头", size: 2, drink: true, portions: 2, heal: 1 },
  { id: "nuts", name: "混合坚果", size: 1, portions: 2 },
  { id: "coffee", name: "冰咖啡", size: 1, drink: true, energy: true }
];
const products = Object.fromEntries(goods.map((item, index) => [item.id, { ...item, index }]));

// A picked unit always has a unique shelf to return to, even after leaving the shop.
const assortment = {
  foodA: { noodles: 8, bread: 4, biscuit: 6, rice: 2 },
  foodB: { pork: 4, fish: 6, peach: 4, chicken: 3 },
  waterA: { water: 12, jug: 4, sports: 4 },
  dairy: { milk: 5, riceball: 5, banana: 4, apple: 4 },
  waterB: { cola: 6, juice: 5, coffee: 3 },
  snacks: { chips: 6, chocolate: 5, nuts: 4 },
  firstAid: { kit: 2, gauze: 5 },
  cases: { waters: 2, cups: 2 }
};

function stockStore() {
  const shelves = structuredClone(assortment);
  for (const shelf of Object.values(shelves)) {
    for (const id in shelf) shelf[id] += Math.floor(Math.random() * 3);
  }
  return shelves;
}

function restoreRun(save) {
  const run = structuredClone(save);
  if (run.objects) return run;
  if (!run.pantry) {
    run.pantry = { noodles: run.meals, water: run.water, kit: run.kits };
    delete run.meals;
    delete run.water;
    delete run.kits;
    run.shelves = stockStore();
    // A legacy shelf awarded a single item; keep the rest available.
    for (const id of run.taken) {
      if (run.shelves[id]) {
        const shelf = run.shelves[id];
        shelf[Object.keys(shelf)[0]]--;
      }
    }
    run.taken = run.taken.filter(id => !run.shelves[id]);
  }
  if (Object.keys(assortment).some(key => !run.shelves?.[key])) {
    run.shelves = { ...stockStore(), ...run.shelves };
  }
  return run;
}

function capacity(run) {
  return run.storage ? 24 : 12;
}

function totals(stock) {
  let food = 0;
  let drink = 0;
  for (const [id, n] of Object.entries(stock)) {
    if (products[id].medical) continue;
    if (products[id].drink) drink += n;
    else food += n;
  }
  return { food, drink, nights: Math.min(food, drink) };
}

function supplyIcon(id) {
  const { index } = products[id];
  return '<i class="supply" aria-hidden="true" style="background-position:' +
    (index % 5) * 25 + '% ' + Math.floor(index / 5) * 25 + '%"></i>';
}

function inventory() {
  if (!state || state.tv) return;
  const { run } = state;
  const stored = objectStock(stockObjects(run));
  const travel = objectStock(stockObjects(run, "trip"));
  const total = totals(stored);
  const rows = goods.filter(item => stored[item.id] || travel[item.id]).map(item => `
    <div class="supplyCard">${supplyIcon(item.id)}
      <div><b>${item.name}</b><small>屋里 ${stored[item.id] || 0} · 随身 ${travel[item.id] || 0}</small></div>
    </div>`).join("");
  showPanel("物资清单", `
    <div class="stockStats"><span>宿舍食物 <b>${total.food}</b></span>
      <span>宿舍饮水 <b>${total.drink}</b></span><strong>约 ${total.nights} 夜</strong></div>
    <p class="note">背包 ${packingSize(run)} / ${capacity(run)} 格　·　
      今晚${run.ration.food ? "已进食" : "还没吃"}，${run.ration.drink ? "已喝水" : "还没喝"}</p>
    ${rows ? '<div class="cardGrid">' + rows + '</div>' : '<p>手边还没有补给。</p>'}`,
    [["合上清单", dismiss]], dismiss);
  panel.classList.add("inventory");
}
