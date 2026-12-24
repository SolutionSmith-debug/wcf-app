// Ads and website results: super admins and community relations only, each source read on its own, nothing sent anywhere but
// four report addresses, and only totals and campaign names on the way out.
import { env } from "cloudflare:test";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { call, cookieFrom, makeEnv } from "./helpers";
import { json, outside, type Seen } from "./member-helpers";
import { forgetMarketing } from "../worker/marketing";
import { b64ToBytes, b64url } from "../worker/crypto";
import { monthsTo, todayEt } from "../worker/development";
import { adsIn, clickRate, each, paid, spanOf, type Ads, type Block, type MarketingData } from "../src/lib/marketing";

const APP = "https://app.warriorschoice.org", SF = "https://example--sandbox.sandbox.my.salesforce.com";
const ORG = "00DWK000000TEST1AA", STAFF = "005WK000000TEST1AA", META = "meta-test-token";
const months = monthsTo(todayEt(), 12), now = months[11];

describe("the page's sums", () => {
  const ads = (spend: number, clicks: number): Block<Ads> => ({ state: "ok", total: { spend, clicks, views: clicks * 10, results: null }, months: [{ month: "2026-12", spend, clicks, views: clicks * 10, results: null }], campaigns: [] });
  it("adds up only what WCF paid for", () => {
    expect(paid({ meta: ads(10.1, 5), google: ads(20.2, 5) })).toEqual({ spend: 30.3, clicks: 10 });
    expect(paid({ meta: ads(10.1, 5), google: { state: "down" } })).toEqual({ spend: 10.1, clicks: 5 });
    expect(paid({ meta: { state: "off" }, google: { state: "refused" } })).toBeNull();
  });
  it("never divides by nothing, and a month with no ads is a zero", () => {
    expect([each(10, 4), each(10, 0), clickRate({ views: 0, clicks: 0 }), clickRate({ views: 200, clicks: 10 })]).toEqual([2.5, null, null, 0.05]);
    expect(adsIn(ads(5, 1), "2026-11").spend).toBe(0);
    expect(["12m", "nonsense", null].map(spanOf)).toEqual(["12m", "30d", "30d"]);
  });
});

describe("the page's answer", () => {
  let account = "", signer: CryptoKey;
  let me: unknown, sfStatus = 200, googleSignIn = 200, adsAnswer = 200, metaAnswer: Response | null = null;
  beforeAll(async () => {
    const pair = (await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"])) as CryptoKeyPair;
    signer = pair.publicKey;
    const der = btoa(String.fromCharCode(...new Uint8Array((await crypto.subtle.exportKey("pkcs8", pair.privateKey)) as ArrayBuffer)));
    account = JSON.stringify({ type: "service_account", client_email: "reports@example.iam.gserviceaccount.com", private_key: `-----BEGIN PRIVATE KEY-----\n${der}\n-----END PRIVATE KEY-----\n` });
  });

  const world = (): Seen[] => outside((u, init) => {
    if (u.href === "https://test.salesforce.com/services/oauth2/token") return json({ access_token: "access-1", refresh_token: "refresh-1", instance_url: SF, id: `https://test.salesforce.com/id/${ORG}/${STAFF}` });
    if (u.href.startsWith("https://test.salesforce.com/id/")) return json({ user_id: STAFF, organization_id: ORG, display_name: "Pat Staff", active: true });
    if (u.origin === SF && u.pathname.endsWith("/me")) return json(sfStatus === 200 ? me : [{ errorCode: "SERVER_UNAVAILABLE" }], sfStatus);
    if (u.href === "https://oauth2.googleapis.com/token") {
      const claim = JSON.parse(new TextDecoder().decode(b64ToBytes(new URLSearchParams(String(init?.body)).get("assertion")!.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))));
      return json(googleSignIn === 200 ? { access_token: `google-${claim.scope.split("/").pop()}`, expires_in: 3599 } : { error: "invalid_grant" }, googleSignIn);
    }
    if (u.hostname === "analyticsdata.googleapis.com") {
      const row = (name: string | null, ...v: number[]) => ({ ...(name ? { dimensionValues: [{ value: name }] } : {}), metricValues: v.map((x) => ({ value: String(x) })) });
      return json({ reports: [{ rows: [row(null, 300, 200)] }, { rows: [row(now.replace("-", ""), 280, 190), row("209901", 5, 5)] }, { rows: [row("Paid Search", 180), row("Direct", 120)] }] });
    }
    if (u.hostname === "googleads.googleapis.com") {
      if (adsAnswer !== 200) return json({ error: { code: adsAnswer, message: "secret detail" } }, adsAnswer);
      const metrics = { costMicros: "12340000", impressions: "1000", clicks: "60", conversions: 2.5 };
      const q = String(JSON.parse(String(init?.body)).query);
      if (q.includes("segments.month")) return json({ results: [{ segments: { month: `${now}-01` }, metrics }] });
      return json({ results: [{ ...(q.includes("FROM campaign ") ? { campaign: { name: "Sample\ncampaign", resourceName: "customers/1/campaigns/2" } } : {}), metrics }] });
    }
    if (u.hostname === "graph.facebook.com") {
      if (metaAnswer) return metaAnswer.clone();
      const r = { spend: "45.67", impressions: "5000", inline_link_clicks: "80", date_start: `${now}-01`, account_id: "111222333" };
      return json({ data: [u.searchParams.get("level") === "campaign" ? { ...r, campaign_name: "Sample giving" } : r] });
    }
    return undefined;
  });
  const connected = (over = {}) => makeEnv({
    DEV_MOCK: "0", SF_ORG_ID: ORG, GOOGLE_REPORTS_KEY: account, GA_PROPERTY: "123456789", GOOGLE_ADS_ACCOUNT: "111-222-3333", GOOGLE_GRANT_ACCOUNT: "4445556666",
    META_ADS_TOKEN: META, META_ADS_ACCOUNT: "act_111222333", ...over,
  });
  async function open(e = connected(), query = "") {
    const login = await call(e, `${APP}/auth/login`), state = new URL(login.headers.get("location")!).searchParams.get("state")!;
    const cookie = cookieFrom(await call(e, `${APP}/auth/callback?code=abc&state=${state}`));
    return call(e, `${APP}/api/marketing${query}`, { cookie });
  }
  const reports = (seen: Seen[]) => seen.filter((s) => /googleapis|facebook/.test(s.url));

  beforeEach(async () => {
    for (const t of ["sessions", "oauth_states"]) await env.DB.exec(`DELETE FROM ${t}`);
    forgetMarketing();
    me = { track: null, roles: ["WCF_Super_Admin"], flags: false }; sfStatus = googleSignIn = adsAnswer = 200; metaAnswer = null;
  });
  afterEach(() => vi.restoreAllMocks());

  it("opens for super admins and community relations only, and nobody else's visit asks for a report", async () => {
    const seen = world();
    expect((await call(connected(), `${APP}/api/marketing`)).status).toBe(401);
    for (const no of [{ track: null, roles: [] }, { track: "k9", roles: [] }, { track: "resiliency", roles: ["WCF_Development"] }, null, "yes"]) {
      me = no;
      expect((await open()).status).toBe(403);
    }
    sfStatus = 503; // Salesforce can't say, so the answer is no
    expect((await open()).status).toBeGreaterThanOrEqual(400);
    expect(reports(seen)).toEqual([]);
    sfStatus = 200;
    for (const yes of [{ track: "community", roles: [] }, { track: null, roles: ["WCF_Super_Admin"] }]) {
      me = yes;
      expect((await open()).status).toBe(200);
    }
  });

  it("shapes every source into totals and campaign names", async () => {
    world();
    const d = await (await open()).json<MarketingData>();
    const ads = { spend: 12.34, views: 1000, clicks: 60, results: 2.5 }, meta = { spend: 45.67, views: 5000, clicks: 80, results: null };
    expect(d.google).toEqual({ state: "ok", total: ads, months: [{ month: now, ...ads }], campaigns: [{ name: "Sample campaign", ...ads }] });
    expect(d.grant).toEqual(d.google);
    expect(d.meta).toEqual({ state: "ok", total: meta, months: [{ month: now, ...meta }], campaigns: [{ name: "Sample giving", ...meta }] });
    expect(d.site).toEqual({ state: "ok", total: { visits: 300, visitors: 200 }, months: [{ month: now, visits: 280, visitors: 190 }], channels: [{ name: "Paid Search", visits: 180 }, { name: "Direct", visits: 120 }] });
    expect(d.months).toEqual(months);
    expect(JSON.stringify(d)).not.toMatch(/111222333|4445556666|123456789|resourceName|token/);
  });

  it("only ever asks for reports: fixed addresses, no key in any of them, and a signature Google can check", async () => {
    const seen = world();
    await open(connected({ GOOGLE_ADS_MANAGER: "999-888-7777" }));
    const asked = reports(seen);
    expect([...new Set(asked.map((s) => `${s.method} ${s.url.split("?")[0]}`))].sort()).toEqual([
      "GET https://graph.facebook.com/v27.0/act_111222333/insights",
      "POST https://analyticsdata.googleapis.com/v1beta/properties/123456789:batchRunReports",
      "POST https://googleads.googleapis.com/v26/customers/1112223333/googleAds:search",
      "POST https://googleads.googleapis.com/v26/customers/4445556666/googleAds:search",
      "POST https://oauth2.googleapis.com/token",
    ]);
    for (const s of asked) {
      expect(s.url).not.toMatch(/token=|google-|meta-test/);
      if (s.url.includes("googleads")) expect(JSON.parse(s.body!).query).toMatch(/^SELECT /);
    }
    expect(asked.filter((s) => s.url.includes("facebook")).every((s) => s.auth === `Bearer ${META}`)).toBe(true);
    expect(asked.filter((s) => s.url.includes("googleads")).every((s) => s.auth === "Bearer google-adwords")).toBe(true);
    const [head, claim, sig] = new URLSearchParams(asked.find((s) => s.url.endsWith("/token"))!.body!).get("assertion")!.split(".");
    const bytes = b64ToBytes(sig.replace(/-/g, "+").replace(/_/g, "/"));
    expect(b64url(bytes)).toBe(sig);
    expect(await crypto.subtle.verify("RSASSA-PKCS1-v1_5", signer, bytes, new TextEncoder().encode(`${head}.${claim}`))).toBe(true);
  });

  it("says which source isn't connected, and asks it nothing", async () => {
    const seen = world();
    const d = await (await open(connected({ GOOGLE_REPORTS_KEY: undefined, META_ADS_ACCOUNT: "" }))).json<MarketingData>();
    expect([d.meta, d.google, d.grant, d.site]).toEqual(Array(4).fill({ state: "off" }));
    expect(reports(seen)).toEqual([]);
    const part = await (await open(connected({ GOOGLE_GRANT_ACCOUNT: "../9", META_ADS_TOKEN: "" }))).json<MarketingData>();
    expect([part.meta.state, part.google.state, part.grant.state, part.site.state]).toEqual(["off", "ok", "off", "ok"]);
  });

  it("keeps the rest when one source fails, says why in one word, and logs no detail", async () => {
    world();
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    adsAnswer = 403;
    metaAnswer = json({ error: { code: 190, message: "secret detail" } }, 400);
    let d = await (await open()).json<MarketingData>();
    expect([d.meta, d.google, d.grant, d.site.state]).toEqual([{ state: "refused" }, { state: "refused" }, { state: "refused" }, "ok"]);
    adsAnswer = 429;
    metaAnswer = json({ error: { code: 17 } }, 400);
    d = await (await open()).json<MarketingData>();
    expect([d.meta.state, d.google.state]).toEqual(["down", "down"]);
    forgetMarketing();
    googleSignIn = 400;
    d = await (await open()).json<MarketingData>();
    expect([d.google.state, d.site.state]).toEqual(["refused", "refused"]);
    forgetMarketing();
    d = await (await open(connected({ GOOGLE_REPORTS_KEY: "private words" }))).json<MarketingData>();
    expect(d.site.state).toBe("refused");
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/secret detail|private words|meta-test/);
  });

  it("keeps an answer for a few minutes by period, and refuses a period it doesn't know", async () => {
    const seen = world();
    await open();
    const first = reports(seen).length;
    await open();
    expect(reports(seen)).toHaveLength(first);
    await open(undefined, "?period=12m");
    expect(reports(seen).length).toBeGreaterThan(first);
    expect((await open(undefined, "?period=5y")).status).toBe(400);
  });

  it("follows the track in sample data", async () => {
    const LOCAL = "http://localhost:5173";
    const at = async (track?: string) => {
      const e = makeEnv({ DEV_MOCK: "1", DEV_MOCK_TRACK: track }), cookie = cookieFrom(await call(e, `${LOCAL}/auth/login`));
      return (await call(e, `${LOCAL}/api/marketing`, { cookie })).status;
    };
    expect([await at(), await at("community"), await at("k9")]).toEqual([200, 200, 403]);
  });
});
