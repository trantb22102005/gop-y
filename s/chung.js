// Pieces used by both pages. Text always goes in through textContent, never as HTML.
export function el(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === "on") for (const [n, f] of Object.entries(v)) e.addEventListener(n, f);
    else if (k === "color") e.style.setProperty("--c", v);
    else if (k === "class") e.className = v;
    else if (k in e && typeof v !== "string") e[k] = v;
    else e.setAttribute(k, v === true ? "" : v);
  }
  e.append(...kids.filter((x) => x !== null && x !== undefined && x !== false));
  return e;
}
export const clock = (t) => { const s = Math.floor(t + 0.001); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };

const COLORS = ["#d6336c", "#1f8a68", "#6d3fc0", "#d9660c", "#1b75bb", "#a37a00"];
export function colorOf(name) {
  let n = 7;
  for (const c of name || "") n = (n * 31 + c.codePointAt(0)) >>> 0;
  return COLORS[n % COLORS.length];
}
export function ago(at) {
  const m = Math.round((Date.now() - at) / 60000);
  if (m < 1) return "vừa xong";
  if (m < 60) return `${m} phút trước`;
  if (m < 1440) return `${Math.round(m / 60)} giờ trước`;
  return new Date(at).toLocaleDateString("vi-VN", { day: "numeric", month: "numeric", year: "numeric" });
}

export function makePlayer(root, { onTime = () => {}, onPlay = () => {} } = {}) {
  const video = el("video", { playsinline: true, preload: "metadata" });
  const tap = el("button", { type: "button", class: "tap", "aria-label": "Phát video" }, el("span", { class: "play" }));
  const note = el("span", { class: "note", hidden: true, role: "status" });
  const dots = el("div", { class: "dots" });
  const bar = el("input", { type: "range", min: "0", max: "1", step: "0.1", value: "0", "aria-label": "Tua video" });
  const time = el("span");
  const mute = el("button", { type: "button" }, "Tắt tiếng");
  const big = el("button", { type: "button" }, "Xem to");
  const box = el("div", { class: "player" }, el("div", { class: "screen" }, video, tap, note), el("div", { class: "controls" }, dots, bar, el("div", { class: "row" }, time, el("span", {}, mute, big))));
  root.replaceChildren(box);
  let length = 1, src = "", want = null, dragging = false, eager = false, retry = null;

  const now = () => (want ?? video.currentTime) || 0;
  const paint = () => {
    const t = now();
    if (!dragging) bar.value = String(t);
    bar.setAttribute("aria-valuetext", clock(t));
    time.textContent = `${clock(t)} / ${clock(length)}`;
    onTime(t);
  };
  const say = (t) => { note.hidden = !t; note.textContent = t || ""; };
  const play = () => { video.play().catch((e) => { if (e.name === "NotAllowedError") say("Chạm lần nữa để phát"); }); };
  const seek = (t) => {
    t = Math.min(Math.max(0, t), Math.max(0, length - 0.05));
    // Before the first bytes arrive the wish is remembered and used once the length is known.
    if (video.readyState >= 1) { want = null; video.currentTime = t; } else { want = t; if (src) video.load(); }
    paint();
  };
  tap.addEventListener("click", () => {
    if (retry) { const again = retry; retry = null; return again(); }
    if (!src) { eager = true; return; } // still loading: plays as soon as it is there
    if (video.error) { const t = now(); video.src = src; want = t; video.load(); }
    video.paused ? play() : video.pause();
  });
  bar.addEventListener("input", () => { dragging = true; seek(Number(bar.value)); });
  bar.addEventListener("change", () => { dragging = false; paint(); });
  mute.addEventListener("click", () => { video.muted = !video.muted; mute.textContent = video.muted ? "Bật tiếng" : "Tắt tiếng"; });
  const setBig = (on) => { box.classList.toggle("big", on); big.textContent = on ? "Thu nhỏ" : "Xem to"; };
  big.addEventListener("click", () => setBig(!box.classList.contains("big")));
  addEventListener("keydown", (e) => { if (e.key === "Escape") setBig(false); });
  video.addEventListener("loadedmetadata", () => { say(""); if (want !== null) { video.currentTime = want; want = null; } paint(); });
  video.addEventListener("timeupdate", paint);
  video.addEventListener("seeked", paint);
  video.addEventListener("play", () => { box.classList.add("playing"); tap.setAttribute("aria-label", "Dừng video"); onPlay(); });
  video.addEventListener("pause", () => { box.classList.remove("playing"); tap.setAttribute("aria-label", "Phát video"); });
  video.addEventListener("waiting", () => say("Đang tải..."));
  for (const n of ["playing", "canplay"]) video.addEventListener(n, () => say(""));
  video.addEventListener("error", () => { if (src) { box.classList.remove("playing"); say("Video chưa tải được. Chạm để thử lại."); } });

  return {
    now, seek,
    pause: () => video.pause(),
    shrink: () => setBig(false),
    show(v, videoSrc, poster) {
      video.pause();
      want = null;
      length = v.duration;
      bar.max = String(length);
      video.poster = poster;
      video.style.aspectRatio = `${v.width} / ${v.height}`;
      retry = null;
      eager = false;
      src = videoSrc || "";
      if (src) video.src = src; else { video.removeAttribute("src"); video.load(); }
      say("");
      paint();
    },
    // Used when the video has to be fetched and unlocked first.
    note: say,
    poster(p) { video.poster = p; },
    ready(videoSrc) { say(""); video.src = src = videoSrc; if (eager) play(); },
    failed(text, again) { say(text); retry = again; },
    marks(items) {
      dots.replaceChildren(...items.filter((i) => i.t !== null).map((i) => {
        const b = el("button", { type: "button", color: i.color, title: i.label, "aria-label": i.label, on: { click: i.go } });
        b.style.left = `${Math.min(100, (i.t / length) * 100)}%`;
        b.dataset.id = i.id;
        return b;
      }));
    },
    highlight(id) { for (const b of dots.children) b.classList.toggle("on", b.dataset.id === id); },
  };
}
