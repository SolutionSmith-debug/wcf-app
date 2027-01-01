// Small Web Crypto helpers: random ids, SHA-256, PKCE, AES-GCM for tokens at rest.

const enc = new TextEncoder();
const dec = new TextDecoder();

export function b64url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function bytesToB64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
export function b64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64.replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** 32 random bytes, base64url. Used for session ids, OAuth state and PKCE verifiers. */
export function randomToken(): string {
  return b64url(crypto.getRandomValues(new Uint8Array(32)));
}

export async function sha256Hex(s: string): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(s)));
  return [...d].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function pkceChallenge(verifier: string): Promise<string> {
  return b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(verifier))));
}

const keyCache = new Map<string, Promise<CryptoKey>>();
function aesKey(b64: string): Promise<CryptoKey> {
  let k = keyCache.get(b64);
  if (!k) {
    const raw = b64ToBytes(b64);
    if (raw.length !== 32) throw new Error("TOKEN_ENC_KEY must be 32 bytes (base64)");
    k = crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
    keyCache.set(b64, k);
  }
  return k;
}

/** AES-GCM encrypt; output = base64url(iv || ciphertext). */
export const seal = (keyB64: string, plain: string): Promise<string> => sealWith(keyB64, plain, crypto.getRandomValues(new Uint8Array(12)));
/** The same words always give the same seal, so a page that reads again still knows a record by the ref it has. The iv comes from the words themselves (keyed), so no two different ones share it. */
export const sealSame = async (keyB64: string, label: string, plain: string): Promise<string> =>
  sealWith(keyB64, plain, Uint8Array.from((await mac(keyB64, `iv ${label}`, plain)).slice(0, 24).match(/../g)!, (h) => parseInt(h, 16)));
async function sealWith(keyB64: string, plain: string, iv: Uint8Array<ArrayBuffer>): Promise<string> {
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await aesKey(keyB64), enc.encode(plain)));
  const out = new Uint8Array(iv.length + ct.length);
  out.set(iv);
  out.set(ct, iv.length);
  return b64url(out);
}

export async function open(keyB64: string, sealed: string): Promise<string> {
  const all = b64ToBytes(sealed);
  const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: all.slice(0, 12) }, await aesKey(keyB64), all.slice(12));
  return dec.decode(pt);
}

const macCache = new Map<string, Promise<CryptoKey>>();
/** Keyed hash (HMAC-SHA256, hex). `label` keeps each use separate, so one kind can never stand in for another. */
export async function mac(keyB64: string, label: string, value: string): Promise<string> {
  let k = macCache.get(keyB64);
  if (!k) {
    const raw = b64ToBytes(keyB64);
    if (raw.length !== 32) throw new Error("the key must be 32 bytes (base64)");
    k = crypto.subtle.importKey("raw", raw, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    macCache.set(keyB64, k);
  }
  const d = new Uint8Array(await crypto.subtle.sign("HMAC", await k, enc.encode(`${label}\n${value}`)));
  return [...d].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** A random id with our own mark on it, so a made-up one is refused without asking the database. */
export async function signedToken(keyB64: string, label: string): Promise<string> {
  const raw = randomToken();
  return `${raw}.${(await mac(keyB64, label, raw)).slice(0, 32)}`;
}
export async function isSignedToken(keyB64: string, label: string, token: string | undefined): Promise<boolean> {
  const m = /^([\w-]{43})\.([0-9a-f]{32})$/.exec(token ?? "");
  return m !== null && sameHex((await mac(keyB64, label, m[1])).slice(0, 32), m[2]);
}

/** An unbiased random 6-digit code, leading zeros kept. */
export function sixDigits(): string {
  const box = new Uint32Array(1);
  do crypto.getRandomValues(box); while (box[0] >= 4_294_000_000);
  return String(box[0] % 1_000_000).padStart(6, "0");
}

/** Compare two hex digests without leaking where they differ. */
export function sameHex(a: string, b: string): boolean {
  const x = enc.encode(a), y = enc.encode(b);
  return x.byteLength === y.byteLength && crypto.subtle.timingSafeEqual(x, y);
}
