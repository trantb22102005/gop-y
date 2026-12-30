// Locking and unlocking, the same code in the browser and in the tool that writes the files.
// Key = PBKDF2-SHA256 over password + "\n" + the secret that exists only in the link.
// Every piece is AES-256-GCM with its own random IV, tied to set, file, position and count,
// so a piece that is swapped, reordered, missing or changed does not open.
export const CHUNK = 1 << 20;
export const ROUNDS = 600000;
export const LINK = /^([0-9a-f]{20})\.([A-Za-z0-9]{26})$/;
const MAGIC = "GOPYWEB1";
const bytes = (s) => new TextEncoder().encode(s);

export const cleanPassword = (p) => p.normalize("NFC").trim();

export async function makeKey(password, secret, salt) {
  const raw = await crypto.subtle.importKey("raw", bytes(`${cleanPassword(password)}\n${secret}`), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt, iterations: ROUNDS }, raw, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}
const label = (set, file, i, n) => bytes(`${MAGIC}|${set}|${file}|${i}|${n}`);

export async function seal(key, set, file, i, n, data) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const box = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: label(set, file, i, n) }, key, data));
  const out = new Uint8Array(12 + box.length);
  out.set(iv);
  out.set(box, 12);
  return out;
}
export async function unseal(key, set, file, i, n, box) {
  if (box.length < 28) throw new Error("short");
  return new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: box.subarray(0, 12), additionalData: label(set, file, i, n) }, key, box.subarray(12)));
}

// Contents page of a set: magic (8), salt (16), one sealed piece of JSON.
export async function sealIndex(password, secret, set, value) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await makeKey(password, secret, salt);
  const box = await seal(key, set, "index", 0, 1, bytes(JSON.stringify(value)));
  const out = new Uint8Array(24 + box.length);
  out.set(bytes(MAGIC));
  out.set(salt, 8);
  out.set(box, 24);
  return { key, file: out };
}
export async function openIndex(password, secret, set, file) {
  if (new TextDecoder().decode(file.subarray(0, 8)) !== MAGIC) throw new Error("format");
  const key = await makeKey(password, secret, file.slice(8, 24));
  return { key, value: JSON.parse(new TextDecoder().decode(await unseal(key, set, "index", 0, 1, file.subarray(24)))) };
}

// Opens a file piece by piece as it arrives. `get(from)` fetches from that byte on; after a dropped
// connection it is asked again from the last good piece. A changed file is never retried.
export async function readLocked(key, set, { f, size, n }, get, { signal, progress = () => {}, wait = 700 } = {}) {
  const parts = [];
  let done = 0, i = 0, fails = 0;
  const wrong = (why) => Object.assign(new Error(why), { fatal: true });
  const box = () => new Uint8Array(Math.max(0, Math.min(CHUNK, size - i * CHUNK)) + 28);
  while (i < n) {
    try {
      const from = i * (CHUNK + 28);
      const r = await get(from);
      if (!r.ok) throw new Error("http");
      if (from && r.status !== 206) { parts.length = 0; done = i = 0; }
      const reader = r.body.getReader();
      let now = box(), have = 0;
      for (;;) {
        const { value, done: end } = await reader.read();
        if (end) break;
        for (let at = 0; at < value.length;) {
          if (i >= n) throw wrong("extra");
          const take = Math.min(now.length - have, value.length - at);
          now.set(value.subarray(at, at + take), have);
          at += take;
          have += take;
          if (have < now.length) continue;
          let plain;
          try { plain = await unseal(key, set, f, i, n, now); } catch { throw wrong("changed"); }
          parts.push(plain);
          done += plain.length;
          i++;
          fails = 0;
          now = box();
          have = 0;
        }
        progress(Math.min(1, (done + have) / size));
      }
      if (i < n) throw new Error("cut");
    } catch (e) {
      if (signal?.aborted || e.fatal || ++fails > 3) throw e;
      await new Promise((r) => setTimeout(r, wait * fails));
    }
  }
  if (done !== size) throw wrong("size");
  return parts;
}
