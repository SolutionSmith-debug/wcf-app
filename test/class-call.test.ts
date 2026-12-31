// The Zoom class inside the app (worker/class-call.ts): who gets a signature, and what the framed room may do. Everything here is made up.
import { describe, expect, it } from "vitest";
import { call, makeEnv } from "./helpers";
import { callOpen, roomFor, signRoom } from "../worker/class-call";
import { roomSays } from "../src/lib/class-call";

const on = { ZOOM_IN_APP: "1", ZOOM_SDK_KEY: "made-up-key", ZOOM_SDK_SECRET: "made-up-secret" };
const APP = "https://app.warriorschoice.org";
const off = makeEnv({ DEV_MOCK: "0", APP_ORIGIN: APP, ZOOM_IN_APP: "0" }), open = makeEnv({ DEV_MOCK: "0", APP_ORIGIN: APP, ...on });
const said = (jwt: string) => JSON.parse(atob(jwt.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))) as Record<string, unknown>;
const who = { name: "Ann E.", email: "ann@example.org" };

describe("the Zoom class inside the app", () => {
  it("is off unless the switch and both keys are there", async () => {
    expect(callOpen(off)).toBe(false);
    for (const k of ["ZOOM_IN_APP", "ZOOM_SDK_KEY", "ZOOM_SDK_SECRET"]) expect(callOpen(makeEnv({ ...on, [k]: "" })), k).toBe(false);
    expect(callOpen(open)).toBe(true);
    expect(await roomFor(off, "https://us06web.zoom.us/w/93000000000?tk=ANN", "member", who)).toBeNull();
  });

  it("signs for one meeting and one role, for two hours, in a way Zoom can check", async () => {
    const jwt = await signRoom("made-up-key", "made-up-secret", "93000000000", 0, 1_800_000_000), [h, p, s] = jwt.split(".");
    expect(said(jwt)).toEqual({ appKey: "made-up-key", sdkKey: "made-up-key", mn: "93000000000", role: 0, iat: 1_799_999_970, exp: 1_800_007_200, tokenExp: 1_800_007_200 });
    const enc = new TextEncoder(), key = await crypto.subtle.importKey("raw", enc.encode("made-up-secret"), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
    const sig = Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
    expect(await crypto.subtle.verify("HMAC", key, sig, enc.encode(`${h}.${p}`))).toBe(true);
    expect(jwt).not.toContain("secret");
  });

  it("only makes a host from a host's link, and a member from their own registration", async () => {
    const member = await roomFor(open, "https://us06web.zoom.us/w/93000000000?tk=ANN&pwd=abc.1", "member", who);
    expect(member).toMatchObject({ key: "made-up-key", meeting: "93000000000", pass: "abc.1", tk: "ANN", zak: "", ...who });
    expect(said(member!.signature).role).toBe(0);
    const host = await roomFor(open, "https://us06web.zoom.us/s/93000000000?zak=HOST", "host", { name: "Pat Staff", email: "" });
    expect(host).toMatchObject({ meeting: "93000000000", tk: "", zak: "HOST" });
    expect(said(host!.signature).role).toBe(1);
    for (const l of ["https://us06web.zoom.us/s/93000000000?zak=HOST", "https://us06web.zoom.us/w/93000000000", "https://us06web.zoom.us/w/12?tk=A", "https://us06web.zoom.us/rec/93000000000?tk=A"])
      expect(await roomFor(open, l, "member", who), l).toBeNull();
    for (const l of ["https://us06web.zoom.us/w/93000000000?tk=ANN&zak=X", "https://us06web.zoom.us/s/93000000000"]) expect(await roomFor(open, l, "host", who), l).toBeNull();
  });

  it("lets only the room talk to Zoom, be framed by us and use the camera, and only where it is on", async () => {
    const head = async (e: typeof on | typeof open, p: string) => (await call(e as typeof open, `${APP}${p}`)).headers;
    const room = await head(open, "/zoom-room/");
    expect(room.get("X-Frame-Options")).toBe("SAMEORIGIN");
    expect(room.get("Content-Security-Policy")).toMatch(/frame-ancestors 'self'/);
    expect(room.get("Content-Security-Policy")).toMatch(/wss:\/\/\*\.zoom\.us/);
    for (const p of ["/member/class", "/resiliency/present"]) {
      const h = await head(open, p);
      expect(h.get("Permissions-Policy"), p).toMatch(/camera=\(self\), microphone=\(self\), display-capture=\(self\)/);
      expect(h.get("X-Frame-Options"), p).toBe("DENY");
      expect(h.get("Content-Security-Policy"), p).toMatch(/frame-src 'self'/);
      expect(h.get("Content-Security-Policy"), p).toMatch(/frame-ancestors 'none'/);
      expect(h.get("Content-Security-Policy"), p).not.toMatch(/zoom/);
    }
    expect((await head(open, "/people")).get("Permissions-Policy")).toMatch(/camera=\(\), microphone=\(\)/);
    expect((await call(off, `${APP}/zoom-room/`)).status).toBe(404);
    for (const p of ["/zoom-room/room.js", "/member/class", "/resiliency/present"]) {
      const h = await head(off, p);
      expect(h.get("Permissions-Policy"), p).toMatch(/camera=\(\), microphone=\(\)/);
      expect(h.get("X-Frame-Options"), p).toBe("DENY");
      expect(h.get("Content-Security-Policy"), p).not.toMatch(/zoom|frame-src 'self'/);
    }
  });

  it("takes only what the room can say", () => {
    expect(roomSays({ kind: "failed", code: 3712, extra: "x" })).toEqual({ kind: "failed", code: 3712 });
    expect(roomSays({ kind: "failed", code: "<b>" })).toEqual({ kind: "failed", code: 0 });
    expect(roomSays({ kind: "left", room: 1 })).toEqual({ kind: "left" });
    for (const x of [null, "ready", { kind: "join" }, {}]) expect(roomSays(x)).toBeNull();
  });
});
