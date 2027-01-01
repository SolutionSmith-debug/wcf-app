// Who has an app account, told to Salesforce (worker/account-marks.ts): each account once, in the order they were made, and again after a failure.
import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { markAccounts } from "../worker/account-marks";
import { now } from "../worker/session";
import { makeEnv } from "./helpers";
import { APP, SF_SERVICE, json, outside } from "./member-helpers";

const e = makeEnv({ APP_ORIGIN: APP, ...SF_SERVICE });
const contact = (n: number) => `003WK00000${String(n).padStart(8, "0")}`;
/** Noon in New York on December 5, 2026. */
const T = Date.UTC(2026, 11, 5, 17) / 1000;

let told: { contact: string; on: string }[][], down: boolean, left: number;
beforeEach(async () => {
  await env.DB.batch(["members", "app_state"].map((x) => env.DB.prepare(`DELETE FROM ${x}`)));
  told = []; down = false; left = 0;
  outside((u, init) => {
    if (u.pathname !== "/services/apexrest/wcfmember/v1/accounts") return undefined;
    if (down) return json({ error: "server_error" }, 500);
    told.push((JSON.parse(String(init?.body)) as { accounts: { contact: string; on: string }[] }).accounts);
    return json({ marked: 1, left });
  });
});
afterEach(() => vi.restoreAllMocks());

const account = (n: number, made = T) =>
  env.DB.prepare("INSERT INTO members (id, contact_id, email_mac, pw_hash, adult_at, notice_version, created_at, pw_changed_at) VALUES (?1, ?2, ?1, 'x', 0, 'v', ?3, ?3)")
    .bind(`m${String(n).padStart(4, "0")}`, contact(n), made).run();

describe("telling Salesforce who has an account", () => {
  it("tells each account once, with its day in New York, and asks nothing when there is nothing new", async () => {
    await account(1, Date.UTC(2026, 11, 5, 3) / 1000); // still the 4th there
    expect(await markAccounts(e)).toEqual({ told: 1 });
    expect(await markAccounts(e)).toEqual({ told: 0 });
    await account(2);
    await account(3);
    expect(await markAccounts(e)).toEqual({ told: 2 });
    expect(await markAccounts(e)).toEqual({ told: 0 });
    expect(told).toEqual([[{ contact: contact(1), on: "2026-12-04" }], [{ contact: contact(2), on: "2026-12-05" }, { contact: contact(3), on: "2026-12-05" }]]);
  });

  it("goes page by page, also when many were made in one second", async () => {
    for (let i = 1; i <= 60; i++) await account(i);
    for (let i = 0; i < 3; i++) await markAccounts(e);
    expect(told.map((x) => x.length)).toEqual([50, 10]);
    expect(new Set(told.flat().map((x) => x.contact)).size).toBe(60);
  });

  it("tries the same ones again after a failure, and isn't held up by one that won't save", async () => {
    await account(1);
    down = true;
    await expect(markAccounts(e)).rejects.toThrow();
    down = false; left = 1;
    expect(await markAccounts(e)).toEqual({ told: 1 });
    expect(await markAccounts(e)).toEqual({ told: 0 });
  });

  it("leaves one made this second for the next look", async () => {
    await account(1, now());
    expect(await markAccounts(e)).toEqual({ told: 0 });
    expect(told).toEqual([]);
  });
});
