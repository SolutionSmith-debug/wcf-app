// A flood of ordinary-looking requests (worker/flood.ts, sf-room.ts), on the private copy the tests run: the real counts from
// wrangler.jsonc, with a stand-in for Salesforce. Never point anything like this at the live site.
import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FLOOD_COUNTS, call, makeEnv } from "./helpers";
import { APP, Browser, CONTACT_A, GOOD_PHOTO, GOOD_PW, SF_SERVICE, json, outside } from "./member-helpers";
import { FLOOD_SEEN, under } from "../worker/counter";
import { getState, setState } from "../worker/app-state";
import worker from "../worker/index";
import { jsonObject } from "../worker/guard";
import { DAY_MAX, countDay, createInvite, emailMac } from "../worker/member-store";
import { ALERTS_BASE, SF_USED, forgetHeldToken, serviceCall } from "../worker/member-data";
import { SF_HELD, lookAtRoom, shareUsed } from "../worker/sf-room";
import type { Counter, Env } from "../worker/types";

// Only this file runs with the counts on: everywhere else makeEnv leaves them out (helpers.ts).
const base = { DEV_MOCK: "0", APP_ORIGIN: APP, ...SF_SERVICE, MAIL_MODE: "outbox", ...FLOOD_COUNTS };
const ANN = "ann@example.org";
const full: Counter = { limit: async () => ({ success: false }) };
/** A database that counts what it is asked. */
function watched(e: Env): { e: Env; asked: () => number } {
  let n = 0;
  const DB = new Proxy(e.DB, { get: (t, k) => { if (k === "prepare") n++; const v = Reflect.get(t, k) as unknown; return typeof v === "function" ? v.bind(t) : v; } });
  return { e: { ...e, DB }, asked: () => n };
}
const from = (ip: string, cookie?: string) => ({ headers: { "CF-Connecting-IP": ip }, cookie });
async function signedIn(e: Env, ip = "203.0.113.20"): Promise<Browser> {
  const code = (await createInvite(e, { contactId: CONTACT_A, email: ANN, source: "staff" }))!;
  const b = new Browser(e, APP, ip);
  expect((await b.post("/api/member/join", { email: ANN, code, password: GOOD_PW, accept: true, photo: GOOD_PHOTO })).status).toBe(200);
  return b;
}

beforeEach(async () => {
  for (const t of ["members", "member_sessions", "member_devices", "member_codes", "member_invites", "throttle", "outbox", "app_state", "oauth_states"]) await env.DB.exec(`DELETE FROM ${t}`);
  outside((u) => (u.pathname.endsWith("/wcfmember/v1/home") ? json({ contactId: u.searchParams.get("contact"), tracks: [] }) : undefined));
});
afterEach(() => vi.restoreAllMocks());

describe("a flood from strangers", () => {
  it("is turned away with the real counts, and leaves another network and signed-in people alone", async () => {
    const e = makeEnv(base), b = await signedIn(e);
    const codes = new Map<number, number>();
    for (let i = 0; i < 900; i += 100) {
      for (const r of await Promise.all(Array.from({ length: 100 }, () => call(e, `${APP}/api/session`, from("198.51.100.1"))))) codes.set(r.status, (codes.get(r.status) ?? 0) + 1);
    }
    expect(codes.get(429)).toBeGreaterThan(200);
    expect((codes.get(429) ?? 0) + (codes.get(401) ?? 0)).toBe(900);
    expect((await call(e, `${APP}/api/session`, from("198.51.100.2"))).status).toBe(401);
    expect((await b.go("/api/member/home")).status).toBe(200);
    // Someone already signed in on the flooded network gets through too.
    const same = new Browser(e, APP, "198.51.100.1");
    same.jar = b.jar;
    expect((await same.go("/api/member/home")).status).toBe(200);
  });

  it("never reaches the database once over, whatever address it knocks on, and says when to come back", async () => {
    for (const over of [{ NET_LIMIT: full }, { DOOR_LIMIT: full }, { DOOR_ALL_LIMIT: full }]) {
      const w = watched(makeEnv({ ...base, ...over, DOG_EMERGENCY: "1" }));
      await call(w.e, `${APP}/api/session`, from("198.51.100.3"));   // the one note for the hourly check
      const before = w.asked();
      for (const p of ["/auth/login", "/api/member/home", "/api/home", "/mcp", "/oauth/authorize"]) {
        const r = await call(w.e, APP + p, from("198.51.100.3"));
        expect([p, r.status, r.headers.get("Retry-After")]).toEqual([p, 429, "60"]);
      }
      expect(w.asked()).toBe(before);
    }
  });

  it("can't pass as signed in with a made-up cookie, and that costs the database nothing", async () => {
    const w = watched(makeEnv(base));
    for (const v of ["x".repeat(43), `${"x".repeat(43)}.${"0".repeat(32)}`]) {
      const cookie = `__Host-wcf_member=${v}; __Host-wcf_session=${v}`;
      expect((await call(w.e, `${APP}/api/member/home`, from("198.51.100.4", cookie))).status).toBe(401);
      expect((await call(w.e, `${APP}/api/home`, from("198.51.100.4", cookie))).status).toBe(401);
      expect((await call({ ...w.e, DOOR_LIMIT: full }, `${APP}/api/home`, from("198.51.100.4", cookie))).status).toBe(429);
    }
    expect(w.asked()).toBeLessThanOrEqual(1);
  });

  it("on one area leaves the others open", async () => {
    const only: Counter = { limit: async ({ key }) => ({ success: key !== "signin" }) };
    const e = makeEnv({ ...base, DOOR_ALL_LIMIT: only, DOG_EMERGENCY: "1" });
    expect((await call(e, `${APP}/api/session`, from("198.51.100.5"))).status).toBe(429);
    expect((await call(e, `${APP}/api/tag/open`, { method: "POST", write: true, body: "{}", ...from("198.51.100.5") })).status).toBe(404);
  });

  it("shows the crisis lines to a person who opened a page", async () => {
    const r = await call(makeEnv({ ...base, NET_LIMIT: full }), `${APP}/login`, from("198.51.100.6"));
    expect(r.status).toBe(429);
    const text = await r.text();
    for (const line of ["988", "838255", "911"]) expect(text).toContain(line);
    expect(r.headers.get("X-Frame-Options")).toBe("DENY");
  });

  it("scrambles the network it counts", async () => {
    const keys: string[] = [];
    const see: Counter = { limit: async ({ key }) => { keys.push(key); return { success: true }; } };
    await call(makeEnv({ ...base, NET_LIMIT: see, DOOR_LIMIT: see, DOOR_ALL_LIMIT: see }), `${APP}/api/session`, from("198.51.100.7"));
    expect(keys).toHaveLength(3);
    expect(keys.join()).not.toContain("198.51");
  });

  it("is counted only in a test that asks for the counts, so a long file of tests is never one flood", () => {
    const quiet = makeEnv({ DEV_MOCK: "0" }), names = ["NET_LIMIT", "DOOR_LIMIT", "DOOR_ALL_LIMIT", "PERSON_LIMIT"] as const;
    expect(names.filter((n) => quiet[n] !== undefined)).toEqual([]);
    // The counts this file asks for are the real ones: a name that wrangler.jsonc dropped would test nothing.
    expect(names.filter((n) => typeof makeEnv(base)[n]?.limit !== "function")).toEqual([]);
  });

  it("lets people in when a count is missing or broken", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(await under(undefined, "k")).toBe(true);
    expect(await under({ limit: async () => { throw new Error("down"); } }, "k")).toBe(true);
  });

  it("refuses a body longer than anything the app sends", async () => {
    const ask = (body: string) => jsonObject({ req: { raw: new Request(APP, { method: "POST", body }) } } as unknown as Parameters<typeof jsonObject>[0]);
    expect(await ask('{"a":1}')).toEqual({ a: 1 });
    expect(await ask(`{"a":"${"x".repeat(3_000_001)}"}`)).toBeNull();
  });
});

describe("one signed-in account asking for far too much", () => {
  it("is told to wait, and isn't signed out", async () => {
    const e = makeEnv(base), b = await signedIn(e);
    const busy = new Browser({ ...e, PERSON_LIMIT: full }, APP, "203.0.113.20");
    busy.jar = b.jar;
    const r = await busy.go("/api/member/home");
    expect([r.status, r.headers.get("Retry-After")]).toEqual([429, "60"]);
    expect((await b.go("/api/member/home")).status).toBe(200);
  });

  it("slows after a very large day, and never stops", async () => {
    const e = makeEnv(base), weights: number[] = [];
    const b = await signedIn(e);
    const see: Counter = { limit: async ({ delta }) => { weights.push(delta ?? 1); return { success: true }; } };
    const on = new Browser({ ...e, PERSON_LIMIT: see }, APP, "203.0.113.20");
    on.jar = b.jar;
    await on.go("/api/member/session");
    const key = await emailMac(e, ANN);
    await countDay(e, key, 0.5);
    for (let i = 0; i < DAY_MAX / 20; i += 50) await Promise.all(Array.from({ length: 50 }, () => countDay(e, key, 0)));
    expect((await on.go("/api/member/session")).status).toBe(200);
    expect(weights).toEqual([1, 100]);
  });
});

describe("Salesforce's calls for the day", () => {
  it("reads what Salesforce says is used", () => {
    expect(shareUsed("api-usage=10018/100000; api-bursts=1/750")).toBeCloseTo(0.10018);
    for (const x of [null, "", "api-usage=5", "api-usage=1/0", "per-app-api-usage=9/10(appName=x)"]) expect(shareUsed(x)).toBeNull();
  });

  it("near the end holds members' reads only, and leaves word for the hourly check", async () => {
    const e = makeEnv(base);
    let used: string | null = "api-usage=89/100";
    outside((u) => {
      if (u.pathname === "/services/data/v62.0/") return new Response("{}", { headers: used ? { "Sforce-Limit-Info": used } : {} });
      return u.pathname.startsWith("/services/apexrest/") ? json({}) : undefined;
    });
    const home = () => serviceCall(e, "/services/apexrest/wcfmember/v1/home");
    // Minutes pass between looks, so the key this copy of the Worker holds for one minute (with the last look) has ended.
    const look = async (minute: number) => {
      await worker.scheduled({ cron: "* * * * *", scheduledTime: Date.UTC(2026, 11, 25, 1, minute), noRetry() {} } as ScheduledController, e);
      forgetHeldToken();
    };
    await look(5);
    expect((await home()).status).toBe(200);
    expect(await getState(e, SF_HELD)).toBeNull();

    used = "api-usage=90/100";
    await look(6);
    expect((await home()).status).toBe(200);
    await look(10);
    await expect(home()).rejects.toThrow("kept back");
    expect(await getState(e, SF_HELD)).not.toBeNull();
    expect((await serviceCall(e, `${ALERTS_BASE}/urgent`)).status).toBe(200);
    expect((await serviceCall(e, "/services/apexrest/wcfmember/v1/call", {}, { type: "application/json", data: "{}" })).status).toBe(200);

    // It keeps looking while reads are held, so they come back by themselves. So does a look that is too old to trust.
    used = "api-usage=2/100";
    await look(15);
    expect((await home()).status).toBe(200);
    await setState(e, SF_USED, "99", Math.floor(Date.now() / 1000) - 3600);
    forgetHeldToken();
    expect((await home()).status).toBe(200);
  });

  it("changes nothing when Salesforce doesn't say", async () => {
    const e = makeEnv(base);
    outside((u) => (u.pathname === "/services/data/v62.0/" ? new Response("{}") : undefined));
    await lookAtRoom(e);
    expect(await getState(e, SF_USED)).toBeNull();
  });
});

it("the hourly check hears about a flood", async () => {
  vi.useFakeTimers({ now: Date.now() + 3_600_000, toFake: ["Date"] });
  try {
    const e = makeEnv({ ...base, NET_LIMIT: full });
    await call(e, `${APP}/api/session`, from("198.51.100.8"));
    expect(await getState(e, FLOOD_SEEN)).not.toBeNull();
  } finally {
    vi.useRealTimers();
  }
});
