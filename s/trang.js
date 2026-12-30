// The feedback page itself. `backend` says where feedback goes: the owner's server (ban-be.js)
// or this phone's own storage (web.js).
import { ago, clock, colorOf, el, makePlayer } from "./chung.js";

const $ = (id) => document.getElementById(id);
export const random = (n) => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(n)))).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");

// Private windows may refuse storage; the page then works until it is closed.
const memory = {};
export const store = {
  get(k) { try { return localStorage.getItem(k) ?? memory[k] ?? null; } catch { return memory[k] ?? null; } },
  set(k, v) { memory[k] = v; try { localStorage.setItem(k, v); } catch {} },
};
let backend;
let set, current, active = null, draft = { t: 0, whole: false, held: false }, busy = false, name = store.get("gopy:ten");

let statusTimer;
function status(text, bad = false, action) {
  clearTimeout(statusTimer);
  $("status").className = bad ? "status bad" : "status";
  $("status").replaceChildren(text, ...(action ? [" ", action] : []));
  if (!bad) statusTimer = setTimeout(() => $("status").replaceChildren(), 8000);
}

const player = makePlayer($("player"), {
  onTime: (t) => { if (!draft.held) { draft.t = t; paintWhen(); } },
  onPlay: () => { if (!$("text").value.trim()) draft.held = false; },
});

function paintWhen() {
  $("when").textContent = draft.whole ? "Góp ý cả video" : `Góp ý tại ${clock(draft.t)}`;
  $("whole").textContent = draft.whole ? "Góp ý đúng chỗ đang xem" : "Góp ý cả video";
  $("whole").setAttribute("aria-pressed", String(draft.whole));
}
$("whole").addEventListener("click", () => { draft.whole = !draft.whole; paintWhen(); });

// Typing belongs to the second where the friend stopped, even if the video plays on later.
$("text").addEventListener("focus", () => {
  player.pause();
  if (!$("text").value.trim()) { draft.t = player.now(); paintWhen(); }
});
$("text").addEventListener("input", () => { draft.held = Boolean($("text").value.trim()); });

function paintName() {
  const known = name !== null;
  $("nameBox").hidden = known;
  $("asWho").hidden = !known;
  $("asWho").textContent = `${name || "Ẩn danh"} (đổi tên)`;
}
$("asWho").addEventListener("click", () => { $("name").value = name || ""; name = null; paintName(); $("name").focus(); });
function keepName() {
  if (name === null) { name = $("name").value.trim(); store.set("gopy:ten", name); paintName(); }
  return name;
}

let pending = null; // same message sent again keeps its number, so it can never appear twice
async function post(text, chip) {
  if (busy) return false;
  busy = true;
  for (const b of document.querySelectorAll(".composer button")) b.disabled = true;
  const t = draft.whole ? null : Math.round((chip ? player.now() : draft.t) * 10) / 10;
  const key = JSON.stringify([current.key, t, text]);
  if (pending?.key !== key) pending = { key, rid: random(15) };
  try {
    const c = await backend.add({ v: current.key, t, text, chip, name: name ?? $("name").value.trim(), rid: pending.rid });
    pending = null;
    keepName();
    if (!set.comments.some((x) => x.id === c.id)) set.comments.push(c);
    paintComments();
    const undo = el("button", { type: "button", class: "text", on: { click: () => remove(c) } }, "Bỏ góp ý này");
    status(t === null ? `${set.savedWord || "Đã gửi"} "${short(text)}".` : `${set.savedWord || "Đã gửi"} "${short(text)}" tại ${clock(t)}.`, false, undo);
    return true;
  } catch (e) { status(e.message, true); return false; } finally {
    busy = false;
    for (const b of document.querySelectorAll(".composer button")) b.disabled = false;
  }
}
const short = (s) => (s.length > 28 ? `${[...s].slice(0, 26).join("")}...` : s);

$("form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const text = $("text").value.trim();
  if (!text) { status("Bạn viết vài chữ rồi bấm Gửi nhé.", true); $("text").focus(); return; }
  if (await post(text)) { $("text").value = ""; draft.held = false; draft.whole = false; draft.t = player.now(); paintWhen(); }
});

// Browsers inside chat apps often block pop-up questions, so everything is said on the page itself.
function warn(place, text) {
  place.querySelector(".warn")?.remove();
  place.append(el("p", { class: "warn status bad", role: "alert" }, text));
}
async function remove(c, button) {
  if (button && button.dataset.sure !== "1") {
    button.dataset.sure = "1";
    button.textContent = "Bấm lần nữa để xoá";
    setTimeout(() => { button.dataset.sure = ""; button.textContent = "Xoá"; }, 4000);
    return;
  }
  try {
    await backend.remove(c.id).catch((e) => { if (e.status !== 404) throw e; });
    set.comments = set.comments.filter((x) => x.id !== c.id);
    paintComments();
    status("Đã xoá góp ý.");
  } catch (e) { const li = button?.closest("li"); li ? warn(li, e.message) : status(e.message, true); }
}

let editing = null;
function commentItem(c) {
  const jump = () => { active = c.id; if (c.t !== null) player.seek(c.t); player.pause(); paintActive(); document.querySelector(".player").scrollIntoView({ block: "nearest" }); };
  const li = el("li", { class: "comment", color: colorOf(c.name) },
    el("div", { class: "top" },
      c.t === null ? el("span", { class: "jump" }, "Cả video") : el("button", { type: "button", class: "jump", "aria-label": `Xem lại đoạn ${clock(c.t)}`, on: { click: jump } }, clock(c.t)),
      el("span", { class: "by" }, c.name || "Ẩn danh", c.mine && " (bạn)"),
      el("small", {}, ago(c.at), c.edited && ", đã sửa")));
  li.dataset.id = c.id;
  if (editing === c.id) {
    const box = el("textarea", { rows: "3", maxlength: "1000", "aria-label": "Sửa góp ý" });
    box.value = c.text;
    li.append(box, el("div", { class: "own" },
      el("button", { type: "button", class: "text", on: { click: async () => {
        try { Object.assign(c, { chip: false }, await backend.edit(c.id, box.value)); editing = null; paintComments(); status("Đã sửa góp ý."); } catch (e) { warn(li, e.message); }
      } } }, "Lưu"),
      el("button", { type: "button", class: "text", on: { click: () => { editing = null; paintComments(); } } }, "Thôi")));
    queueMicrotask(() => box.focus());
  } else {
    const p = el("p", {}, c.text);
    li.append(p);
    if (c.t !== null) li.addEventListener("click", (e) => { if (!e.target.closest("button") && !String(getSelection())) jump(); });
    if (c.mine) li.append(el("div", { class: "own" },
      el("button", { type: "button", class: "text", on: { click: () => { editing = c.id; paintComments(); } } }, "Sửa"),
      el("button", { type: "button", class: "text", on: { click: (e) => remove(c, e.currentTarget) } }, "Xoá")));
  }
  return li;
}

function paintComments() {
  const mine = set.comments.filter((c) => c.v === current.key).sort((a, b) => (a.t ?? -1) - (b.t ?? -1) || a.at - b.at);
  $("listTitle").textContent = `${set.showOthers ? "Mọi người góp ý" : "Góp ý của bạn"}${mine.length ? ` (${mine.length})` : ""}`;
  $("list").replaceChildren(...(mine.length ? mine.map(commentItem) : [el("li", { class: "empty" }, "Chưa có góp ý nào cho bản này. Bạn mở đầu nhé!")]));
  player.marks(mine.map((c) => ({ id: c.id, t: c.t, color: colorOf(c.name), label: `${clock(c.t ?? 0)}, ${c.name || "Ẩn danh"}: ${short(c.text)}`, go: () => {
    active = c.id; player.seek(c.t); player.pause(); paintActive();
    document.querySelector(`.comment[data-id="${c.id}"]`)?.scrollIntoView({ block: "nearest" });
  } })));
  paintActive();
}
function paintActive() {
  player.highlight(active);
  for (const li of $("list").children) li.classList.toggle("on", li.dataset.id === active);
}

function paintVersions() {
  if (set.versions.length < 2) return;
  $("versions").hidden = $("vote").hidden = false;
  $("versions").replaceChildren(...set.versions.map((v) => el("button", { type: "button", "aria-pressed": String(v === current), on: { click: () => show(v) } },
    el("b", {}, v.key), v.label, set.vote === v.key && el("span", { class: "heart", role: "img", "aria-label": "bản bạn thích nhất" }, "♥"))));
  const on = set.vote === current.key;
  $("vote").setAttribute("aria-pressed", String(on));
  $("vote").textContent = on ? `♥ Bạn chọn bản ${current.key}` : "Mình thích bản này nhất";
}
$("vote").addEventListener("click", async () => {
  const before = set.vote;
  set.vote = before === current.key ? null : current.key;
  paintVersions();
  try { await backend.vote(set.vote); } catch (e) { set.vote = before; paintVersions(); status(e.message, true); }
});

function paintQuestions() {
  const mine = (set.answers[current.key] ??= {});
  $("questions").replaceChildren(...Object.entries(set.questions).map(([q, { q: title, a }]) => el("fieldset", {}, el("legend", {}, title),
    el("div", { class: "options" }, ...Object.entries(a).map(([o, label]) => el("button", { type: "button", "aria-pressed": String(mine[q] === o), on: { click: async (e) => {
      const before = mine[q];
      const next = before === o ? null : o;
      const group = [...e.currentTarget.parentNode.children];
      const paint = (v) => group.forEach((b, i) => b.setAttribute("aria-pressed", String(Object.keys(a)[i] === v)));
      next ? (mine[q] = next) : delete mine[q];
      paint(next);
      try { await backend.answer(current.key, q, next); } catch (err) { before ? (mine[q] = before) : delete mine[q]; paint(before); warn($("questions"), err.message); }
    } } }, label))))));
}

function show(v) {
  // An unfinished text stays in the box and moves along to the chosen version.
  current = v;
  active = editing = null;
  draft = { t: 0, whole: draft.whole, held: false };
  backend.show(player, v);
  paintWhen(); paintVersions(); paintComments(); paintQuestions();
}

export async function start(from) {
  backend = from;
  try { set = await backend.load(); } catch (e) {
    if (e.status === 410 || e.status === 404) return location.reload();
    status("Chưa tải được trang.", true, el("button", { type: "button", class: "text", on: { click: () => start(from) } }, "Thử lại"));
    return;
  }
  $("chips").replaceChildren(...set.chips.map((c) => el("button", { type: "button", on: { click: () => post(c, true) } }, c)));
  $("seen").textContent = set.hint;
  $("privacy").textContent = set.privacy;
  if (set.saveLabel) $("save").textContent = set.saveLabel;
  paintName();
  show(set.versions[0]);
  if (backend.live) setInterval(refresh, 30000);
}
async function refresh() {
  if (document.hidden || busy || editing) return;
  try {
    const d = await backend.load();
    if (busy || editing) return;
    const same = JSON.stringify(d.comments) === JSON.stringify(set.comments);
    set.comments = d.comments;
    if (!same) paintComments();
  } catch {}
}
