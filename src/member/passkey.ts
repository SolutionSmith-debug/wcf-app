// Passkeys in the browser: turns the Worker's options into what navigator.credentials wants, and the answer back
// into plain text the Worker can read (worker/webauthn.ts checks it). The private key never leaves the device.

import { ApiError } from "../lib/api";

/** Whether this browser can make and use passkeys at all. */
export const passkeysWork = (): boolean =>
  typeof window !== "undefined" && typeof window.PublicKeyCredential === "function" && typeof navigator.credentials?.create === "function";

const toText = (buf: ArrayBuffer): string => {
  let s = "";
  for (const b of new Uint8Array(buf)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
const toBytes = (s: string): Uint8Array<ArrayBuffer> => {
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};

/** The browser said no (cancelled, timed out, or this passkey is already on the account): as the Worker would. */
function browserNo(e: unknown): never {
  const name = e instanceof DOMException ? e.name : "";
  if (name === "InvalidStateError") throw new ApiError(409, "already_added");
  if (name === "NotSupportedError" || name === "SecurityError") throw new ApiError(400, "passkey_unsupported");
  throw new ApiError(400, "passkey_cancelled");
}

interface CreateOptions {
  challenge: string;
  rp: PublicKeyCredentialRpEntity;
  user: { id: string; name: string; displayName: string };
  pubKeyCredParams: PublicKeyCredentialParameters[];
  timeout: number;
  attestation: AttestationConveyancePreference;
  authenticatorSelection: AuthenticatorSelectionCriteria;
  excludeCredentials: { type: "public-key"; id: string }[];
}

/** Make a passkey with the options the Worker sent (navigator.credentials.create). */
export async function makePasskey(opts: Record<string, unknown>): Promise<Record<string, unknown>> {
  if (!passkeysWork()) throw new ApiError(400, "passkey_unsupported");
  const o = opts as unknown as CreateOptions;
  let cred: PublicKeyCredential;
  try {
    cred = (await navigator.credentials.create({
      publicKey: {
        ...o,
        challenge: toBytes(o.challenge),
        user: { ...o.user, id: toBytes(o.user.id) },
        excludeCredentials: o.excludeCredentials.map((x) => ({ type: x.type, id: toBytes(x.id) })),
      },
    })) as PublicKeyCredential;
  } catch (e) {
    browserNo(e);
  }
  if (!cred) throw new ApiError(400, "passkey_cancelled");
  const r = cred.response as AuthenticatorAttestationResponse;
  return {
    id: cred.id, rawId: toText(cred.rawId), type: cred.type,
    response: { clientDataJSON: toText(r.clientDataJSON), attestationObject: toText(r.attestationObject) },
  };
}

interface GetOptions { challenge: string; rpId: string; timeout: number; userVerification: UserVerificationRequirement }

/** Sign in with a passkey already on this device or password manager (navigator.credentials.get). */
export async function getPasskey(opts: Record<string, unknown>): Promise<Record<string, unknown>> {
  if (!passkeysWork()) throw new ApiError(400, "passkey_unsupported");
  const o = opts as unknown as GetOptions;
  let cred: PublicKeyCredential;
  try {
    cred = (await navigator.credentials.get({
      publicKey: { challenge: toBytes(o.challenge), rpId: o.rpId, timeout: o.timeout, userVerification: o.userVerification, allowCredentials: [] },
    })) as PublicKeyCredential;
  } catch (e) {
    browserNo(e);
  }
  if (!cred) throw new ApiError(400, "passkey_cancelled");
  const r = cred.response as AuthenticatorAssertionResponse;
  return {
    id: cred.id, rawId: toText(cred.rawId), type: cred.type,
    response: {
      clientDataJSON: toText(r.clientDataJSON), authenticatorData: toText(r.authenticatorData), signature: toText(r.signature),
      userHandle: r.userHandle ? toText(r.userHandle) : "",
    },
  };
}
