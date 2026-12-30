// The message a friend sends back: text a person can read, then one line for the import box.
import { clock } from "./chung.js";

const hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
function base64(b) {
  let s = "";
  for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192));
  return btoa(s).replace(/=+$/, "");
}

// Only letters, digits, + and /, so chat apps have nothing to turn into bold text or a smiley.
export async function codeLine(value) {
  let body = new TextEncoder().encode(JSON.stringify(value)), kind = "j";
  try {
    const small = new Uint8Array(await new Response(new Blob([body]).stream().pipeThrough(new CompressionStream("deflate-raw"))).arrayBuffer());
    if (small.length < body.length) { body = small; kind = "d"; }
  } catch {}
  return `GOPY1${kind}${hex(await crypto.subtle.digest("SHA-256", body)).slice(0, 8)}${base64(body)}`;
}

export async function message(set, state, name) {
  const many = set.versions.length > 1;
  const lines = [`Góp ý của ${name || "Ẩn danh"} cho video "${set.title}"`];
  const voted = set.versions.find((v) => v.key === state.vote);
  if (voted) lines.push(`Thích nhất: bản ${voted.key} (${voted.label})`);
  for (const v of set.versions) {
    const own = state.comments.filter((c) => c.v === v.key).sort((a, b) => (a.t ?? -1) - (b.t ?? -1));
    const answers = Object.entries(state.answers[v.key] || {});
    if (!own.length && !answers.length) continue;
    lines.push("");
    if (many) lines.push(`Bản ${v.key} (${v.label})`);
    for (const c of own) lines.push(`${c.t === null ? "Cả video" : clock(c.t)} ${c.text}`);
    for (const [q, a] of answers) lines.push(`${set.questions[q].q} ${set.questions[q].a[a]}`);
  }
  lines.push("", await codeLine({
    s: set.id, p: state.person, t: state.at, n: name, v: state.vote,
    c: state.comments.map((c) => [c.v, c.t, c.text, c.chip ? 1 : 0, c.id]), a: state.answers,
  }));
  return lines.join("\n");
}
