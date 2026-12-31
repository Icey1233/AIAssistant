import { initPublishing, catalog, notify, attachGame } from "./upload.js?v=1";

const sample = {
  sample: true,
  name: "雾港信号",
  description: "沿着废弃的海岸铁道寻找一座仍在发出信号的灯塔。",
  uploadedAt: "2026-12-14",
  media: [
    { type: "image", src: "./demo/harbor.jpg", caption: "海岸信号塔" },
    { type: "image", src: "./demo/station.jpg", caption: "废弃的检修站" },
    { type: "video", src: "./demo/preview.mp4", poster: "./demo/station.jpg", caption: "示例短片" },
  ],
};

const list = document.querySelector("#game-list");
const template = document.querySelector("#game-template");
const filters = [...document.querySelectorAll("[data-filter]")];
const count = document.querySelector(".game-count");
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)");
const dateFormat = new Intl.DateTimeFormat("zh-CN", {
  year: "numeric", month: "2-digit", day: "2-digit", timeZone: "Asia/Shanghai",
});
const timeFormat = new Intl.DateTimeFormat("zh-CN", {
  hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "Asia/Shanghai",
});

function element(tag, className, content) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (content) node.textContent = content;
  return node;
}

function image(src, alt, loading = "lazy") {
  const node = element("img");
  node.src = src;
  node.alt = alt;
  node.loading = loading;
  node.decoding = "async";
  node.draggable = false;
  return node;
}

function createSlide(item, label, eager) {
  const slide = element("div", "slide");
  slide.setAttribute("role", "group");
  slide.setAttribute("aria-label", label);
  const fallback = element("p", "media-empty", "这项媒体暂时无法加载。");
  const caption = element("p", "media-caption", item.caption);
  caption.hidden = !item.caption;
  const idle = item.type === "video" ? item.poster : item.src;
  if (idle) {
    const picture = image(idle, item.type === "image" ? label : "", eager ? "eager" : "lazy");
    picture.addEventListener("error", () => {
      picture.replaceWith(fallback);
      caption.hidden = true;
    }, { once: true });
    slide.append(picture);
  }
  if (item.type === "video") {
    const play = element("button", "play-video");
    play.type = "button";
    play.setAttribute("aria-label", "播放 " + label);
    const mark = element("span");
    mark.setAttribute("aria-hidden", "true");
    play.append(mark);
    play.addEventListener("click", () => {
      const video = element("video");
      video.controls = true;
      video.playsInline = true;
      video.preload = "metadata";
      video.setAttribute("aria-label", label);
      if (item.poster) video.poster = item.poster;
      video.addEventListener("error", () => {
        slide.replaceChildren(fallback);
      }, { once: true });
      video.src = item.src;
      slide.replaceChildren(video);
      video.focus({ preventScroll: true });
      video.play().catch(() => {
        // The native Play control remains available if autoplay is restricted.
      });
    });
    slide.append(play);
  }
  slide.append(caption);
  return slide;
}

function setupGallery(card, { name, media = [] }, featured) {
  const gallery = card.querySelector(".gallery");
  const track = card.querySelector(".slides");
  const bar = card.querySelector(".gallery-bar");
  const thumbnails = card.querySelector(".thumbnails");
  const previous = card.querySelector(".previous");
  const next = card.querySelector(".next");
  const position = card.querySelector(".media-position");
  gallery.setAttribute("aria-label", name + "的截图和视频");

  if (media.length === 0) {
    const slide = element("div", "slide");
    slide.append(element("p", "media-empty", "暂无截图或视频。"));
    track.replaceChildren(slide);
    track.removeAttribute("tabindex");
    track.removeAttribute("aria-label");
    bar.hidden = true;
    return;
  }

  let active = -1;
  let drag;
  let suppressClick = false;

  const slides = media.map((item, index) => {
    const kind = item.type === "video" ? "视频" : "截图";
    const label = item.caption ? kind + " · " + item.caption : kind + " " + (index + 1);
    const thumb = element("button", "thumbnail" + (item.type === "video" ? " video-thumb" : ""));
    thumb.type = "button";
    thumb.setAttribute("aria-label", label);
    thumb.title = label;
    const preview = item.thumbnail || (item.type === "video" ? item.poster : item.src);
    if (preview) {
      const picture = image(preview, "");
      picture.addEventListener("error", () => picture.remove(), { once: true });
      thumb.append(picture);
    }
    thumbnails.append(thumb);
    thumb.addEventListener("click", () => goTo(index));
    return createSlide(item, label, featured && index === 0);
  });
  track.append(...slides);
  const thumbs = [...thumbnails.children];

  function update(index) {
    if (index === active) return;
    if (active >= 0) {
      if (slides[active].contains(document.activeElement)) track.focus({ preventScroll: true });
      slides[active].querySelector("video")?.pause();
      thumbs[active].removeAttribute("aria-current");
    }

    active = index;
    slides.forEach((slide, number) => { slide.inert = number !== active; });
    thumbs[active].setAttribute("aria-current", "true");
    const thumb = thumbs[active];
    if (thumb.offsetLeft < thumbnails.scrollLeft ||
        thumb.offsetLeft + thumb.offsetWidth > thumbnails.scrollLeft + thumbnails.clientWidth) {
      thumbnails.scrollLeft = thumb.offsetLeft - (thumbnails.clientWidth - thumb.offsetWidth) / 2;
    }
    previous.disabled = active === 0;
    next.disabled = active === slides.length - 1;
    position.textContent = (active + 1) + " / " + slides.length;
  }

  function goTo(index, instant = false) {
    const target = Math.max(0, Math.min(slides.length - 1, index));
    track.scrollTo({
      left: slides[target].offsetLeft,
      behavior: instant || reduceMotion.matches ? "instant" : "smooth",
    });
    if (instant) update(target);
  }

  function nearest() {
    return Math.max(0, Math.min(slides.length - 1, Math.round(track.scrollLeft / track.clientWidth)));
  }

  update(0);
  if (slides.length === 1) {
    bar.hidden = true;
    track.removeAttribute("tabindex");
    track.setAttribute("aria-label", "截图和视频");
    return;
  }

  track.setAttribute("data-scrollable", "");
  track.addEventListener("scroll", () => {
    if (!drag && track.clientWidth) update(nearest());
  }, { passive: true });
  previous.addEventListener("click", () => goTo(active - 1));
  next.addEventListener("click", () => goTo(active + 1));
  track.addEventListener("keydown", (event) => {
    if (event.target !== track) return;
    const keys = { ArrowLeft: active - 1, ArrowRight: active + 1, Home: 0, End: slides.length - 1 };
    if (!Object.hasOwn(keys, event.key)) return;
    event.preventDefault();
    goTo(keys[event.key]);
  });

  // Phones use native scrolling. Mouse users can drag the same gallery.
  track.addEventListener("pointerdown", (event) => {
    if (event.pointerType !== "mouse" || event.button !== 0 || event.target.closest("video")) return;
    suppressClick = false;
    drag = { x: event.clientX, left: track.scrollLeft, index: active, moved: false };
  });
  track.addEventListener("pointerleave", () => {
    if (!drag?.moved) drag = undefined;
  });
  track.addEventListener("pointermove", (event) => {
    if (!drag) return;
    const distance = drag.x - event.clientX;
    if (!drag.moved) {
      if (Math.abs(distance) < 7) return;
      drag.moved = true;
      track.classList.add("is-dragging");
      track.setPointerCapture(event.pointerId);
    }
    track.scrollLeft = drag.left + distance;
  });

  function finishDrag() {
    if (!drag) return;
    const { moved, left, index } = drag;
    drag = undefined;
    if (!moved) return;
    suppressClick = true;
    const distance = track.scrollLeft - left;
    const dragged = nearest();
    track.classList.remove("is-dragging");
    goTo(dragged === index && Math.abs(distance) > 45
      ? index + Math.sign(distance)
      : dragged);
  }

  track.addEventListener("pointerup", finishDrag);
  track.addEventListener("pointercancel", finishDrag);
  track.addEventListener("lostpointercapture", finishDrag);
  track.addEventListener("click", (event) => {
    if (suppressClick && event.detail > 0) {
      event.preventDefault();
      event.stopPropagation();
    }
    suppressClick = false;
  }, { capture: true });

  return (index) => {
    goTo(index, true);
    const player = slides[index].querySelector(".play-video, video");
    if (!player) return;
    player.focus({ preventScroll: true });
    if (player instanceof HTMLVideoElement) player.play().catch(() => {});
    else player.click();
  };
}

function action(label, symbol, url) {
  const node = element(url ? "a" : "button", "action");
  const icon = element("span", "action-icon", symbol);
  icon.setAttribute("aria-hidden", "true");
  node.append(icon, element("span", "", label));
  if (url) node.href = url;
  else node.type = "button";
  return node;
}

function renderGame(game, index) {
  const card = template.content.firstElementChild.cloneNode(true);
  const title = card.querySelector("h2");
  const labels = card.querySelector(".game-labels");
  const links = card.querySelector(".game-actions");
  const time = card.querySelector("time");
  const downloadLinks = game.downloads ?? [];
  title.id = "game-" + (index + 1);
  title.textContent = game.name;
  card.setAttribute("aria-labelledby", title.id);
  card.querySelector(".description").textContent = game.description;

  if (game.sample) {
    labels.append(element("span", "sample", "示例预览"));
    card.querySelector(".date-label").textContent = "示例日期";
  }
  if (game.web || game.sample) labels.append(element("span", "", "网页游戏"));
  if (downloadLinks.length) labels.append(element("span", "", "下载安装"));

  const date = new Date(game.uploadedAt);
  if (game.uploadedAt && !Number.isNaN(date.getTime())) {
    time.dateTime = game.uploadedAt;
    const displayDate = dateFormat.format(date).replaceAll("/", ".");
    const displayTime = game.uploadedAt.includes("T") ? " " + timeFormat.format(date) : "";
    time.textContent = displayDate + displayTime;
  } else {
    time.closest(".release-date").hidden = true;
  }

  if (game.release) return attachGame(card, game, published.revision, applyCatalog, cards.signal);

  if (game.web) {
    const play = action("在线开玩", "↗", game.web);
    play.target = "_blank";
    play.rel = "noopener";
    links.append(play);
  }
  for (const packageLink of downloadLinks) {
    const download = action(packageLink.label || "下载安装", "↓", packageLink.url);
    download.download = "";
    links.append(download);
  }
  if (!game.web && !downloadLinks.length && !game.sample) {
    const waiting = element("p", "availability", "游戏文件待上传");
    links.append(waiting);
  }

  const showVideo = setupGallery(card, game, index === 0);
  if (game.sample) {
    const watch = action("播放示例短片", "▷");
    watch.addEventListener("click", () => showVideo(game.media.findIndex((item) => item.type === "video")));
    links.append(watch);
  }
  return {
    card,
    web: Boolean(game.web || game.sample),
    download: downloadLinks.length > 0,
  };
}

let local = [];
let published = {revision:"", games:[]};
let selected = "all";
let cards = new AbortController();
let epoch = 0;
let entries = [];
const empty = element("p", "empty", "这个类型暂时没有游戏。");
function select(filter) {
  selected = filter;
  for (const button of filters) button.setAttribute("aria-pressed", String(button.dataset.filter === filter));
  let visible = 0;
  for (const entry of entries) {
    const matches = filter === "all" || entry[filter];
    entry.card.hidden = !matches;
    if (matches) visible++;
    else entry.card.querySelectorAll("video").forEach(video => video.pause());
  }
  count.textContent = visible && !local.length && !published.games.length ? "示例展示" : visible + " 款作品";
  empty.hidden = visible > 0;
}
function draw() {
  cards.abort();
  cards = new AbortController();
  const games = [...published.games.map(game => ({...game,release:true})), ...local];
  games.sort((a,b) => (Date.parse(b.uploadedAt) || 0) - (Date.parse(a.uploadedAt) || 0));
  entries = (games.length ? games : [sample]).map(renderGame);
  list.replaceChildren(...entries.map(({card}) => card),empty);
  select(selected);
}
function applyCatalog(next, message, reveal = false) {
  epoch++;
  list.removeAttribute("aria-busy");
  published = next;
  if (reveal) selected = "all";
  draw();
  notify(message);
  document.querySelector("#catalog-message").scrollIntoView({block:"nearest"});
}
async function bundled() {
  const response = await fetch("./catalog.json", {cache:"no-cache"});
  if (!response.ok) throw new Error("HTTP " + response.status);
  const games = await response.json();
  if (!Array.isArray(games)) throw new TypeError("游戏目录应为数组");
  return games;
}
async function loadCatalog() {
  const started = ++epoch;
  notify("");
  list.setAttribute("aria-busy","true");
  if (!entries.length) count.textContent = "正在读取作品…";
  // A slow publishing endpoint must not block existing bundled games.
  let renderedBundle = false;
  const ready = bundled().then(games => {
    local = games;
    if (games.length && (!entries.length || started !== epoch)) {
      draw();
      renderedBundle = true;
    }
  });
  const [files, cloud] = await Promise.allSettled([ready, catalog()]);
  if (started !== epoch) return;
  list.removeAttribute("aria-busy");
  if (cloud.status === "fulfilled") published = cloud.value;
  if (!renderedBundle || published.games.length) draw();
  // Older deployments reject the games-list action with HTTP 400.
  // Keep the bundled catalog available while the function is being upgraded.
  if (files.status === "fulfilled" && cloud.status === "rejected" && cloud.reason?.status === 400) {
    return false;
  }
  if (cloud.status === "rejected" || files.status === "rejected") {
    notify("部分游戏目录暂时无法加载。",loadCatalog);
  }
}
for (const control of filters) control.onclick = () => select(control.dataset.filter);
initPublishing(applyCatalog, loadCatalog());
