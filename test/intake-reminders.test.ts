// "Your next step is waiting" (worker/intake-reminders.ts): someone with an account who hasn't answered the first questions hears about it 3, 5 and 7
// days after making it, at their own address, and nobody else does.
import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { INTAKE_DAYS, intakeRemindersDaily } from "../worker/intake-reminders";
import { emailMac } from "../worker/member-store";
import { makeEnv } from "./helpers";
import { APP, CONTACT_A, CONTACT_B, SF_SERVICE, json, mails, outside, type Seen } from "./member-helpers";

const e = makeEnv({ APP_ORIGIN: APP, INTEREST_INVITES: "1", ...SF_SERVICE });
/** An hour in January 2027, Eastern (UTC-5). */
const at = (day: number, hour = 9) => Date.UTC(2027, 0, day, hour + 5);
const C = "003WK0000000CCCCCC";

let answers: Record<string, unknown>, came: Record<string, string>, down: boolean, seen: Seen[];
beforeEach(async () => {
  await env.DB.batch(["members", "outbox", "audit_log", "app_state"].map((x) => env.DB.prepare(`DELETE FROM ${x}`)));
  answers = {}; came = {}; down = false;
  seen = outside((u) => {
    if (u.pathname === "/services/apexrest/wcfmember/v1/newcomers") return down ? json({ error: "server_error" }, 500)
      : json({ people: Object.entries(came).filter(([, on]) => on >= u.searchParams.get("since")!).map(([contactId, on]) => ({ contactId, on })) });
    if (u.pathname !== "/services/apexrest/wcfmember/v1/intake") return undefined;
    return down ? json({ error: "server_error" }, 500) : json(answers[u.searchParams.get("contact") ?? ""] ?? { error: "not_found" }, 200);
  });
});
afterEach(() => vi.restoreAllMocks());

async function account(contactId: string, email: string, made: number, says: Record<string, unknown> = {}) {
  const t = Math.floor(made / 1000);
  await env.DB.prepare("INSERT INTO members (id, contact_id, email_mac, pw_hash, adult_at, notice_version, created_at, pw_changed_at) VALUES (?1, ?1, ?2, 'x', ?3, '2026-12-31', ?3, ?3)")
    .bind(contactId, await emailMac(e, email), t).run();
  answers[contactId] = { contactId, remind: true, email, ...says };
}
const to = async () => (await mails(e)).map((m) => m.to).sort();
const asked = () => seen.filter((s) => s.url.includes("/intake"));
/** The days in January someone is emailed on, trying every day from the 5th. */
const emailed = async (until = 30) => {
  const days: number[] = [];
  for (let d = 5; d <= until; d++) if ((await intakeRemindersDaily(e, at(d)))?.sent) days.push(d);
  return days;
};

describe("the reminder about the first questions", () => {
  it("goes out 3, 5 and 7 days after the account was made, once a day, and then stops", async () => {
    await account(CONTACT_A, "ann@example.org", at(5, 22)); // late in the evening: the days count by the Eastern date
    const days: number[] = [];
    for (let d = 5; d <= 20; d++) for (const h of [9, 10, 19]) if ((await intakeRemindersDaily(e, at(d, h)))?.sent) days.push(d - 5);
    expect(days).toEqual([...INTAKE_DAYS]);
    const all = await mails(e);
    expect(all).toHaveLength(3);
    expect(all[0].text).toContain(`${APP}/member/signin`);
    expect(all[0].text).toContain("Call 988 and press 1");
    expect((await env.DB.prepare("SELECT DISTINCT record_id, detail FROM audit_log WHERE action = 'account.intake'").all()).results).toEqual([{ record_id: CONTACT_A, detail: "outbox" }]);
  });

  it("counts from the day someone came into Resiliency when their account is older", async () => {
    await account(CONTACT_A, "ann@example.org", at(1) - 90 * 86_400_000); // a volunteer since October who applies for a service dog on the 12th
    came = { [CONTACT_A]: "2027-01-12" };
    expect(await emailed()).toEqual([15, 17, 19]);
  });

  it("counts from the account when the interest form came first", async () => {
    await account(CONTACT_A, "ann@example.org", at(8));
    came = { [CONTACT_A]: "2027-01-06" };
    expect(await emailed()).toEqual([11, 13, 15]);
  });

  it("leaves out someone Salesforce names who has no account here", async () => {
    came = { [CONTACT_A]: "2027-01-05", "not an id": "2027-01-05" };
    expect(await emailed(13)).toEqual([]);
    expect(asked()).toEqual([]);
  });

  it("leaves out whoever finished, changed address or can't be emailed, and anyone Salesforce answers about wrongly", async () => {
    await account(CONTACT_A, "ann@example.org", at(5), { remind: false });
    await account(CONTACT_B, "bo@example.org", at(5), { email: "someone.else@example.org" });
    await account(C, "cy@example.org", at(5), { contactId: CONTACT_A });
    expect(await intakeRemindersDaily(e, at(8))).toEqual({ sent: 0 });
    expect(await to()).toEqual([]);
  });

  it("asks only about the people due that day", async () => {
    await account(CONTACT_A, "ann@example.org", at(5));
    await account(CONTACT_B, "bo@example.org", at(6));
    expect(await intakeRemindersDaily(e, at(8))).toEqual({ sent: 1 });
    expect(asked().map((s) => new URL(s.url).searchParams.get("contact"))).toEqual([CONTACT_A]);
    expect(await to()).toEqual(["ann@example.org"]);
  });

  it("keeps to the day, and does nothing while form invitations are switched off", async () => {
    await account(CONTACT_A, "ann@example.org", at(5));
    for (const h of [0, 8, 20, 23]) expect(await intakeRemindersDaily(e, at(8, h))).toBeNull();
    expect(await intakeRemindersDaily({ ...e, INTEREST_INVITES: "0" }, at(8))).toBeNull();
    expect(asked()).toEqual([]);
    expect(await to()).toEqual([]);
  });

  it("tries again the next hour when Salesforce doesn't answer", async () => {
    await account(CONTACT_A, "ann@example.org", at(5));
    down = true;
    expect(await intakeRemindersDaily(e, at(8, 9))).toBeNull();
    down = false;
    expect(await intakeRemindersDaily(e, at(8, 10))).toEqual({ sent: 1 });
    expect(await intakeRemindersDaily(e, at(8, 11))).toBeNull();
    expect(await to()).toEqual(["ann@example.org"]);
  });
});
