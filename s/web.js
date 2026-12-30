// Static edition: everything arrives locked, is opened on this phone, and feedback stays here
// until the friend sends it.
import { el } from "./chung.js";
import { LINK, openIndex, readLocked } from "./khoa.js";
import { message } from "./tin.js";
import { random, start, store } from "./trang.js";

const $ = (id) => document.getElementById(id);
const session = {
  get(k) { try { return sessionStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { sessionStorage.setItem(k, v); } catch {} },
};
const [, setId, secret] = LINK.exec(location.hash.slice(1)) || [];
addEventListener("hashchange", () => location.reload());

let set, key;
const file = (name) => `d/${setId}/${name}.bin`;

/* ---------- unlocking ---------- */
async function unlock(password) {
  const r = await fetch(file("index"));
  if (r.status === 404) throw Object.assign(new Error("Video này không còn ở đây nữa. Bạn hỏi lại người gửi link nhé."), { gone: true });
  if (!r.ok) throw new Error("Chưa tải được. Bạn kiểm tra mạng rồi thử lại nhé.");
  const data = new Uint8Array(await r.arrayBuffer());
  try { ({ key, value: set } = await openIndex(password, secret, setId, data)); } catch { throw new Error("Chưa mở được. Bạn xem lại mật khẩu và link giúp mình nhé."); }
  set.id = setId;
}
function lockSay(text) { $("lockStatus").textContent = text; }
async function tryOpen(password, quiet) {
  $("open").disabled = true;
  lockSay("Đang mở khoá...");
  try {
    await unlock(password);
    session.set(`gopy-mo:${setId}`, password);
    lockSay("");
    await enter();
  } catch (e) {
    lockSay(quiet && !e.gone ? "" : e instanceof TypeError ? "Chưa tải được. Bạn kiểm tra mạng rồi thử lại nhé." : e.message);
    $("password").select();
  } finally { $("open").disabled = false; }
}
$("lockForm").addEventListener("submit", (e) => {
  e.preventDefault();
  if ($("password").value.trim()) tryOpen($("password").value); else lockSay("Bạn nhập mật khẩu người gửi link đã cho nhé.");
});

/* ---------- locked files ---------- */
async function download(what, type, { signal, progress } = {}) {
  const get = (from) => fetch(file(what.f), { signal, headers: from ? { range: `bytes=${from}-` } : {} });
  return URL.createObjectURL(new Blob(await readLocked(key, setId, what, get, { signal, progress }), { type }));
}

const ready = new Map(); // version -> blob address, the three most recent
let loading = null;
const posters = new Map();
async function show(player, v) {
  loading?.abort();
  const mine = (loading = new AbortController());
  const { signal } = mine;
  player.show(v, ready.get(v.key) || null, posters.get(v.key) || "");
  if (!posters.has(v.key)) download(v.thumb, "image/jpeg", { signal }).then((u) => { posters.set(v.key, u); if (!signal.aborted) player.poster(u); }, () => {});
  if (ready.has(v.key)) return;
  const mb = (v.video.size / 1048576).toFixed(0);
  player.note(`Đang tải video (${mb} MB)...`);
  try {
    const url = await download(v.video, "video/mp4", { signal, progress: (p) => { if (!signal.aborted) player.note(`Đang tải video: ${Math.floor(p * 100)}% của ${mb} MB`); } });
    if (signal.aborted) return URL.revokeObjectURL(url);
    ready.set(v.key, url);
    if (ready.size > 3) { const old = ready.keys().next().value; URL.revokeObjectURL(ready.get(old)); ready.delete(old); }
    player.ready(url);
  } catch { if (!signal.aborted) player.failed("Video chưa tải được. Chạm để thử lại.", () => show(player, v)); }
}

/* ---------- feedback kept on this phone ---------- */
let state, text = "";
const stateKey = `gopy-web:${setId}`;
const nameNow = () => ($("nameBox").hidden ? store.get("gopy:ten") || "" : $("name").value.trim()).slice(0, 40);
const count = () => state.comments.length + (state.vote ? 1 : 0) + Object.values(state.answers).reduce((n, a) => n + Object.keys(a).length, 0);

async function changed(touch = true) {
  if (touch) state.at = Math.max(Date.now(), (state.at || 0) + 1);
  store.set(stateKey, JSON.stringify(state));
  const at = state.at, t = await message(set, state, nameNow());
  if (at === state.at) text = t; // ready before the tap: sharing must start right at the tap
  paintSend();
}
function paintSend(note) {
  const n = count(), unsent = n && state.sentAt !== state.at;
  $("send").disabled = !n;
  $("sendBar").classList.toggle("unsent", Boolean(unsent));
  $("sendNote").textContent = note || (unsent ? `Bạn có ${n} góp ý chưa gửi. Góp ý chỉ tới người gửi link khi bạn bấm Gửi.` : "Góp ý chỉ tới người gửi link khi bạn bấm Gửi.");
}
async function copy() {
  try { await navigator.clipboard.writeText(text); } catch {
    $("manual").hidden = false;
    $("manualText").value = text;
    $("manualText").focus();
    $("manualText").select();
    let ok = false;
    try { ok = document.execCommand("copy"); } catch {}
    if (!ok) return paintSend("Bạn giữ vào khung chữ, chọn tất cả rồi chép, sau đó dán cho người gửi link nhé.");
    $("manual").hidden = true;
  }
  sent("Đã chép góp ý. Giờ bạn dán vào khung chat với người gửi link là xong.");
}
function sent(note) {
  state.sentAt = state.at;
  store.set(stateKey, JSON.stringify(state));
  $("copyInstead").hidden = true;
  paintSend(note);
}
$("send").addEventListener("click", async () => {
  if (!navigator.share) return copy();
  try {
    await navigator.share({ text });
    sent("Cảm ơn bạn! Nhớ bấm gửi trong ứng dụng vừa mở nhé.");
  } catch (e) {
    if (e.name !== "AbortError") return copy();
    $("copyInstead").hidden = false;
    paintSend("Chưa gửi. Bạn bấm Gửi lại, hoặc chép rồi dán vào khung chat.");
  }
});
$("copyInstead").addEventListener("click", copy);
document.addEventListener("visibilitychange", () => { if (!document.hidden && state) paintSend(); });

const refuse = (t) => { throw new Error(t); };
const backend = {
  async load() {
    return {
      ...set, showOthers: false, vote: state.vote, answers: structuredClone(state.answers),
      comments: state.comments.map((c) => ({ ...c })), savedWord: "Đã ghi", saveLabel: "Ghi lại",
      hint: "Góp ý được ghi trên máy này. Xong hết thì bấm Gửi góp ý ở cuối màn hình.",
      privacy: "Bạn không cần tài khoản. Tên và góp ý chỉ nằm trong trình duyệt trên máy này cho tới khi bạn bấm Gửi góp ý. Lúc đó bạn chọn gửi cho ai, và người đó đọc được tên cùng góp ý của bạn. Trước khi gửi, bạn sửa hoặc xoá lúc nào cũng được.",
    };
  },
  async add({ v, t, text: said, chip, name }) {
    said = said.trim();
    if (!said) refuse("Bạn chưa viết gì cả.");
    if (state.comments.length >= 60) refuse("Bạn góp ý nhiều lắm rồi, cảm ơn bạn! Giờ bấm Gửi góp ý nhé.");
    const c = { id: random(9), v, t, text: said.slice(0, 1000), name, at: Date.now(), mine: true, ...(chip && { chip: true }) };
    state.comments.push(c);
    store.set("gopy:ten", name);
    await changed();
    return { ...c };
  },
  async edit(id, said) {
    const c = state.comments.find((x) => x.id === id) || refuse("Không tìm thấy góp ý này.");
    if (!said.trim()) refuse("Bạn chưa viết gì cả.");
    Object.assign(c, { text: said.trim().slice(0, 1000), edited: true, chip: false });
    await changed();
    return { ...c };
  },
  async remove(id) { state.comments = state.comments.filter((c) => c.id !== id); await changed(); },
  async vote(v) { state.vote = v; await changed(); },
  async answer(v, q, a) { const mine = (state.answers[v] ??= {}); if (a) mine[q] = a; else delete mine[q]; await changed(); },
  show,
};

async function enter() {
  document.title = set.title;
  $("title").textContent = set.title;
  $("askText").textContent = set.ask;
  try { state = JSON.parse(store.get(stateKey)); } catch {}
  if (!state?.person || !Array.isArray(state.comments)) state = { person: random(12), comments: [], answers: {}, vote: null, at: 0, sentAt: 0 };
  $("lock").hidden = true;
  for (const e of document.querySelectorAll("[data-open]")) e.hidden = false;
  $("name").addEventListener("input", () => { store.set("gopy:ten", $("name").value.trim()); changed(count() > 0); });
  await changed(false);
  await start(backend);
}

if (!setId) {
  $("lockForm").hidden = $("lockHint").hidden = true;
  lockSay("Link bị thiếu vài chữ. Bạn mở lại đúng link đã nhận, hoặc nhờ người gửi chép lại giúp nhé.");
} else if (!globalThis.crypto?.subtle) {
  $("lockForm").hidden = $("lockHint").hidden = true;
  lockSay("Trình duyệt này cũ quá nên không mở khoá được. Bạn thử Chrome hoặc Safari nhé.");
} else {
  const known = session.get(`gopy-mo:${setId}`);
  if (known) tryOpen(known, true); else $("password").focus({ preventScroll: true });
}
