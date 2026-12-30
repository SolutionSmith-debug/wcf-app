// The one made-up account WCF shares (worker/shared-account.ts): the password alone gets in, only on a sandbox with real
// email off, only for that Contact, and nobody using it can take it over or send staff a notice.
import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeEnv } from "./helpers";
import { APP, Browser, CONTACT_A, CONTACT_B, GOOD_PHOTO, GOOD_PW, SF_SERVICE, mails, outside } from "./member-helpers";
import { createInvite } from "../worker/member-store";
import type { Env } from "../worker/types";

const base = { DEV_MOCK: "0", APP_ORIGIN: APP, ...SF_SERVICE, MAIL_MODE: "outbox" };
const e = makeEnv({ ...base, SHARED_MEMBER: CONTACT_A });
const ANN = "ann@example.org", BEN = "ben@example.org";

async function join(contactId: string, email: string): Promise<void> {
  const code = (await createInvite(e, { contactId, email, source: "staff" }))!;
  expect((await new Browser(e).post("/api/member/join", { email, code, password: GOOD_PW, accept: true, photo: GOOD_PHOTO })).status).toBe(200);
}
const signIn = async (over: Env, email = ANN, password = GOOD_PW) => {
  const b = new Browser(over, APP, "198.51.100.9");
  return { b, r: await b.post("/api/member/signin", { email, password }) };
};

beforeEach(async () => {
  for (const t of ["members", "member_sessions", "member_devices", "member_codes", "member_invites", "member_passkeys", "member_challenges", "throttle", "outbox", "app_state", "audit_log"]) await env.DB.exec(`DELETE FROM ${t}`);
  outside();
  await join(CONTACT_A, ANN);
});
afterEach(() => vi.restoreAllMocks());

describe("the shared test account", () => {
  it("signs in with the password alone, sends no code, isn't remembered, and says it is shared", async () => {
    const before = (await mails(e)).length;
    const { b, r } = await signIn(e);
    expect(r).toEqual({ status: 200, body: { next: "home" } });
    expect([...b.jar.keys()]).toEqual(["__Host-wcf_member"]);
    expect((await mails(e)).length).toBe(before);
    expect(await (await b.go("/api/member/session")).json()).toMatchObject({ sharedAccount: true });
    expect((await signIn(e, ANN, "not-the-password-1")).r).toEqual({ status: 400, body: { error: "bad_signin" } });
  });

  it("still needs the code for every other member", async () => {
    await join(CONTACT_B, BEN);
    expect((await signIn(e, BEN)).r.body).toEqual({ next: "code" });
  });

  it("is an ordinary account unless it is a sandbox with real email off and the Contact is named", async () => {
    const off: Partial<Env>[] = [
      { SHARED_MEMBER: undefined }, { SHARED_MEMBER: "" }, { SHARED_MEMBER: "*" }, { SHARED_MEMBER: CONTACT_B }, { SHARED_MEMBER: CONTACT_A.slice(0, 14) },
      { MAIL_MODE: "send" }, { SF_MEMBER_URL: "" }, { SF_MEMBER_URL: "https://example.my.salesforce.com" },
      { SF_MEMBER_URL: "https://x.sandbox.my.salesforce.com.example.org" },
    ];
    for (const o of off) {
      await env.DB.exec("DELETE FROM throttle");
      expect((await signIn(makeEnv({ ...base, SHARED_MEMBER: CONTACT_A, ...o }))).r.body, JSON.stringify(o)).toEqual({ next: "code" });
    }
  });

  it("can be several people, and only the ones named", async () => {
    await join(CONTACT_B, BEN);
    const both = makeEnv({ ...base, SHARED_MEMBER: ` ${CONTACT_A}, ${CONTACT_B} ` });
    expect((await signIn(both)).r.body).toEqual({ next: "home" });
    expect((await signIn(both, BEN)).r.body).toEqual({ next: "home" });
    // Each is only ever their own account, and a bad entry beside a good one opens nobody else.
    expect((await signIn(both, BEN, "not-the-password-1")).r.body).toEqual({ error: "bad_signin" });
    const one = makeEnv({ ...base, SHARED_MEMBER: `*,,${CONTACT_B.slice(0, 14)},${CONTACT_A}` });
    expect((await signIn(one)).r.body).toEqual({ next: "home" });
    expect((await signIn(one, BEN)).r.body).toEqual({ next: "code" });
    // More than the limit is a mistake: nobody is shared.
    expect((await signIn(makeEnv({ ...base, SHARED_MEMBER: Array(21).fill(CONTACT_A).join(",") }))).r.body).toEqual({ next: "code" });
  });

  it("can't be taken over, sign other people out, or send staff a notice", async () => {
    const { b } = await signIn(e);
    const other = (await signIn(e)).b;
    const posts = ["/call", "/phone", "/signout-everywhere", "/devices/signout", "/passkeys/add/start", "/passkeys/add/finish", "/passkeys/remove", "/photo"];
    for (const p of posts) expect(await b.post(`/api/member${p}`, {}), p).toEqual({ status: 403, body: { error: "shared_account" } });
    expect((await other.go("/api/member/session")).status).toBe(200);
    // Only the browser asking is on the list: the rest are other people's.
    const { devices } = await (await b.go("/api/member/devices")).json<{ devices: { here: boolean }[] }>();
    expect(devices.map((d) => d.here)).toEqual([true]);
  });

  it("can't send a check-in", async () => {
    outside((u) => (u.pathname.endsWith("/me") ? new Response(JSON.stringify({ contactId: CONTACT_A, firstName: "Ann", program: true }), { headers: { "content-type": "application/json" } }) : undefined));
    const { b } = await signIn(e);
    for (const p of ["draft", "submit"]) expect(await b.post(`/api/member/checkin/${p}`, {}), p).toEqual({ status: 403, body: { error: "shared_account" } });
  });
});
