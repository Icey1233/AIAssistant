"use strict";

const television = document.getElementById("tv");
const tvElement = id => document.getElementById("tv-" + id);
const stations = [
  ["01", "雷雨天和猫一起看书", "BV1tydNYCEht"],
  ["02", "乡下的雨天和旧电视", "BV15ZnNzrEcB"],
  ["03", "老磁带 · 粉红色的回忆", "BV15T4y1C7Pv"]
];

function openTV(obj) {
  if (!safeScene(state.scene)) return toast("先把电视搬回宿舍接上电");
  standStill();
  keys.clear();
  state.tv = { obj, since: elapsed, near: false, seatX: clamp(obj.x + 140, 692, 1128) };
  obj.on = true;
  checkpoint();
  ambience.handle("switch");
  television.style.setProperty("--origin-x", obj.x / width * 100 + "%");
  television.style.setProperty("--origin-y", (obj.y - prop(obj).h * .5) / height * 100 + "%");
  television.hidden = false;
  television.classList.remove("near");
  document.getElementById("game").classList.add("watching");
  selectTV();
  tvElement("back").focus({ preventScroll: true });
}

function closeTV() {
  if (!state?.tv) return;
  state.tv.obj.on = false;
  state.tv = null;
  keys.clear();
  television.hidden = true;
  television.classList.remove("near");
  document.getElementById("game").classList.remove("watching");
  selectTV();
  ambience.handle("switch");
  checkpoint();
}

function selectTV() {
  const frame = tvElement("frame");
  frame.hidden = true;
  frame.removeAttribute("src");
  tvElement("original").hidden = true;
  tvElement("channel").hidden = false;
  tvElement("message").textContent = "";
}

function tvVideo(text) {
  const raw = text.trim();
  if (/^BV[0-9A-Za-z]{10}$/.test(raw)) return { id: raw, p: 1 };
  if (/^av[0-9]+$/i.test(raw)) return { id: raw.toLowerCase(), p: 1 };
  try {
    const url = new URL(raw);
    if (!["https:", "http:"].includes(url.protocol) ||
        !["www.bilibili.com", "m.bilibili.com", "bilibili.com", "player.bilibili.com"].includes(url.hostname)) return null;
    const id = url.pathname.match(/\/video\/(BV[0-9A-Za-z]{10}|av[0-9]+)(?:\/|$)/)?.[1] ||
      url.searchParams.get("bvid") || (url.searchParams.get("aid") && "av" + url.searchParams.get("aid"));
    if (!/^(?:BV[0-9A-Za-z]{10}|av[0-9]+)$/.test(id)) return null;
    const p = Number(url.searchParams.get("p"));
    return { id, p: Number.isInteger(p) && p > 0 ? p : 1 };
  } catch {
    return null;
  }
}

function tuneTV(url, original) {
  tvElement("channel").hidden = true;
  const link = tvElement("original");
  link.href = original;
  link.hidden = false;
  const frame = tvElement("frame");
  frame.hidden = false;
  frame.src = url;
  ambience.handle("switch");
}

function playTV({ id, p }) {
  const url = new URL("https://player.bilibili.com/player.html");
  url.searchParams.set(id.startsWith("BV") ? "bvid" : "aid", id.startsWith("BV") ? id : id.slice(2));
  url.searchParams.set("p", p);
  url.searchParams.set("autoplay", "0");
  url.searchParams.set("danmaku", "0");
  tuneTV(url, "https://www.bilibili.com/video/" + id + "/?p=" + p);
}

for (const [channel, name, id] of stations) {
  const button = document.createElement("button");
  const number = document.createElement("small");
  number.textContent = channel;
  button.append(number, name);
  button.onclick = () => playTV({ id, p: 1 });
  tvElement("presets").append(button);
}

tvElement("search").onsubmit = event => {
  event.preventDefault();
  const text = tvElement("query").value.trim();
  if (!text) return;
  const video = tvVideo(text);
  if (video) return playTV(video);
  if (text.includes("://") || text.startsWith("BV")) {
    tvElement("message").textContent = "请粘贴 B 站视频页链接或完整 BV 号。";
    return;
  }
  const url = new URL("https://search.bilibili.com/all");
  url.searchParams.set("keyword", text);
  tuneTV(url, url);
};
tvElement("home").onclick = selectTV;
tvElement("zoom").onclick = () => {
  state.tv.near = !state.tv.near;
  television.classList.toggle("near", state.tv.near);
  tvElement("zoom").setAttribute("aria-pressed", state.tv.near);
};
tvElement("back").onclick = tvElement("power").onclick = closeTV;
