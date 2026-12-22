// A passkey made in software, for tests: it answers the way a phone or password manager would, and can be told to
// answer wrongly in each of the ways the Worker must refuse.

import { b64ToBytes, b64url } from "../worker/crypto";

type Val = number | string | Uint8Array | boolean | null | Val[] | Map<number | string, Val>;

function head(major: number, n: number): number[] {
  if (n < 24) return [(major << 5) | n];
  if (n < 256) return [(major << 5) | 24, n];
  if (n < 65536) return [(major << 5) | 25, n >> 8, n & 255];
  return [(major << 5) | 26, (n >>> 24) & 255, (n >> 16) & 255, (n >> 8) & 255, n & 255];
}
/** CBOR, the little of it WebAuthn uses. */
export function cbor(v: Val): Uint8Array {
  const out: number[] = [];
  const put = (x: Val): void => {
    if (x === false) out.push(0xf4);
    else if (x === true) out.push(0xf5);
    else if (x === null) out.push(0xf6);
    else if (typeof x === "number") out.push(...(x >= 0 ? head(0, x) : head(1, -1 - x)));
    else if (typeof x === "string") { const b = new TextEncoder().encode(x); out.push(...head(3, b.length), ...b); }
    else if (x instanceof Uint8Array) out.push(...head(2, x.length), ...x);
    else if (Array.isArray(x)) { out.push(...head(4, x.length)); x.forEach(put); }
    else { out.push(...head(5, x.size)); for (const [k, w] of x) { put(k); put(w); } }
  };
  put(v);
  return new Uint8Array(out);
}

const sha256 = async (b: Uint8Array) => new Uint8Array(await crypto.subtle.digest("SHA-256", b));
const cat = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
};
const u32 = (n: number) => new Uint8Array([(n >>> 24) & 255, (n >> 16) & 255, (n >> 8) & 255, n & 255]);
const json = (o: unknown) => new TextEncoder().encode(JSON.stringify(o));

/** ECDSA r||s to DER, the way authenticators send it. */
export function rawToDer(raw: Uint8Array): Uint8Array {
  const int = (x: Uint8Array) => {
    let v = x;
    while (v.length > 1 && v[0] === 0 && !(v[1] & 0x80)) v = v.subarray(1);
    if (v[0] & 0x80) v = cat(new Uint8Array([0]), v);
    return cat(new Uint8Array([2, v.length]), v);
  };
  const body = cat(int(raw.subarray(0, 32)), int(raw.subarray(32)));
  return cat(new Uint8Array([0x30, body.length]), body);
}

export interface Twist {
  origin?: string;
  type?: string;
  challenge?: string;
  rpId?: string;
  /** Authenticator flags: 0x01 present, 0x04 verified. */
  flags?: number;
  crossOrigin?: boolean;
  userHandle?: string;
  /** Sign with this key instead. */
  signWith?: SoftPasskey;
  /** Report this counter instead of counting. */
  counter?: number;
}

export class SoftPasskey {
  readonly credId = crypto.getRandomValues(new Uint8Array(32));
  userHandle = "";
  counter = 0;
  private constructor(public alg: -7 | -257, private keys: CryptoKeyPair, private cose: Uint8Array, private counts: boolean) {}

  /** counts: an authenticator with a signature counter (most synced passkeys always say 0). */
  static async make(alg: -7 | -257 = -7, counts = false): Promise<SoftPasskey> {
    if (alg === -7) {
      const keys = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]) as CryptoKeyPair;
      const j = await crypto.subtle.exportKey("jwk", keys.publicKey) as JsonWebKey;
      const cose = cbor(new Map<number, Val>([[1, 2], [3, -7], [-1, 1], [-2, b64ToBytes(j.x!)], [-3, b64ToBytes(j.y!)]]));
      return new SoftPasskey(alg, keys, cose, counts);
    }
    const keys = await crypto.subtle.generateKey(
      { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"],
    ) as CryptoKeyPair;
    const j = await crypto.subtle.exportKey("jwk", keys.publicKey) as JsonWebKey;
    const cose = cbor(new Map<number, Val>([[1, 3], [3, -257], [-1, b64ToBytes(j.n!)], [-2, b64ToBytes(j.e!)]]));
    return new SoftPasskey(alg, keys, cose, counts);
  }

  get id(): string {
    return b64url(this.credId);
  }

  /** Answer navigator.credentials.create with the options the Worker sent. */
  async create(options: Record<string, any>, origin: string, t: Twist = {}): Promise<Record<string, unknown>> {
    this.userHandle = options.user.id;
    const authData = cat(
      await sha256(new TextEncoder().encode(t.rpId ?? options.rp.id)), new Uint8Array([t.flags ?? 0x45]), u32(this.counts ? ++this.counter : 0),
      new Uint8Array(16), new Uint8Array([0, this.credId.length]), this.credId, this.cose,
    );
    const clientData = json({ type: t.type ?? "webauthn.create", challenge: t.challenge ?? options.challenge, origin: t.origin ?? origin, crossOrigin: t.crossOrigin ?? false });
    const attestationObject = cbor(new Map<string, Val>([["fmt", "none"], ["attStmt", new Map()], ["authData", authData]]));
    return { id: this.id, rawId: this.id, type: "public-key", response: { clientDataJSON: b64url(clientData), attestationObject: b64url(attestationObject), transports: ["internal"] } };
  }

  /** Answer navigator.credentials.get. */
  async get(options: Record<string, any>, origin: string, t: Twist = {}): Promise<Record<string, unknown>> {
    const count = t.counter ?? (this.counts ? ++this.counter : 0);
    const authData = cat(await sha256(new TextEncoder().encode(t.rpId ?? options.rpId)), new Uint8Array([t.flags ?? 0x05]), u32(count));
    const clientData = json({ type: t.type ?? "webauthn.get", challenge: t.challenge ?? options.challenge, origin: t.origin ?? origin, ...(t.crossOrigin ? { crossOrigin: true } : {}) });
    const signed = cat(authData, await sha256(clientData));
    const by = t.signWith ?? this;
    const sig = by.alg === -7
      ? rawToDer(new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, by.keys.privateKey, signed)))
      : new Uint8Array(await crypto.subtle.sign({ name: "RSASSA-PKCS1-v1_5" }, by.keys.privateKey, signed));
    return {
      id: this.id, rawId: this.id, type: "public-key",
      response: { clientDataJSON: b64url(clientData), authenticatorData: b64url(authData), signature: b64url(sig), userHandle: t.userHandle ?? this.userHandle },
    };
  }
}
