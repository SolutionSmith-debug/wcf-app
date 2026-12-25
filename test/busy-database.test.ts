import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readAgain } from "../worker/d1-read";
import { forgetHeldToken, serviceCall } from "../worker/member-data";
import type { Env } from "../worker/types";
import { SF_SERVICE } from "./member-helpers";

const BUSY = "D1_ERROR: D1 DB is overloaded. Too many requests queued.";

describe("a read the busy sign-in database turned away", () => {
  it("is asked again, and gives up in the end", async () => {
    let n = 0;
    expect(await readAgain(async () => { if (++n < 3) throw new Error(BUSY); return "row"; }, [1, 1, 1])).toBe("row");
    expect(n).toBe(3);
    n = 0;
    await expect(readAgain(async () => { n++; throw new Error(BUSY); }, [1, 1])).rejects.toThrow("overloaded");
    expect(n).toBe(3);
  });
  it("is not asked again for a real error", async () => {
    let n = 0;
    await expect(readAgain(async () => { n++; throw new Error("D1_ERROR: no such column: x"); }, [1, 1])).rejects.toThrow("no such column");
    expect(n).toBe(1);
  });
});

describe("the member service's Salesforce key", () => {
  const e = { ...env, ...SF_SERVICE } as unknown as Env;
  let good = "svc-1", made = 0, sent: string[] = [];
  beforeEach(async () => {
    good = "svc-1"; made = 0; sent = [];
    forgetHeldToken();
    await env.DB.exec("DELETE FROM app_state");
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      if (String(input).endsWith("/services/oauth2/token")) { made++; return Response.json({ access_token: good }); }
      const t = new Headers(init?.headers).get("Authorization")!.slice(7);
      sent.push(t);
      return Response.json({}, { status: t === good ? 200 : 401 });
    });
  });
  afterEach(() => { vi.restoreAllMocks(); forgetHeldToken(); });
  const call = async (x: Env = e) => (await serviceCall(x, "/services/apexrest/wcfmember/v1/home")).status;

  it("is read from the database once, not for every call", async () => {
    await call();
    const noDb = { ...e, DB: { prepare: () => { throw new Error("asked the database"); } } } as unknown as Env;
    expect(await call(noDb)).toBe(200);
    expect(made).toBe(1);
  });
  it("is replaced when Salesforce ends it, first by the one another copy of the Worker saved", async () => {
    await call();
    const mine = await env.DB.prepare("SELECT value FROM app_state WHERE key = 'service_token'").first<{ value: string }>();
    good = "svc-2";
    expect(await call()).toBe(200);
    expect([made, sent]).toEqual([2, ["svc-1", "svc-1", "svc-2"]]);
    // This copy still holds an ended key, while the database has the good one.
    const theirs = await env.DB.prepare("SELECT value FROM app_state WHERE key = 'service_token'").first<{ value: string }>();
    const put = (v: string) => env.DB.prepare("UPDATE app_state SET value = ? WHERE key = 'service_token'").bind(v).run();
    good = "svc-1"; await put(mine!.value); forgetHeldToken(); await call();
    good = "svc-2"; await put(theirs!.value); sent = [];
    expect(await call()).toBe(200);
    expect([made, sent]).toEqual([2, ["svc-1", "svc-2"]]);
  });
  it("is never used for another Salesforce user", async () => {
    await call();
    await env.DB.exec("DELETE FROM app_state");
    await call({ ...e, SF_MEMBER_CLIENT_ID: "someone-else" } as Env);
    expect(made).toBe(2);
  });
});
