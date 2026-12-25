// Website events (Seth, Dec 21 2026): reading and rewriting the website's event lists safely, and the staff routes
// that post, change, move and delete events. WordPress and Salesforce are fakes here; every event is made up.
import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { call, cookieFrom, makeEnv } from "./helpers";
import { testJpeg } from "./photo-fake";
import { cleanPng } from "../worker/png";
import {
  EventsFormatError, MARK_END, MARK_START, campaignFromLink, cleanInput, escapeHtml, forStaff, listJson, locate, replaceList, safeUrl,
  storedEvents, storedFields, unescapeHtml,
} from "../worker/website-events";
import { resetMockSite } from "../worker/website-events-mock";
import type { WebsiteEventsData } from "../src/lib/website-events";

const SITE = "https://site.example.org";
const day = (n: number) => new Date(Date.now() + n * 86_400_000).toLocaleDateString("en-CA", { timeZone: "America/New_York" });
const TODAY = day(0);

/** Like the website's upcoming block: double quotes, a trailing comma, and code after the list. */
const upcomingBlock = (events: string) => `<!--
Single block for the CMS.
-->
<div class="events-slider-wrapper"><div id="events-container"></div></div>
<script>
  window.onload = function () {
    const DISPLAY_TIMEZONE = "America/New_York"; // or null
    // --- Event Data (can be easily modified here) ---
    const allEvents = [${events}
      ].filter(function(e){/*autoHidePast*/try{return new Date(e.date+"T23:59:59")>=new Date();}catch(_){return true;}});
    const eventDates = new Set(allEvents.map((event) => event.date));
  };
</script>`;

const PANTRY = `
      {
        date: "${day(30)}",
        time: "1PM - 4PM",
        title: "Sample Pantry",
        description: "Food help for veterans & families. Click the link below to volunteer.",
        ticketLink: "${SITE}/volunteer-sign-up/?wcf_event=701WK00000PANTRAAA",
        promoImageUrl: "${SITE}/wp-content/uploads/2026/03/pantry.png",
        googleMapsEmbedUrl: "",
        locationName: "Location to be announced",
        buttonText: "Volunteer Sign Up",
      },`;

/** Like the website's past block: single quotes, comments, an entity, a value on the next line. */
const pastBlock = `<script>
  window.onload = function() {
    const WIDGET_TITLE = '';
    const allEvents = [
      {
        date: '2025-11-08',
        time: '1PM Start',
        title: 'Sample Birthday Ball', // hosted by a partner
        description:
          'Join us & celebrate.',
        ticketLink: '#',
        promoImageUrl: '${SITE}/wp-content/uploads/2025/10/ball.jpg',
        googleMapsEmbedUrl: 'https://www.google.com/maps/embed?pb=!1m18!2sCharlie%20%26%20Joe&#39;s!5e0',
        locationName: 'Charlie & Joes',
        buttonText: 'Learn More'
      },
      /* an older one */
      {
        date: "2025-09-08", time: "6PM Start", title: "Sample Gala", description: "Featuring a \\"DJ\\" \\u2014 live",
        ticketLink: "#", promoImageUrl: "${SITE}/wp-content/uploads/2025/11/gala.jpg", googleMapsEmbedUrl: "", locationName: "Sample Museum",
        buttonText: "Learn More", extraNote: "kept",
      },
    ];
    allEvents.sort((a, b) => new Date(b.date) - new Date(a.date));
  };
</script>`;

const heldBlock = `<!-- WCF app: events held back. -->\n<script>const heldEvents = ${MARK_START}[]${MARK_END};</script>`;

describe("reading the website's lists", () => {
  it("reads the hand-written upcoming and past lists as they are on the website", async () => {
    const up = locate(upcomingBlock(PANTRY));
    expect(up.marked).toBe(false);
    const [pantry] = await storedEvents("upcoming", up);
    expect(pantry.fields.title).toBe("Sample Pantry");
    expect(forStaff(pantry, SITE)).toMatchObject({ campaignId: "701WK00000PANTRAAA", place: "Location to be announced", mapUrl: "" });

    const past = await storedEvents("past", locate(pastBlock));
    expect(past.map((e) => e.fields.title)).toEqual(["Sample Birthday Ball", "Sample Gala"]);
    expect(past[0].fields.description).toBe("Join us & celebrate.");
    expect(past[1].fields.description).toBe('Featuring a "DJ" — live');
    expect(forStaff(past[0], SITE)).toMatchObject({ campaignId: null, link: "", buttonText: "Learn More" });
    // Handles stay the same each time the same list is read.
    expect((await storedEvents("past", locate(pastBlock))).map((e) => e.id)).toEqual(past.map((e) => e.id));
  });

  it("writes a list back changing nothing outside it, and marks where it is", async () => {
    const raw = upcomingBlock(PANTRY);
    const at = locate(raw);
    const events = await storedEvents("upcoming", at);
    const out = replaceList(raw, at, listJson("upcoming", events));
    expect(out.startsWith(raw.slice(0, at.start))).toBe(true);
    expect(out.endsWith(raw.slice(at.end))).toBe(true);
    expect(out).toContain(`${MARK_START}[`);
    expect(out).toContain(`]${MARK_END}.filter(function(e)`);
    const again = locate(out);
    expect(again.marked).toBe(true);
    const back = await storedEvents("upcoming", again);
    expect(back[0].id).toBe(events[0].id);
    expect(back[0].fields).toEqual({ ...events[0].fields, wcfId: events[0].id });
    // Writing the marked list again changes nothing.
    expect(replaceList(out, again, listJson("upcoming", back))).toBe(out);
  });

  it("keeps any text key someone added by hand", async () => {
    const at = locate(pastBlock);
    const json = listJson("past", await storedEvents("past", at));
    expect(json).toContain('"extraNote": "kept"');
  });

  it("refuses anything that isn't a plain list of plain values, changing nothing", async () => {
    const bad: Record<string, string> = {
      "no list": "<p>No events</p>",
      "two lists": upcomingBlock(PANTRY) + upcomingBlock(PANTRY),
      "a function call": upcomingBlock(`{ date: "2027-01-01", title: alert(1) },`),
      "template code": upcomingBlock("{ title: `x${alert(1)}` },"),
      "a stray value": upcomingBlock(`{ date: "2027-01-01" }, 5,`),
      "an object inside": upcomingBlock(`{ date: "2027-01-01", more: { a: 1 } },`),
      "a prototype key": upcomingBlock(`{ __proto__: "x" },`),
      "unclosed": upcomingBlock(`{ title: "x },`),
      "start mark only": `const allEvents = ${MARK_START}[];`,
      "end mark only": `const allEvents = [];${MARK_END}`,
    };
    for (const [why, raw] of Object.entries(bad)) {
      await expect((async () => storedEvents("upcoming", locate(raw)))(), why).rejects.toBeInstanceOf(EventsFormatError);
    }
  });

  it("nothing in an event can end the website's script", async () => {
    const at = locate(heldBlock);
    const json = listJson("held", [{ id: "eabcdef12", fields: { title: "</script><script>alert(1)</script>", date: "2027-01-01" } }]);
    const out = replaceList(heldBlock, at, json);
    expect(out.match(/<\/script>/g)).toHaveLength(1);
    const back = await storedEvents("held", locate(out));
    expect(back[0].fields.title).toBe("</script><script>alert(1)</script>");
  });
});

describe("checking what staff send", () => {
  const good = {
    title: "Pantry <b>Day</b> & more", date: day(10), time: "1PM - 4PM", place: "Sample Hall", description: "Line one\nline two",
    image: `${SITE}/wp-content/uploads/2026/12/pantry.jpg`, mapAddress: "1 Sample St, Jupiter, FL", mapUrl: "",
    button: "link", link: "https://tickets.example.org/x?id=1&b=2", buttonText: "",
  };

  it("cleans text, builds the map and fills in the button", () => {
    const r = cleanInput(good, SITE, TODAY);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.description).toBe("Line one line two");
    expect(r.value.mapUrl).toBe("https://www.google.com/maps?q=1%20Sample%20St%2C%20Jupiter%2C%20FL&output=embed");
    expect(r.value.buttonText).toBe("Learn More");
    expect(escapeHtml(r.value.title)).toBe("Pantry &lt;b&gt;Day&lt;/b&gt; &amp; more");
  });

  it("builds a map the app knows again when the address has an apostrophe", () => {
    const r = cleanInput({ ...good, mapAddress: "St. Sample's Hall, 5 Sample St, Jupiter, FL" }, SITE, TODAY);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    // No link the app writes to the website holds an apostrophe, and the app has to read its own map back:
    // read back as "no map", the next change to the event would take the map off the website.
    expect(r.value.mapUrl).toBe("https://www.google.com/maps?q=St.%20Sample%27s%20Hall%2C%205%20Sample%20St%2C%20Jupiter%2C%20FL&output=embed");
    expect(forStaff({ id: "eabcdef12", fields: storedFields(r.value, r.value.link) }, SITE).mapUrl).toBe(r.value.mapUrl);
  });

  it("refuses links and pictures that could do harm or aren't the website's own", () => {
    const tries: [Record<string, unknown>, string][] = [
      [{ link: "javascript:alert(1)" }, "bad_link"],
      [{ link: "http://tickets.example.org" }, "bad_link"],
      [{ link: 'https://x.example.org/"onmouseover="alert(1)' }, "bad_link"],
      [{ link: "https://x.example.org/a'b" }, "bad_link"],
      [{ link: "https://user:pw@x.example.org/" }, "bad_link"],
      [{ image: "https://elsewhere.example.org/wp-content/uploads/a.jpg" }, "bad_image"],
      [{ image: `${SITE}/wp-content/uploads/../wp-config.php` }, "bad_image"],
      [{ image: `${SITE}/wp-content/uploads/a.svg` }, "bad_image"],
      [{ mapAddress: "", mapUrl: "https://evil.example.org/maps" }, "bad_map"],
      [{ date: "2027-02-30" }, "bad_date"],
      [{ date: day(4000) }, "bad_date"],
      [{ title: "   " }, "bad_title"],
      [{ title: "x".repeat(121) }, "bad_title"],
      [{ button: "signup" }, "bad_campaign"],
      [{ button: "signup", campaign: { kind: "existing", id: "003WK00000PERSONAAA" } }, "bad_campaign"],
      [{ button: "other" }, "bad_button"],
    ];
    for (const [change, error] of tries) {
      expect(cleanInput({ ...good, ...change }, SITE, TODAY), JSON.stringify(change)).toEqual({ ok: false, error });
    }
    expect(safeUrl("https://x.example.org/a b")).toBeNull();
    expect(safeUrl("https://x.example.org/<x>")).toBeNull();
  });

  it("reads entities back as text, and knows the website's own sign-up links", () => {
    expect(unescapeHtml("Charlie &amp; Joe&#39;s &trade; &#x2014; &bogus;")).toBe("Charlie & Joe's ™ — &bogus;");
    expect(campaignFromLink(`${SITE}/volunteer-sign-up/?wcf_event=701WK00000PANTRAAA`, SITE)).toBe("701WK00000PANTRAAA");
    expect(campaignFromLink(`https://other.example.org/volunteer-sign-up/?wcf_event=701WK00000PANTRAAA`, SITE)).toBeNull();
    expect(campaignFromLink(`${SITE}/volunteer-sign-up/?wcf_event=003WK00000PERSONAAA`, SITE)).toBeNull();
  });
});

describe("cleanPng", () => {
  const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
  const chunk = (type: string, data: number[]) => [...u32(data.length), ...[...type].map((c) => c.charCodeAt(0)), ...data, 0, 0, 0, 0];
  const text = (s: string) => [...new TextEncoder().encode(s)];
  const png = (extra: number[][] = [], after: number[] = []) => Uint8Array.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    ...chunk("IHDR", [...u32(800), ...u32(450), 8, 2, 0, 0, 0]),
    ...extra.flat(),
    ...chunk("IDAT", [1, 2, 3, 4]),
    ...chunk("IEND", []),
    ...after,
  ]);

  it("drops text, camera details and anything after the picture", () => {
    const sent = png([chunk("tEXt", text("Author\0Someone")), chunk("eXIf", text("GPS 26.9 -80.1")), chunk("sRGB", [0])], text("TRAILER"));
    const c = cleanPng(sent)!;
    expect(c).toMatchObject({ width: 800, height: 450 });
    const s = new TextDecoder("latin1").decode(c.bytes);
    for (const x of ["Someone", "GPS", "TRAILER", "tEXt", "eXIf"]) expect(s.includes(x), x).toBe(false);
    expect(s.includes("sRGB")).toBe(true);
    expect(cleanPng(c.bytes)!.bytes).toEqual(c.bytes);
  });

  it("refuses what isn't a whole PNG", () => {
    expect(cleanPng(new Uint8Array(10))).toBeNull();
    expect(cleanPng(png().subarray(0, 40))).toBeNull();
    expect(cleanPng(Uint8Array.from([...png().subarray(0, 8), ...chunk("IDAT", [1]), ...chunk("IEND", [])]))).toBeNull();
  });
});

// ── the routes, with WordPress and Salesforce faked ──────────────────────────

const BASE = "https://app.warriorschoice.org";
const ORG = "00DWK000000TEST1AA";
const USER = "005WK000000TEST9AA";
const SF = "https://example--sandbox.sandbox.my.salesforce.com/services/apexrest/wcfsite/v1";
const e = makeEnv({
  DEV_MOCK: "0", SF_ORG_ID: ORG, WP_SITE: SITE, WP_USER: "app-user", WP_APP_PASSWORD: "abcd efgh ijkl mnop",
  WP_EVENTS_UPCOMING: "101", WP_EVENTS_PAST: "102", WP_EVENTS_HELD: "103",
});
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json" } });

interface Fake {
  blocks: Record<number, { raw: string; status: string }>;
  campaigns: Record<string, { id: string; name: string; startDate: string; active: boolean }>;
  writes: { id: number; raw: string }[];
  sf: { method: string; path: string; body: unknown }[];
  media: { type: string; bytes: Uint8Array; disposition: string }[];
  auth: string[];
  manager: boolean;
  filter: boolean;
  failWrite: number | null;
}
let fake: Fake;

function setUp(): Fake {
  fake = {
    blocks: {
      101: { raw: upcomingBlock(PANTRY), status: "private" },
      102: { raw: pastBlock, status: "private" },
      103: { raw: heldBlock, status: "private" },
    },
    campaigns: { "701WK00000PANTRAAA": { id: "701WK00000PANTRAAA", name: "Sample Pantry - 1/1/27", startDate: day(30), active: true } },
    writes: [], sf: [], media: [], auth: [], manager: true, filter: false, failWrite: null,
  };
  let made = 0;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    const method = init?.method ?? "GET";
    if (url === "https://test.salesforce.com/services/oauth2/token")
      return json({ access_token: "access-1", refresh_token: "refresh-1", instance_url: "https://example--sandbox.sandbox.my.salesforce.com", id: `https://test.salesforce.com/id/${ORG}/${USER}` });
    if (url.startsWith("https://test.salesforce.com/id/")) return json({ user_id: USER, organization_id: ORG, display_name: "Pat Poster", active: true });
    if (url.startsWith(SF)) {
      const u = new URL(url);
      const path = u.pathname.slice(new URL(SF).pathname.length);
      const body = init?.body ? JSON.parse(String(init.body)) : null;
      fake.sf.push({ method, path, body });
      if (!fake.manager) return json({ error: "forbidden" }, 403);
      if (path === "/access") return json({ canManage: true });
      if (path === "/overview") return json({ canManage: true, available: true, campaigns: Object.values(fake.campaigns).map((c) => ({ ...c, leak: "x" })) });
      if (path === "/campaign" && method === "GET") {
        const c = fake.campaigns[u.searchParams.get("id") ?? ""];
        return c ? json(c) : json({ error: "not_found" }, 404);
      }
      if (path === "/campaign" && method === "POST") {
        const id = `701WK0000000NEW${made++}AA`;
        fake.campaigns[id] = { id, name: body.name, startDate: body.startDate, active: body.active };
        return json(fake.campaigns[id]);
      }
      if (path === "/campaign/active") {
        const c = fake.campaigns[body.id];
        if (!c) return json({ error: "not_found" }, 404);
        c.active = body.active;
        return json(c);
      }
      throw new Error("unexpected Salesforce call " + path);
    }
    if (url.startsWith(`${SITE}/wp-json/`)) {
      fake.auth.push(new Headers(init?.headers).get("Authorization") ?? "");
      expect(init?.redirect).toBe("manual");
      const u = new URL(url);
      const m = /^\/wp-json\/wp\/v2\/ux-blocks\/(\d+)$/.exec(u.pathname);
      if (m) {
        const id = Number(m[1]);
        const b = fake.blocks[id];
        if (!b) return json({ code: "rest_post_invalid_id" }, 404);
        if (method === "POST") {
          if (fake.failWrite === id) return json({ code: "boom" }, 500);
          const sent = JSON.parse(String(init!.body)).content as string;
          b.raw = fake.filter ? sent.replace(/<script[\s\S]*?<\/script>/g, "") : sent;
          fake.writes.push({ id, raw: b.raw });
        }
        return json({ id, status: b.status, content: { raw: b.raw, rendered: "x" } });
      }
      if (u.pathname === "/wp-json/wp/v2/media" && method === "GET") {
        return json([
          { id: 7, source_url: `${SITE}/wp-content/uploads/2026/12/a.jpg`, alt_text: "A", media_details: { sizes: { medium: { source_url: `${SITE}/wp-content/uploads/2026/12/a-300x169.jpg` } } } },
          { id: 8, source_url: "https://elsewhere.example.org/b.jpg", alt_text: "B" },
          { id: 9, source_url: `${SITE}/wp-content/uploads/2026/12/c.svg` },
        ]);
      }
      if (u.pathname === "/wp-json/wp/v2/media" && method === "POST") {
        const h = new Headers(init?.headers);
        fake.media.push({ type: h.get("Content-Type") ?? "", bytes: new Uint8Array(init!.body as ArrayBuffer), disposition: h.get("Content-Disposition") ?? "" });
        return json({ id: 50, source_url: `${SITE}/wp-content/uploads/2026/12/new.jpg`, alt_text: "" });
      }
      if (/^\/wp-json\/wp\/v2\/media\/\d+$/.test(u.pathname)) return json({ id: 50 });
      if (u.pathname === "/wp-json/wpaas/v1/flush-cache") return json({ ok: true });
    }
    throw new Error("unexpected fetch " + url + " " + method);
  });
  return fake;
}

async function signIn(): Promise<string> {
  const start = await call(e, `${BASE}/auth/login`);
  const state = new URL(start.headers.get("location")!).searchParams.get("state")!;
  return cookieFrom(await call(e, `${BASE}/auth/callback?code=abc&state=${encodeURIComponent(state)}`));
}
const page = async (ck: string) => (await call(e, `${BASE}/api/website-events`, { cookie: ck })).json<WebsiteEventsData>();
const post = (ck: string, path: string, body: unknown) =>
  call(e, `${BASE}/api/website-events/${path}`, { cookie: ck, method: "POST", write: true, body: JSON.stringify(body) });
/** A form as a browser sends it, with its length. */
async function sendImage(ck: string, form: FormData): Promise<Response> {
  const r = new Request("http://x/", { method: "POST", body: form });
  const buf = await r.arrayBuffer();
  return call(e, `${BASE}/api/website-events/images`, {
    cookie: ck, method: "POST", write: true, body: buf,
    headers: { "content-type": r.headers.get("content-type")!, "Content-Length": String(buf.byteLength) },
  });
}
const newEvent = (over: Record<string, unknown> = {}) => ({
  title: "Sample Coat Drive <b>2027</b>", date: day(45), time: "10AM - 2PM", place: "Sample Church & Hall", description: "Bring coats.",
  image: `${SITE}/wp-content/uploads/2026/12/coats.jpg`, mapAddress: "", mapUrl: "", button: "signup", link: "", buttonText: "",
  campaign: { kind: "new", name: "" }, ...over,
});

beforeEach(() => resetMockSite());
afterEach(() => vi.restoreAllMocks());

describe("Website events page", () => {
  it("shows the three lists to someone who may post events, signing in to WordPress as the app's user", async () => {
    setUp();
    const ck = await signIn();
    const d = await page(ck);
    expect(d.mode).toBe("test");
    expect(d.canManage).toBe(true);
    expect(d.lists.upcoming.map((x) => x.title)).toEqual(["Sample Pantry"]);
    expect(d.lists.past).toHaveLength(2);
    expect(d.lists.held).toEqual([]);
    expect(d.campaigns.rows[0]).toEqual({ id: "701WK00000PANTRAAA", name: "Sample Pantry - 1/1/27", startDate: day(30), active: true });
    expect(fake.auth.every((a) => a === `Basic ${btoa("app-user:abcd efgh ijkl mnop")}`)).toBe(true);
    expect(JSON.stringify(d)).not.toContain("abcd efgh");
    expect(fake.writes).toEqual([]);
  });

  it("staff without the permission set see the public lists only, and can't change anything", async () => {
    setUp();
    fake.manager = false;
    fake.blocks[103].raw = heldBlock.replace("[]", `[{"wcfId":"esecret123","title":"Unannounced","date":"${day(90)}"}]`);
    const ck = await signIn();
    const d = await page(ck);
    expect(d.canManage).toBe(false);
    expect(d.lists.held).toEqual([]);
    expect(JSON.stringify(d)).not.toContain("Unannounced");
    const res = await post(ck, "save", { version: d.version, list: "upcoming", event: newEvent() });
    expect(res.status).toBe(403);
    expect((await post(ck, "move", { version: d.version, id: d.lists.upcoming[0].id, to: "held" })).status).toBe(403);
    expect((await call(e, `${BASE}/api/website-events/images`, { cookie: ck })).status).toBe(403);
    expect(fake.writes).toEqual([]);
  });

  it("posts a volunteer event: a new sign-up campaign first, then the card, with its text made safe", async () => {
    setUp();
    const ck = await signIn();
    const d = await page(ck);
    const res = await post(ck, "save", { version: d.version, list: "upcoming", event: newEvent() });
    expect(res.status).toBe(200);
    const after = await res.json<WebsiteEventsData>();
    const ev = after.lists.upcoming.find((x) => x.title === "Sample Coat Drive <b>2027</b>")!;
    expect(ev.campaignId).toMatch(/^701WK0000000NEW0AA$/);
    expect(ev.link).toBe(`${SITE}/volunteer-sign-up/?wcf_event=${ev.campaignId}`);
    expect(ev.buttonText).toBe("Volunteer Sign Up");
    const made = fake.sf.find((x) => x.method === "POST" && x.path === "/campaign")!;
    expect(made.body).toMatchObject({ startDate: day(45), active: true });
    expect((made.body as { name: string }).name).toMatch(/^Sample Coat Drive <b>2027<\/b> - \d+\/\d+\/\d\d$/);
    // On the website: escaped for the page's HTML, and never able to end its script.
    const raw = fake.blocks[101].raw;
    expect(raw).toContain("Sample Coat Drive &lt;b&gt;2027&lt;/b&gt;");
    expect(raw).toContain("Sample Church &amp; Hall");
    expect(raw).not.toContain("<b>2027");
    expect(raw.match(/<script>/g)).toHaveLength(1);
    expect(raw).toContain(".filter(function(e){/*autoHidePast*/");
    // The activity log says what was done, not what the event says.
    const log = await env.DB.prepare("SELECT action, outcome, detail FROM audit_log WHERE sf_user_id = ? AND action LIKE 'site-events.%' ORDER BY id").bind(USER).all();
    expect(log.results.map((r) => [r.action, r.outcome])).toEqual([["site-events.campaign", "ok"], ["site-events.save", "ok"]]);
    expect(JSON.stringify(log.results)).not.toMatch(/Coat|Church/);
  });

  it("refuses a change made from an old copy of the lists, writing nothing", async () => {
    setUp();
    const ck = await signIn();
    const d = await page(ck);
    fake.blocks[102].raw = fake.blocks[102].raw.replace("Sample Gala", "Sample Gala (fixed by hand)");
    const res = await post(ck, "save", { version: d.version, list: "upcoming", event: newEvent() });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "changed" });
    expect(fake.writes).toEqual([]);
    expect(fake.sf.some((x) => x.method === "POST")).toBe(false);
  });

  it("takes an event down and archives one, closing and opening its sign-up campaign with it", async () => {
    setUp();
    const ck = await signIn();
    let d = await page(ck);
    const pantry = d.lists.upcoming[0];
    let res = await post(ck, "move", { version: d.version, id: pantry.id, to: "held" });
    expect(res.status).toBe(200);
    d = await res.json<WebsiteEventsData>();
    expect(d.lists.upcoming).toEqual([]);
    expect(d.lists.held.map((x) => x.id)).toEqual([pantry.id]);
    expect(fake.campaigns["701WK00000PANTRAAA"].active).toBe(false);
    // Held first, then off the upcoming list.
    expect(fake.writes.map((w) => w.id)).toEqual([103, 101]);

    res = await post(ck, "move", { version: d.version, id: pantry.id, to: "upcoming" });
    d = await res.json<WebsiteEventsData>();
    expect(d.lists.upcoming.map((x) => x.id)).toEqual([pantry.id]);
    expect(fake.campaigns["701WK00000PANTRAAA"].active).toBe(true);

    res = await post(ck, "move", { version: d.version, id: pantry.id, to: "past" });
    d = await res.json<WebsiteEventsData>();
    expect(d.lists.past[0].id).toBe(pantry.id); // newest first
    expect(fake.campaigns["701WK00000PANTRAAA"].active).toBe(false);
    // Past events and their text were written back as they were.
    expect(fake.blocks[102].raw).toContain('"description": "Join us & celebrate."');
  });

  it("won't put a past date on the upcoming list, and deletes only what was taken down", async () => {
    setUp();
    const ck = await signIn();
    const d = await page(ck);
    let res = await post(ck, "save", { version: d.version, list: "upcoming", event: newEvent({ date: day(-1) }) });
    expect(await res.json()).toEqual({ error: "date_passed" });
    res = await post(ck, "move", { version: d.version, id: d.lists.past[0].id, to: "upcoming" });
    expect(await res.json()).toEqual({ error: "date_passed" });
    res = await post(ck, "delete", { version: d.version, id: d.lists.upcoming[0].id });
    expect(await res.json()).toEqual({ error: "take_down_first" });
    expect(fake.writes).toEqual([]);

    res = await post(ck, "save", { version: d.version, list: "held", event: newEvent({ button: "link", link: "https://tickets.example.org/coats", campaign: null }) });
    const held = (await res.json<WebsiteEventsData>()).lists.held[0];
    expect(held).toMatchObject({ campaignId: null, link: "https://tickets.example.org/coats", buttonText: "Learn More" });
    const d2 = await page(ck);
    res = await post(ck, "delete", { version: d2.version, id: held.id });
    expect((await res.json<WebsiteEventsData>()).lists.held).toEqual([]);
  });

  it("edits an event where it is, keeping its handle", async () => {
    setUp();
    const ck = await signIn();
    const d = await page(ck);
    const pantry = d.lists.upcoming[0];
    const res = await post(ck, "save", {
      version: d.version, list: "upcoming", id: pantry.id,
      event: { ...newEvent(), title: "Sample Pantry (new time)", campaign: { kind: "existing", id: "701WK00000PANTRAAA" } },
    });
    const after = await res.json<WebsiteEventsData>();
    expect(after.lists.upcoming).toHaveLength(1);
    expect(after.lists.upcoming[0]).toMatchObject({ id: pantry.id, title: "Sample Pantry (new time)", campaignId: "701WK00000PANTRAAA" });
    expect(fake.sf.some((x) => x.method === "POST" && x.path === "/campaign")).toBe(false);
    // The wrong list for that id: refused.
    const d2 = await page(ck);
    expect((await post(ck, "save", { version: d2.version, list: "past", id: pantry.id, event: newEvent() })).status).toBe(409);
  });

  it("keeps the map of an event whose address has an apostrophe when the event is changed later", async () => {
    setUp();
    const ck = await signIn();
    const d = await page(ck);
    let res = await post(ck, "save", { version: d.version, list: "upcoming", event: newEvent({ mapAddress: "St. Sample's Hall, 5 Sample St" }) });
    const one = await res.json<WebsiteEventsData>();
    const ev = one.lists.upcoming.find((x) => x.title.startsWith("Sample Coat Drive"))!;
    expect(ev.mapUrl).toBe("https://www.google.com/maps?q=St.%20Sample%27s%20Hall%2C%205%20Sample%20St&output=embed");
    // Staff change the time and leave the address box empty: the page sends back the map it was given.
    res = await post(ck, "save", {
      version: one.version, list: "upcoming", id: ev.id,
      event: newEvent({ time: "11AM - 2PM", mapUrl: ev.mapUrl, campaign: { kind: "existing", id: ev.campaignId } }),
    });
    expect(res.status).toBe(200);
    const two = await res.json<WebsiteEventsData>();
    expect(two.lists.upcoming.find((x) => x.id === ev.id)).toMatchObject({ time: "11AM - 2PM", mapUrl: ev.mapUrl });
    expect(fake.blocks[101].raw).toContain("maps?q=St.%20Sample%27s%20Hall");
  });

  it("changes an event whose sign-up campaign this Salesforce doesn't have, keeping its link", async () => {
    setUp();
    delete fake.campaigns["701WK00000PANTRAAA"];
    const ck = await signIn();
    const d = await page(ck);
    const pantry = d.lists.upcoming[0];
    expect(pantry.campaignId).toBe("701WK00000PANTRAAA");
    const res = await post(ck, "save", {
      version: d.version, list: "upcoming", id: pantry.id,
      event: { ...newEvent(), time: "2PM - 5PM", campaign: { kind: "existing", id: "701WK00000PANTRAAA" } },
    });
    expect(res.status).toBe(200);
    const after = await res.json<WebsiteEventsData>();
    expect(after.lists.upcoming[0]).toMatchObject({ id: pantry.id, time: "2PM - 5PM", campaignId: "701WK00000PANTRAAA" });
    // A campaign picked for an event that doesn't link to it yet has to be one Salesforce has: staff are told to choose.
    const res2 = await post(ck, "save", { version: after.version, list: "held", event: newEvent({ campaign: { kind: "existing", id: "701WK00000GONE0AAA" } }) });
    expect(res2.status).toBe(400);
    expect(await res2.json()).toEqual({ error: "bad_campaign" });
    expect(fake.blocks[103].raw).toBe(heldBlock);
  });

  it("in test mode, never touches a list that is public on the website", async () => {
    setUp();
    fake.blocks[101].status = "publish";
    const ck = await signIn();
    const res = await call(e, `${BASE}/api/website-events`, { cookie: ck });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "website_public_block" });
    // Live mode allows the published upcoming and past lists, never a published held-back list.
    const live = makeEnv({ ...e, WP_EVENTS_LIVE: "1" });
    expect((await call(live, `${BASE}/api/website-events`, { cookie: ck })).status).toBe(200);
    fake.blocks[103].status = "publish";
    expect((await call(live, `${BASE}/api/website-events`, { cookie: ck })).status).toBe(409);
  });

  it("puts a list back if WordPress strips what was saved", async () => {
    setUp();
    fake.filter = true;
    const before = fake.blocks[103].raw;
    const ck = await signIn();
    const d = await page(ck);
    const res = await post(ck, "save", { version: d.version, list: "held", event: newEvent() });
    expect(res.status).toBe(409);
    const body = await res.json<{ error: string; campaignId?: string }>();
    expect(body.error).toBe("website_filtered");
    expect(body.campaignId).toMatch(/^701/); // so trying again uses the campaign already made
    fake.filter = false;
    expect(fake.writes.at(-1)!.raw).toBe(before.replace(/<script[\s\S]*?<\/script>/g, ""));
  });

  it("undoes the first half of a move when the second fails", async () => {
    setUp();
    const ck = await signIn();
    const d = await page(ck);
    const before = { up: fake.blocks[101].raw, held: fake.blocks[103].raw };
    fake.failWrite = 101;
    const res = await post(ck, "move", { version: d.version, id: d.lists.upcoming[0].id, to: "held" });
    expect(res.status).toBe(502);
    expect(fake.blocks[103].raw).toBe(before.held);
    expect(fake.blocks[101].raw).toBe(before.up);
    expect(fake.campaigns["701WK00000PANTRAAA"].active).toBe(true);
  });

  it("opens the sign-up campaign again when a take-down fails before anything moved", async () => {
    setUp();
    const ck = await signIn();
    const d = await page(ck);
    const before = { up: fake.blocks[101].raw, held: fake.blocks[103].raw };
    fake.failWrite = 103;
    const res = await post(ck, "move", { version: d.version, id: d.lists.upcoming[0].id, to: "held" });
    expect(res.status).toBe(502);
    // The event is still on the website, so people must still be able to sign up for it.
    expect(fake.blocks[101].raw).toBe(before.up);
    expect(fake.blocks[103].raw).toBe(before.held);
    expect(fake.campaigns["701WK00000PANTRAAA"].active).toBe(true);
    const log = await env.DB.prepare("SELECT outcome, detail FROM audit_log WHERE sf_user_id = ? AND action = 'site-events.move' ORDER BY id DESC LIMIT 1").bind(USER).first();
    expect(log).toEqual({ outcome: "error", detail: "upcoming to held" });
  });

  it("won't archive a 301st past event, which would stop the app reading the website's lists", async () => {
    setUp();
    const many = Array.from({ length: 300 }, (_, n) => ({ wcfId: `epast${String(n).padStart(4, "0")}`, date: "2025-01-01", title: `Sample past ${n}` }));
    fake.blocks[102].raw = `<script>const allEvents = ${MARK_START}${JSON.stringify(many)}${MARK_END};</script>`;
    const ck = await signIn();
    const d = await page(ck);
    expect(d.lists.past).toHaveLength(300);
    const res = await post(ck, "move", { version: d.version, id: d.lists.upcoming[0].id, to: "past" });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "too_many" });
    expect(fake.writes).toEqual([]);
    expect(fake.campaigns["701WK00000PANTRAAA"].active).toBe(true);
    expect((await call(e, `${BASE}/api/website-events`, { cookie: ck })).status).toBe(200);
  });

  it("keeps a sign-up campaign open while another event on the website still uses it", async () => {
    setUp();
    const ck = await signIn();
    let d = await page(ck);
    const pantry = d.lists.upcoming[0];
    expect(pantry.campaignId).toBe("701WK00000PANTRAAA");
    // The same event listed a second time (a post that seemed to fail and was made again), with the same campaign.
    let res = await post(ck, "save", { version: d.version, list: "upcoming", event: newEvent({ title: "Sample Pantry again", campaign: { kind: "existing", id: "701WK00000PANTRAAA" } }) });
    expect(res.status).toBe(200);
    d = await res.json<WebsiteEventsData>();
    const twin = d.lists.upcoming.find((x) => x.title === "Sample Pantry again")!;
    expect(twin.campaignId).toBe("701WK00000PANTRAAA");
    // Taking the second one down must not shut sign-ups for the one still on the website.
    res = await post(ck, "move", { version: d.version, id: twin.id, to: "held" });
    expect(res.status).toBe(200);
    expect(fake.campaigns["701WK00000PANTRAAA"].active).toBe(true);
    d = await res.json<WebsiteEventsData>();
    // Nor must an event saved without posting that names the same campaign.
    res = await post(ck, "save", { version: d.version, list: "held", event: newEvent({ title: "Sample not posted", campaign: { kind: "existing", id: "701WK00000PANTRAAA" } }) });
    expect(res.status).toBe(200);
    expect(fake.campaigns["701WK00000PANTRAAA"].active).toBe(true);
    d = await res.json<WebsiteEventsData>();
    // When the last event that uses it leaves the upcoming list, it closes as before.
    res = await post(ck, "move", { version: d.version, id: pantry.id, to: "held" });
    expect(res.status).toBe(200);
    expect(fake.campaigns["701WK00000PANTRAAA"].active).toBe(false);
  });

  it("makes no sign-up campaign for a new event when its list is already full", async () => {
    setUp();
    const many = Array.from({ length: 100 }, (_, n) => ({ wcfId: `eheld${String(n).padStart(4, "0")}`, date: day(60), title: `Sample held ${n}` }));
    fake.blocks[103].raw = heldBlock.replace("[]", JSON.stringify(many));
    const ck = await signIn();
    const d = await page(ck);
    expect(d.lists.held).toHaveLength(100);
    const campaigns = Object.keys(fake.campaigns).sort();
    const res = await post(ck, "save", { version: d.version, list: "held", event: newEvent() });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "too_many" });
    // Refused before anything is made: a campaign left behind would be made again on every try.
    expect(Object.keys(fake.campaigns).sort()).toEqual(campaigns);
    expect(fake.writes).toEqual([]);
  });

  it("needs the app's header and a session for every change", async () => {
    setUp();
    const ck = await signIn();
    const d = await page(ck);
    const noHeader = await call(e, `${BASE}/api/website-events/save`, { cookie: ck, method: "POST", body: JSON.stringify({ version: d.version, list: "upcoming", event: newEvent() }) });
    expect(noHeader.status).toBe(403);
    expect((await call(e, `${BASE}/api/website-events`)).status).toBe(401);
    expect((await call(e, `${BASE}/api/website-events?list=held`, { cookie: ck })).status).toBe(400);
    expect(fake.writes).toEqual([]);
  });

  it("says when the website isn't set up", async () => {
    setUp();
    const off = makeEnv({ ...e, WP_APP_PASSWORD: undefined });
    const ck = await signIn();
    const d = await (await call(off, `${BASE}/api/website-events`, { cookie: ck })).json<WebsiteEventsData>();
    expect(d.mode).toBe("off");
    expect((await post(ck, "move", { version: "", id: "x", to: "held" })).status).not.toBe(200);
  });

  it("lists only the website's own pictures, and cleans a new one before it goes up", async () => {
    setUp();
    const ck = await signIn();
    const list = await (await call(e, `${BASE}/api/website-events/images`, { cookie: ck })).json<{ images: { id: number; thumb: string }[] }>();
    expect(list.images).toEqual([{ id: 7, url: `${SITE}/wp-content/uploads/2026/12/a.jpg`, thumb: `${SITE}/wp-content/uploads/2026/12/a-300x169.jpg`, alt: "A" }]);

    const form = new FormData();
    form.append("file", new File([testJpeg(800, 450, { exif: "GPS 26.93 -80.09" })], "IMG_0001.jpg", { type: "image/jpeg" }));
    form.append("alt", "Volunteers packing boxes");
    const res = await sendImage(ck, form);
    expect(res.status).toBe(200);
    expect(fake.media).toHaveLength(1);
    expect(fake.media[0].type).toBe("image/jpeg");
    expect(fake.media[0].disposition).toMatch(/^attachment; filename="event-\d{4}-\d{2}-\d{2}-[0-9a-f]{6}\.jpg"$/);
    expect(new TextDecoder("latin1").decode(fake.media[0].bytes)).not.toContain("GPS");

    const bad = new FormData();
    bad.append("file", new File([new TextEncoder().encode("<svg onload=alert(1)>")], "x.jpg", { type: "image/jpeg" }));
    const r2 = await sendImage(ck, bad);
    expect(await r2.json()).toEqual({ error: "bad_file" });
    const small = new FormData();
    small.append("file", new File([testJpeg(100, 100)], "x.jpg", { type: "image/jpeg" }));
    expect(await (await sendImage(ck, small)).json()).toEqual({ error: "bad_size" });
    expect(fake.media).toHaveLength(1);
  });
});

describe("sample-data mode", () => {
  it("works end to end with made-up events on localhost", async () => {
    const mockEnv = makeEnv({ DEV_MOCK: "1" });
    const LOCAL = "http://localhost:5173";
    const ck = cookieFrom(await call(mockEnv, `${LOCAL}/auth/login`));
    const d = await (await call(mockEnv, `${LOCAL}/api/website-events`, { cookie: ck })).json<WebsiteEventsData>();
    expect(d.mode).toBe("test");
    expect(d.lists.upcoming.map((x) => x.title)).toEqual(["Sample Beach Clean-Up", "Sample Food Pantry", "Sample Benefit Dinner"]);
    const res = await call(mockEnv, `${LOCAL}/api/website-events/move`, {
      cookie: ck, method: "POST", write: true, body: JSON.stringify({ version: d.version, id: d.lists.upcoming[0].id, to: "past" }),
    });
    expect((await res.json<WebsiteEventsData>()).lists.past.map((x) => x.title)).toContain("Sample Beach Clean-Up");
  });
});
