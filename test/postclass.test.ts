// After the course: the certificate PDF, the address checks, and the staff binder queue and person panel.
import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { call, cookieFrom, makeEnv } from "./helpers";
import { json, outside } from "./member-helpers";
import { certificatePdf, jpegSize, longDate, pdfText, textWidth, toAnsi } from "../worker/certificate-pdf";
import { LOCKUP_JPEG, WATERMARK_JPEG } from "../worker/certificate-images";
import { cleanAddress, cleanAfterCourse, cleanBinders, shapeCertificate, shapeProgress } from "../worker/postclass";

const APP = "https://app.warriorschoice.org";
const LOCAL = "http://localhost:5173";
const ORG = "00DWK000000TEST1AA";
const STAFF = "005WK000000TEST1AA";
const SF = "https://example--sandbox.sandbox.my.salesforce.com";
const ENROLLMENT = "a1PWK0000000AAAAAA";
const PERSON = "003WK0000000AAAAAA";

describe("the certificate PDF", () => {
  const text = (b: Uint8Array) => new TextDecoder("latin1").decode(b);

  it("is one landscape page with the two logos, the title and a language", () => {
    const pdf = text(certificatePdf({ name: "Jordan Sample", cohort: "2026-Cohort 3", completedOn: "2026-12-06" }));
    expect(pdf.startsWith("%PDF-1.4\n%")).toBe(true);
    expect(pdf.trimEnd().endsWith("%%EOF")).toBe(true);
    expect(pdf).toContain("/MediaBox [0 0 792 612]");
    expect(pdf.match(/\/Type \/Page\b/g)).toHaveLength(1);
    expect(pdf.match(/\/Subtype \/Image/g)).toHaveLength(2);
    expect(pdf).toContain("/Lang (en-US)");
    expect(pdf).toContain(`/Title ${pdfText("Certificate of Recognition: Jordan Sample")}`);
    expect(pdfText("Né (x)")).toBe("<FEFF004E00E90020002800780029>");
    // The cross-reference table points at each object.
    const start = Number(/startxref\n(\d+)/.exec(pdf)![1]);
    expect(pdf.slice(start, start + 4)).toBe("xref");
    for (const m of pdf.slice(start).matchAll(/^(\d{10}) 00000 n $/gm)) expect(pdf.slice(Number(m[1])).match(/^\d+ 0 obj/)).not.toBeNull();
  });

  it("writes accented names, escapes nothing into the page and shrinks a long name to fit", () => {
    const hex = (s: string) => [...s].map((c) => c.charCodeAt(0).toString(16).padStart(2, "0")).join("");
    const pdf = text(certificatePdf({ name: "José Núñez (Jr.)", cohort: "Cohort <9>", completedOn: null }));
    expect(pdf).toContain(hex("José Núñez (Jr.)"));
    expect(pdf).not.toContain("(Jr.)");
    expect(textWidth("Maximiliano Bartholomew Núñez-Øvergaard Lukasz", "F2", 34)).toBeGreaterThan(9 * 72);
    expect(longDate("2026-12-06")).toBe("December 6, 2026");
    expect(longDate(null)).toBe("");
  });

  it("never prints a question mark inside a name for a letter or hyphen the certificate's font has no shape for", () => {
    // The bytes the PDF shows, read back as the font's own code page (0x91 is its opening single quote).
    const printed = (name: string) => String.fromCharCode(...toAnsi(name));
    expect(printed("\u0110\u1EB7ng V\u0103n \u0111\u1EE9c")).toBe("Dang Van duc");
    expect(printed("Y\u0131ld\u0131z")).toBe("Yildiz");
    expect(printed("Ka\u02BBiulani")).toBe("Ka\u0091iulani");
    expect(printed("Smith\u2011Jones")).toBe("Smith-Jones");
    expect(printed("Smith\u2010Jones")).toBe("Smith-Jones");
    // What already worked stays as it was.
    expect(printed("Jos\u00E9 N\u00FA\u00F1ez")).toBe("Jos\u00E9 N\u00FA\u00F1ez");
    expect(printed("\u0141ukasz Wa\u0142\u0119sa")).toBe("Lukasz Walesa");
  });

  it("never starts a line of the certificate with the full stop that follows the class name", () => {
    // The body's lines as printed: every piece of 12.5 pt text, grouped by its height on the page, left to right.
    const lines = (cohort: string): string[] => {
      const pdf = text(certificatePdf({ name: "Jordan Sample", cohort, completedOn: "2026-12-06" }));
      const rows = new Map<string, { x: number; s: string }[]>();
      for (const m of pdf.matchAll(/BT \/F[12] 12\.5 Tf [\d.]+ Tc [\d. ]+ rg ([\d.]+) ([\d.]+) Td <([0-9a-f]*)> Tj ET/g)) {
        const s = (m[3].match(/../g) ?? []).map((h) => String.fromCharCode(parseInt(h, 16))).join("");
        rows.set(m[2], [...(rows.get(m[2]) ?? []), { x: Number(m[1]), s }]);
      }
      return [...rows.entries()].sort((a, b) => Number(b[0]) - Number(a[0])).map(([, r]) => r.sort((a, b) => a.x - b.x).map((p) => p.s).join(""));
    };
    // A class name that ends right at the end of the first line: its last word and the full stop move down together.
    expect(lines("Cohort 10 (November)")).toEqual([
      "for completing the Warriors Choice Foundation Resiliency Program with Cohort 10",
      "(November). You showed up, did the work, and stood with the warriors beside you. That",
      "commitment is the foundation everything else is built on.",
    ]);
    // One that fits stays as it was.
    expect(lines("Cohort 4 (January)")).toEqual([
      "for completing the Warriors Choice Foundation Resiliency Program with Cohort 4 (January).",
      "You showed up, did the work, and stood with the warriors beside you. That commitment is the",
      "foundation everything else is built on.",
    ]);
    const months = ["January", "March", "June", "September", "November", "December"];
    for (let k = 1; k <= 30; k++) {
      for (const name of [`Cohort ${k}`, `2027-Cohort ${k}`, ...months.flatMap((m) => [`Cohort ${k} (${m})`, `Cohort ${k} (${m} 2027)`, `Cohort ${k} - ${m} 2027`])]) {
        const got = lines(name);
        expect(got.filter((l) => /^[.,]/.test(l)), name).toEqual([]);
        expect(got.join(" "), name).toBe(`for completing the Warriors Choice Foundation Resiliency Program with ${name}. You showed up, did the work, and stood with the warriors beside you. That commitment is the foundation everything else is built on.`);
      }
    }
  });

  it("uses RGB JPEG logos the PDF can show as they are", () => {
    expect(jpegSize(LOCKUP_JPEG)).toEqual({ width: 573, height: 360, components: 3 });
    expect(jpegSize(WATERMARK_JPEG)).toEqual({ width: 246, height: 240, components: 3 });
  });
});

describe("shaping and checking", () => {
  it("takes a U.S. mailing address and nothing else", () => {
    expect(cleanAddress({ street: " 1  Main\\nSt ", street2: "", city: "Jupiter", region: "fl", postal: "33458-1234" }))
      .toEqual({ address: { street: "1 Main\\nSt", street2: "", city: "Jupiter", region: "FL", postal: "33458-1234" } });
    expect(cleanAddress({ street: "1 Main\nSt", city: "Jupiter", region: "AE", postal: "09001" })).toEqual({ address: { street: "1 Main St", street2: "", city: "Jupiter", region: "AE", postal: "09001" } });
    expect(cleanAddress(null)).toEqual({ error: "bad_request" });
    expect(cleanAddress({ street: "1 Main St", city: "J", region: "FL", postal: "33458", country: "US" })).toEqual({ error: "bad_request" });
  });

  it("never turns a state that is spelled out on the record into a different state on the binder form", () => {
    const certificate = { name: "Ann Example", cohort: "Class A", completedOn: "2026-12-06", issuedOn: "2026-12-07" };
    const region = (state: unknown, postal: unknown = "23220") =>
      shapeCertificate({ certificate, binder: { status: "needed", mailedOn: null, address: { street: "1 Main St", street2: "", city: "Richmond", region: state, postal } } }).binder?.address;
    // The first two letters of these names are another state's code: Virgin Islands, Nebraska, Massachusetts, Arkansas, Michigan.
    expect(["Virginia", "New York", "Maryland", "Arizona", "Minnesota"].map((s) => region(s)?.region)).toEqual(["VA", "NY", "MD", "AZ", "MN"]);
    expect([" fl ", "Florida", "FLORIDA", "ae"].map((s) => region(s)?.region)).toEqual(["FL", "FL", "FL", "AE"]);
    // Anything it can't place is left for the member to choose, and so is a ZIP code that isn't whole.
    expect(["Virginia Beach", "Ontario", "XX", "", null].map((s) => region(s)?.region)).toEqual(["", "", "", "", ""]);
    expect(["23220", "23220-1234", "23220-12345", "2322"].map((z) => region("VA", z)?.postal)).toEqual(["23220", "23220-1234", "", ""]);
  });

  it("calls an improvement with no area it may name 'holding steady', and keeps checks in order", () => {
    expect(shapeProgress({ items: [{ wave: "3-Month", on: "2027-03-01", result: "improved", improved: ["Anger"] }, { wave: "Nope", result: "steady" }] }))
      .toEqual({ items: [{ label: "3-month check-in", on: "2027-03-01", result: "steady", improved: [], othersSteady: false }] });
  });

  it("re-shapes the staff lists field by field", () => {
    const d = cleanBinders({
      asOf: "2026-12-21T22:00:00.000Z", available: true, mailedDays: 30, extra: "x",
      needed: [{ enrollmentId: ENROLLMENT, personId: PERSON, name: "Ann Example", cohort: "Cohort 9", certificateOn: "2026-12-01", days: 20, score: 27 }, { enrollmentId: "bad", personId: PERSON }],
      ready: [{ enrollmentId: ENROLLMENT, personId: PERSON, name: "Ann Example", address: ["1 Ann St", 7, "Jupiter, FL 33458"], confirmedOn: "2026-12-12" }],
      mailed: [{ enrollmentId: ENROLLMENT, personId: PERSON, name: "Ann Example", mailedOn: "2026-12-15", address: ["leak"] }],
    });
    expect(d.needed).toEqual([{ enrollmentId: ENROLLMENT, personId: PERSON, name: "Ann Example", cohort: "Cohort 9", certificateOn: "2026-12-01", days: 20, address: [], confirmedOn: null, mailedOn: null }]);
    expect(d.ready[0].address).toEqual(["1 Ann St", "Jupiter, FL 33458"]);
    expect(d.mailed[0]).toMatchObject({ mailedOn: "2026-12-15", address: [] });
    expect(JSON.stringify(d)).not.toMatch(/extra|score|leak/);
    const p = cleanAfterCourse({ asOf: "x", certificate: { available: true, value: { enrollmentId: ENROLLMENT, binder: "Lost", certificateOn: "2026-12-01" } },
      comparisons: { available: true, rows: [{ wave: "30-Day", on: "2026-12-30", result: "Reach out", emailedOn: null, pcl: 50 }, { wave: "30-Day", result: "Worse" }] } });
    expect(p.certificate.value).toEqual({ enrollmentId: ENROLLMENT, cohort: null, certificateOn: "2026-12-01", binder: null, mailedOn: null });
    expect(p.comparisons.rows).toEqual([{ label: "30-day check-in", on: "2026-12-30", result: "Reach out", emailedOn: null }]);
  });
});

describe("staff: certificate binders and a person's after-course panel", () => {
  const e = makeEnv({ DEV_MOCK: "0", SF_ORG_ID: ORG });
  let posted: unknown[] = [];
  let binderStatus = 200;
  function salesforce() {
    posted = [];
    return outside((u, init) => {
      if (u.href === "https://test.salesforce.com/services/oauth2/token")
        return json({ access_token: "access-1", refresh_token: "refresh-1", instance_url: SF, id: `https://test.salesforce.com/id/${ORG}/${STAFF}` });
      if (u.href.startsWith("https://test.salesforce.com/id/")) return json({ user_id: STAFF, organization_id: ORG, display_name: "Pat Staff", active: true });
      if (u.pathname === "/services/apexrest/wcfapp/v1/postclass/binders") return json({ asOf: "2026-12-21T22:00:00.000Z", available: true, mailedDays: 30, needed: [], ready: [], mailed: [] });
      if (u.pathname === "/services/apexrest/wcfapp/v1/postclass/binder") {
        posted.push(JSON.parse(String(init?.body)));
        return binderStatus === 200 ? json({ asOf: "x", available: true, mailedDays: 30, needed: [], ready: [], mailed: [] }) : json({ error: "bad_state" }, binderStatus);
      }
      if (u.pathname === "/services/apexrest/wcfapp/v1/postclass/person")
        return json({ asOf: "x", certificate: { available: true, value: null }, comparisons: { available: false, count: 0, rows: [] }, asked: u.searchParams.get("id") });
      return undefined;
    });
  }
  async function staff(): Promise<string> {
    const login = await call(e, `${APP}/auth/login`);
    const state = new URL(login.headers.get("location")!).searchParams.get("state")!;
    return cookieFrom(await call(e, `${APP}/auth/callback?code=abc&state=${state}`));
  }
  beforeEach(async () => {
    for (const t of ["sessions", "oauth_states", "audit_log"]) await env.DB.exec(`DELETE FROM ${t}`);
    binderStatus = 200;
  });
  afterEach(() => vi.restoreAllMocks());

  it("lists binders, marks one mailed as the signed-in user, and logs it", async () => {
    const seen = salesforce();
    const cookie = await staff();
    expect((await call(e, `${APP}/api/after-course/binders`, { cookie })).status).toBe(200);
    const r = await call(e, `${APP}/api/after-course/binders/${ENROLLMENT}`, { cookie, method: "POST", write: true, body: JSON.stringify({ status: "Mailed" }) });
    expect(r.status).toBe(200);
    expect(posted).toEqual([{ id: ENROLLMENT, status: "Mailed" }]);
    expect(seen.filter((s) => s.url.includes("/postclass/")).every((s) => s.auth === "Bearer access-1")).toBe(true);
    const log = await env.DB.prepare("SELECT action, record_id, outcome FROM audit_log WHERE action LIKE 'binder.%'").all();
    expect(log.results).toEqual([{ action: "binder.mailed", record_id: ENROLLMENT, outcome: "ok" }]);
  });

  it("refuses anything but a status, says so when someone else got there first, and needs staff sign-in", async () => {
    salesforce();
    const cookie = await staff();
    const post = (id: string, body: unknown, write = true) => call(e, `${APP}/api/after-course/binders/${id}`, { cookie, method: "POST", write, body: JSON.stringify(body) });
    for (const body of [{ status: "Lost" }, { status: "Mailed", id: "a1PWK0000000BBBBBB" }, {}, ["Mailed"]]) expect((await post(ENROLLMENT, body)).status).toBe(400);
    expect((await post("not-an-id", { status: "Mailed" })).status).toBe(400);
    expect((await post(ENROLLMENT, { status: "Mailed" }, false)).status).toBe(403);
    expect(posted).toEqual([]);
    binderStatus = 409;
    const r = await post(ENROLLMENT, { status: "Ready to Mail" });
    expect([r.status, await r.json()]).toEqual([409, { error: "bad_state" }]);
    for (const p of ["binders", `person/${PERSON}`]) expect((await call(e, `${APP}/api/after-course/${p}`)).status).toBe(401);
  });

  it("asks Salesforce about the person on the page, as that user", async () => {
    const seen = salesforce();
    const cookie = await staff();
    const r = await call(e, `${APP}/api/after-course/person/${PERSON}`, { cookie });
    expect(await r.json()).toEqual({ asOf: "x", certificate: { available: true, value: null }, comparisons: { available: false, rows: [] } });
    expect(new URL(seen.find((s) => s.url.includes("/postclass/person"))!.url).searchParams.get("id")).toBe(PERSON);
    expect((await call(e, `${APP}/api/after-course/person/x`, { cookie })).status).toBe(400);
  });

  it("works with sample data on localhost: mark mailed, undo, and a step that isn't allowed", async () => {
    const m = makeEnv({ DEV_MOCK: "1" });
    const cookie = cookieFrom(await call(m, `${LOCAL}/auth/login`));
    const list = await (await call(m, `${LOCAL}/api/after-course/binders`, { cookie })).json<{ ready: { enrollmentId: string }[] }>();
    const id = list.ready[0].enrollmentId;
    const mark = (status: string) => call(m, `${LOCAL}/api/after-course/binders/${id}`, { cookie, method: "POST", write: true, body: JSON.stringify({ status }) });
    expect((await (await mark("Mailed")).json<{ mailed: { enrollmentId: string }[] }>()).mailed.map((x) => x.enrollmentId)).toContain(id);
    expect((await mark("Ready to Mail")).status).toBe(200);
    expect((await call(m, `${LOCAL}/api/after-course/binders/a0XSAMPLE0000101`, { cookie, method: "POST", write: true, body: JSON.stringify({ status: "Mailed" }) })).status).toBe(409);
    const p = await (await call(m, `${LOCAL}/api/after-course/person/003SAMPLE0000001`, { cookie })).json<{ comparisons: { rows: unknown[] } }>();
    expect(p.comparisons.rows.length).toBe(2);
  });
});
