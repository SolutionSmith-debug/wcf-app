// Passkeys (WebAuthn), checked with Web Crypto and nothing else: no attestation, ES256 and RS256 only.
//
// What is checked, from the WebAuthn spec (Level 2, sections 7.1 and 7.2):
//  - the browser's own note of the request: its type, the one-time challenge this browser was given, this site's
//    address, and that it wasn't made inside another site's frame;
//  - the authenticator's data: made for this site, the person was present AND verified (face, fingerprint or the
//    device's own PIN), and on sign-in a signature counter that never goes backwards once it has started counting;
//  - on sign-in, the signature over both, with the public key saved when the passkey was added.
// Which company made the authenticator (attestation) isn't asked for or trusted: the app needs only the key.
// The private key never leaves the member's device or password manager.

import { b64ToBytes, b64url } from "./crypto";

/** ES256 (P-256) and RS256: every phone, computer and password manager offers one of these. */
export const PASSKEY_ALGS = [-7, -257] as const;
export type PasskeyAlg = (typeof PASSKEY_ALGS)[number];

/** Anything about a passkey that doesn't add up. Never says which part, to the member or anyone else. */
export class PasskeyNo extends Error {
  constructor(public why: string) {
    super(why);
  }
}
const no = (why: string): never => {
  throw new PasskeyNo(why);
};

// ── CBOR (RFC 8949), only what WebAuthn uses ─────────────────────────────────
// Whole numbers, byte and text strings, arrays, maps, true, false and null, with lengths given up front.
// Anything else (tags, floats, open-ended lengths, repeated map keys, very deep nesting) is refused.

export type Cbor = number | string | Uint8Array | boolean | null | Cbor[] | Map<number | string, Cbor>;
const MAX_DEPTH = 6;
const MAX_ITEMS = 64;
const utf8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: false });

function need(b: Uint8Array, at: number, n: number): void {
  if (n < 0 || at + n > b.length) no("cbor_short");
}

/** One CBOR item starting at `at`. Returns it and where it ended. */
export function cborItem(b: Uint8Array, at = 0, depth = 0): [Cbor, number] {
  if (depth > MAX_DEPTH) no("cbor_deep");
  need(b, at, 1);
  const major = b[at] >> 5, info = b[at] & 31;
  let p = at + 1;
  if (major === 7) {
    if (info === 20) return [false, p];
    if (info === 21) return [true, p];
    if (info === 22) return [null, p];
    return no("cbor_simple");
  }
  let n: number;
  if (info < 24) n = info;
  else if (info === 24) { need(b, p, 1); n = b[p]; p += 1; }
  else if (info === 25) { need(b, p, 2); n = (b[p] << 8) | b[p + 1]; p += 2; }
  else if (info === 26) { need(b, p, 4); n = new DataView(b.buffer, b.byteOffset + p, 4).getUint32(0); p += 4; }
  else if (info === 27) {
    need(b, p, 8);
    const v = new DataView(b.buffer, b.byteOffset + p, 8);
    const hi = v.getUint32(0);
    if (hi > 0x1fffff) no("cbor_big"); // past what a JavaScript number holds exactly
    n = hi * 2 ** 32 + v.getUint32(4);
    p += 8;
  } else return no("cbor_length");
  switch (major) {
    case 0: return [n, p];
    case 1: return [-1 - n, p];
    case 2: need(b, p, n); return [b.slice(p, p + n), p + n];
    case 3: {
      need(b, p, n);
      let s: string;
      try {
        s = utf8.decode(b.subarray(p, p + n));
      } catch {
        return no("cbor_text");
      }
      return [s, p + n];
    }
    case 4: {
      if (n > MAX_ITEMS) no("cbor_many");
      const out: Cbor[] = [];
      for (let i = 0; i < n; i++) {
        const [v, q] = cborItem(b, p, depth + 1);
        out.push(v);
        p = q;
      }
      return [out, p];
    }
    case 5: {
      if (n > MAX_ITEMS) no("cbor_many");
      const out = new Map<number | string, Cbor>();
      for (let i = 0; i < n; i++) {
        const [k, q] = cborItem(b, p, depth + 1);
        if ((typeof k !== "number" && typeof k !== "string") || out.has(k)) no("cbor_key");
        const [v, r] = cborItem(b, q, depth + 1);
        out.set(k as number | string, v);
        p = r;
      }
      return [out, p];
    }
    default:
      return no("cbor_tag");
  }
}

/** A whole buffer that must be exactly one CBOR map. */
function cborMap(b: Uint8Array): Map<number | string, Cbor> {
  const [v, end] = cborItem(b);
  if (!(v instanceof Map) || end !== b.length) no("cbor_shape");
  return v as Map<number | string, Cbor>;
}

// ── authenticator data ───────────────────────────────────────────────────────

const UP = 0x01, UV = 0x04, BE = 0x08, BS = 0x10, AT = 0x40, ED = 0x80;

export interface AuthData {
  rpIdHash: Uint8Array;
  flags: number;
  signCount: number;
  /** Present only when a passkey is being added. */
  credentialId?: Uint8Array;
  /** The COSE public key, exactly as the authenticator sent it. */
  publicKey?: Uint8Array;
}

export function parseAuthData(a: Uint8Array): AuthData {
  if (a.length < 37) no("authdata_short");
  const flags = a[32];
  const out: AuthData = { rpIdHash: a.slice(0, 32), flags, signCount: new DataView(a.buffer, a.byteOffset + 33, 4).getUint32(0) };
  let p = 37;
  if (flags & AT) {
    need(a, p, 18);
    const len = (a[p + 16] << 8) | a[p + 17];
    p += 18;
    if (len < 16 || len > 1023) no("credential_id_length");
    need(a, p, len);
    out.credentialId = a.slice(p, p + len);
    p += len;
    const [, end] = cborItem(a, p);
    out.publicKey = a.slice(p, end);
    p = end;
  }
  if (flags & ED) p = cborItem(a, p)[1];
  if (p !== a.length) no("authdata_trailing");
  return out;
}

// ── public keys ──────────────────────────────────────────────────────────────

/** A COSE key as Web Crypto takes it. Only P-256 with ES256, and RSA (2048 bits or more) with RS256. */
export function coseToJwk(cose: Uint8Array): { alg: PasskeyAlg; jwk: JsonWebKey } {
  const m = cborMap(cose);
  const kty = m.get(1), alg = m.get(3);
  const bytes = (k: number): Uint8Array => {
    const v = m.get(k);
    return v instanceof Uint8Array ? v : no("cose_field");
  };
  if (alg === -7) {
    if (kty !== 2 || m.get(-1) !== 1) no("cose_ec");
    const x = bytes(-2), y = bytes(-3);
    if (x.length !== 32 || y.length !== 32) no("cose_ec_size");
    return { alg: -7, jwk: { kty: "EC", crv: "P-256", x: b64url(x), y: b64url(y), ext: true } };
  }
  if (alg === -257) {
    if (kty !== 3) no("cose_rsa");
    const n = bytes(-1), e = bytes(-2);
    if (n.length < 256 || n.length > 1024 || e.length < 1 || e.length > 8) no("cose_rsa_size");
    return { alg: -257, jwk: { kty: "RSA", n: b64url(n), e: b64url(e), alg: "RS256", ext: true } };
  }
  return no("cose_alg");
}

async function importKey(cose: Uint8Array): Promise<{ alg: PasskeyAlg; key: CryptoKey }> {
  const { alg, jwk } = coseToJwk(cose);
  try {
    const key = alg === -7
      ? await crypto.subtle.importKey("jwk", jwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"])
      : await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
    return { alg, key };
  } catch {
    return no("key_import");
  }
}

/** ECDSA signatures arrive DER-wrapped; Web Crypto wants r and s side by side, 32 bytes each. */
export function derToRaw(sig: Uint8Array): Uint8Array {
  let p = 0;
  const byte = () => (p < sig.length ? sig[p++] : no("der_short"));
  if (byte() !== 0x30) no("der_seq");
  let len = byte();
  if (len === 0x81) len = byte();
  else if (len & 0x80) no("der_length");
  if (p + len !== sig.length) no("der_length");
  const int = (): Uint8Array => {
    if (byte() !== 0x02) no("der_int");
    const l = byte();
    if (l < 1 || l > 33 || p + l > sig.length) no("der_int_length");
    let v = sig.subarray(p, p + l);
    p += l;
    while (v.length > 1 && v[0] === 0) v = v.subarray(1);
    if (v.length > 32) no("der_int_size");
    const out = new Uint8Array(32);
    out.set(v, 32 - v.length);
    return out;
  };
  const r = int(), s = int();
  if (p !== sig.length) no("der_trailing");
  const out = new Uint8Array(64);
  out.set(r);
  out.set(s, 32);
  return out;
}

// ── the browser's note of the request ────────────────────────────────────────

export interface Expect {
  /** The challenge this browser was given, base64url. */
  challenge: string;
  /** This site's own address, like https://app.warriorschoice.org. */
  origin: string;
  /** This site's host name, which passkeys are made for. */
  rpId: string;
}

function checkClientData(json: Uint8Array, type: "webauthn.create" | "webauthn.get", x: Expect): void {
  let c: Record<string, unknown>;
  try {
    c = JSON.parse(utf8.decode(json)) as Record<string, unknown>;
  } catch {
    return no("client_json");
  }
  if (!c || typeof c !== "object") no("client_json");
  if (c.type !== type) no("client_type");
  if (c.challenge !== x.challenge) no("client_challenge");
  if (c.origin !== x.origin) no("client_origin");
  if (c.crossOrigin === true || c.topOrigin !== undefined) no("client_frame");
}

async function sha256(b: Uint8Array): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", b));
}
function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && crypto.subtle.timingSafeEqual(a, b);
}

async function checkAuthData(a: AuthData, x: Expect): Promise<void> {
  if (!sameBytes(a.rpIdHash, await sha256(new TextEncoder().encode(x.rpId)))) no("rp_id");
  if (!(a.flags & UP)) no("not_present");
  if (!(a.flags & UV)) no("not_verified");
  if (a.flags & BS && !(a.flags & BE)) no("backup_flags");
}

// ── what the browser sends ───────────────────────────────────────────────────

/** base64url text of at most `max` bytes once decoded. */
function field(o: unknown, k: string, max: number): Uint8Array {
  const v = o && typeof o === "object" ? (o as Record<string, unknown>)[k] : undefined;
  if (typeof v !== "string" || v.length < 1 || v.length > Math.ceil((max * 4) / 3) || !/^[A-Za-z0-9_-]+$/.test(v)) no("field_" + k);
  try {
    return b64ToBytes(v as string);
  } catch {
    return no("field_" + k);
  }
}

/** The passkey's id as the browser sent it, checked for shape only. Null when it can't be one. */
export function credentialIdOf(cred: unknown): string | null {
  if (!cred || typeof cred !== "object") return null;
  const { id, rawId, type } = cred as Record<string, unknown>;
  if (type !== "public-key" || typeof id !== "string" || id !== rawId || id.length < 22 || id.length > 1366 || !/^[A-Za-z0-9_-]+$/.test(id)) return null;
  return id;
}

export interface NewPasskey { id: string; publicKey: string; alg: PasskeyAlg; signCount: number }

/** A passkey being added (navigator.credentials.create). Returns what to keep. */
export async function checkNewPasskey(cred: unknown, x: Expect): Promise<NewPasskey> {
  const id = credentialIdOf(cred) ?? no("credential");
  const r = (cred as { response?: unknown }).response;
  checkClientData(field(r, "clientDataJSON", 4096), "webauthn.create", x);
  const att = cborMap(field(r, "attestationObject", 32768));
  const raw = att.get("authData");
  if (typeof att.get("fmt") !== "string" || !(att.get("attStmt") instanceof Map) || !(raw instanceof Uint8Array)) no("attestation_shape");
  const a = parseAuthData(raw as Uint8Array);
  await checkAuthData(a, x);
  if (!(a.flags & AT) || !a.credentialId || !a.publicKey) no("no_credential");
  if (b64url(a.credentialId!) !== id) no("credential_id");
  const { alg } = await importKey(a.publicKey!);
  return { id, publicKey: b64url(a.publicKey!), alg, signCount: a.signCount };
}

export interface SavedPasskey { publicKey: string; signCount: number; userHandle: string }

/** A sign-in with a saved passkey (navigator.credentials.get). Returns its new signature count. */
export async function checkPasskeySignIn(cred: unknown, saved: SavedPasskey, x: Expect): Promise<{ signCount: number }> {
  if (!credentialIdOf(cred)) no("credential");
  const r = (cred as { response?: unknown }).response;
  const clientJson = field(r, "clientDataJSON", 4096);
  checkClientData(clientJson, "webauthn.get", x);
  const rawAuth = field(r, "authenticatorData", 4096);
  const a = parseAuthData(rawAuth);
  await checkAuthData(a, x);
  if (a.flags & AT) no("unexpected_credential");
  // A passkey that holds its account (every passkey added here does) says whose it is. It must be this account's.
  if (b64url(field(r, "userHandle", 64)) !== saved.userHandle) no("user_handle");

  const { alg, key } = await importKey(b64ToBytes(saved.publicKey));
  const signed = new Uint8Array(rawAuth.length + 32);
  signed.set(rawAuth);
  signed.set(await sha256(clientJson), rawAuth.length);
  const sig = field(r, "signature", 1024);
  const ok = alg === -7
    ? await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key, derToRaw(sig), signed)
    : await crypto.subtle.verify({ name: "RSASSA-PKCS1-v1_5" }, key, sig, signed);
  if (!ok) no("signature");
  // Synced passkeys always say 0. One that counts must count up, or it may have been copied.
  if ((a.signCount !== 0 || saved.signCount !== 0) && a.signCount <= saved.signCount) no("counter");
  return { signCount: a.signCount };
}
