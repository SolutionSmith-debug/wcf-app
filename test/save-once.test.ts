// One press of Save is one record, also when its answer is lost (src/lib/save-once.ts).
import { afterEach, describe, expect, it, vi } from "vitest";
import { call, makeEnv } from "./helpers";
import { forgetSaves, maybeSaved, saveOnce } from "../src/lib/save-once";

afterEach(() => { forgetSaves(); vi.useRealTimers(); });
const lose = async (where: string, what: unknown) => { let k = ""; await saveOnce(where, what, async (key) => { k = key; throw new Error("lost"); }).catch(() => undefined); return k; };
const save = (where: string, what: unknown) => saveOnce(where, what, async (key) => key);

describe("the key of a save", () => {
  it("stays the same while the same thing is sent again, and is new once it was answered", async () => {
    const first = await lose("log", { minutes: 10 });
    expect(first).toMatch(/^[A-Za-z0-9-]{16,40}$/);
    expect(await lose("log", { minutes: 10 })).toBe(first);
    expect(await save("log", { minutes: 10 })).toBe(first);
    expect(await save("log", { minutes: 10 })).not.toBe(first);
  });
  it("is another one for other words, another form, ten minutes later, or the next person", async () => {
    vi.useFakeTimers();
    const first = await lose("log", "a");
    expect(await save("other", "a")).not.toBe(first);
    expect(await lose("log", "b")).not.toBe(first);
    const b = await lose("log", "b");
    vi.advanceTimersByTime(11 * 60_000);
    const later = await lose("log", "b");
    expect(later).not.toBe(b);
    forgetSaves();
    expect(await save("log", "b")).not.toBe(later);
  });
});

describe("a workout or a workbook note sent twice with one key (sample data)", () => {
  it("is there once, and without a key it is a new one", async () => {
    const e = makeEnv({ DEV_MOCK: "1" }), L = "http://localhost:5173/api/member";
    const cookie = ((await call(e, `${L}/sample`)).headers as unknown as { getSetCookie(): string[] }).getSetCookie().map((x) => x.split(";")[0]).join("; ");
    const read = async (p: string) => (await call(e, L + p, { cookie })).text();
    const send = async (p: string, body: unknown, key?: string) => (await call(e, L + p, { cookie, write: true, method: "POST", body: JSON.stringify(body), headers: key ? { "X-WCF-Save": key } : {} })).status;
    const { activities } = JSON.parse(await read("/fitness")) as { activities: string[] };
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
    const saves: [string, string, unknown][] = [
      ["/fitness/log", "/fitness", { date: today, activity: activities[0], minutes: 7, effort: null, note: "zz once zz", workout: null }],
      ["/workbook/save", "/workbook/class/1", { side: "class", n: 1, kind: "Note", topic: null, prompt: null, entry: null, slide: null, text: "zz once zz", shared: true }],
    ];
    for (const [to, from, body] of saves) {
      const count = async () => (await read(from)).split("zz once zz").length - 1;
      expect([await send(to, body, "press-0000000000000001"), await send(to, body, "press-0000000000000001"), await count()], to).toEqual([200, 200, 1]);
      expect([await send(to, body), await count()], to).toEqual([200, 2]);
    }
  });
});

describe("staff time sent twice with one key (sample data)", () => {
  it("is there once, and without a key it is more time", async () => {
    const e = makeEnv({ DEV_MOCK: "1" }), L = "http://localhost:5173";
    const cookie = ((await call(e, `${L}/auth/login`)).headers as unknown as { getSetCookie(): string[] }).getSetCookie().map((x) => x.split(";")[0]).join("; ");
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
    const count = async () => ((await (await call(e, `${L}/api/time?from=${today}&to=${today}`, { cookie })).json()) as { entries: unknown[] }).entries.length;
    const send = async (p: string, body: unknown, key?: string) => (await call(e, `${L}/api/time${p}`, { cookie, write: true, method: "POST", body: JSON.stringify(body), headers: key ? { "X-WCF-Save": key } : {} })).status;
    for (const [i, [p, body]] of ([["/save", { workedOn: today, minutes: 7, activity: "Grants", program: "General", note: "" }], ["/outreach", { outreachId: "a0XSAMPLE0000001", minutes: 5 }]] as const).entries()) {
      const before = await count(), key = `press-time-00000000000${i}`;
      expect([await send(p, body, key), await send(p, body, key), await count()], p).toEqual([200, 200, before + 1]);
      expect([await send(p, body), await count()], p).toEqual([200, before + 2]);
    }
  });
});

describe("a staff save whose answer never came", () => {
  it("may be there; a page or a search that didn't load never is, nor a plain refusal", () => {
    expect(maybeSaved("/api/time/start", "POST", "salesforce_unavailable")).toBe(true);
    expect(maybeSaved("/api/time/start", "POST", "rejected")).toBe(false);
    expect(maybeSaved("/api/home", undefined, "salesforce_unavailable")).toBe(false);
    expect(maybeSaved("/api/people", "POST", "salesforce_unavailable")).toBe(false);
  });
});
