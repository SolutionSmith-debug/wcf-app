// After the course: the Certificate of Recognition, the printed binder, and how later check-ins compare with the start.
//
// Member side (routes in member.ts, data from WCF_MemberPostClass as the member service user):
//   GET  /api/member/certificate      their certificate once WCF has issued it, and where their binder stands
//   GET  /api/member/certificate.pdf  the certificate itself, built here (certificate-pdf.ts)
//   GET  /api/member/progress         each later check-in against the start: areas that improved, or a supportive line
//   POST /api/member/binder-address   confirm or correct the mailing address for the binder (their own form fields only)
// Staff side (/api/after-course/*, data from WCF_AppPostClass as the signed-in staff user, so their own access applies):
//   GET  /binders            address needed / ready to mail / mailed in the last 30 days
//   POST /binders/:id        {status: "Mailed" | "Ready to Mail"}: mark one mailed, or undo that
//   GET  /person/:id         one person's certificate, binder and comparison results (category only)
//
// Never a score, a decline or an area that moved the wrong way on the member side (Seth, Dec 7 2026).

import { Hono } from "hono";
import { useMock } from "./data";
import { handleSfError, jsonObject, requireAppWrite, requireSession, validId } from "./guard";
import { CHECKIN_LABEL, mustBeFor, ownRecord, servicePost } from "./member-data";
import { apex, SalesforceError } from "./salesforce";
import { audit } from "./session";
import type {
  AfterCourseData, BinderAddress, BinderRow, BindersData, BinderStaffStatus, ComparisonResult, Env, MemberCertificate,
  MemberProgress, Vars,
} from "./types";
import { US_STATES } from "../src/lib/us-states";

const YMD = /^\d{4}-\d{2}-\d{2}$/;
const ymd = (x: unknown): string | null => (typeof x === "string" && YMD.test(x) ? x : null);
const obj = (x: unknown): Record<string, unknown> => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : {});
const list = (x: unknown): Record<string, unknown>[] => (Array.isArray(x) ? x.filter((i) => i && typeof i === "object" && !Array.isArray(i)) : []);
/** Printable text on one line: no control characters, spaces collapsed. */
const line = (x: unknown, max: number): string => (typeof x === "string" ? x.replace(/[\u0000-\u001F\u007F]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "");

// ── the binder address ───────────────────────────────────────────────────────

/** The same list as Salesforce's WCF_AddressEndpoint and WCF_MemberPostClass: states, DC, territories, military mail. */
export const STATES = ("AL,AK,AZ,AR,CA,CO,CT,DE,DC,FL,GA,HI,ID,IL,IN,IA,KS,KY,LA,ME,MD,MA,MI,MN,MS,MO,MT,NE,NV,NH,NJ,NM,NY,NC,ND,OH,"
  + "OK,OR,PA,RI,SC,SD,TN,TX,UT,VT,VA,WA,WV,WI,WY,PR,GU,VI,AS,MP,AA,AE,AP").split(",");
const ADDRESS_KEYS = ["street", "street2", "city", "region", "postal"] as const;
export const ADDRESS_MAX = 120;
/** A Contact's city holds 40 characters in Salesforce, which refuses a longer one. */
export const CITY_MAX = 40;

/**
 * The member's own form fields and nothing else: a request that names a contact, or anything else, is refused.
 * The same checks Salesforce makes, so a problem is answered here in plain words.
 */
export function cleanAddress(b: Record<string, unknown> | null): { address: BinderAddress } | { error: string } {
  if (!b || Object.keys(b).some((k) => !(ADDRESS_KEYS as readonly string[]).includes(k))) return { error: "bad_request" };
  if (ADDRESS_KEYS.some((k) => b[k] !== undefined && typeof b[k] !== "string")) return { error: "bad_request" };
  const raw = (k: (typeof ADDRESS_KEYS)[number]) => (typeof b[k] === "string" ? (b[k] as string) : "");
  if (ADDRESS_KEYS.some((k) => raw(k).length > 1000)) return { error: "address_long" };
  const a: BinderAddress = {
    street: line(raw("street"), 1000), street2: line(raw("street2"), 1000), city: line(raw("city"), 1000),
    region: line(raw("region"), 1000).toUpperCase(), postal: line(raw("postal"), 1000),
  };
  if (!a.street || !a.city || !a.region || !a.postal) return { error: "address_missing" };
  if (Object.values(a).some((v) => v.length > ADDRESS_MAX)) return { error: "address_long" };
  if (a.city.length > CITY_MAX) return { error: "city_long" };
  if (!STATES.includes(a.region)) return { error: "bad_state" };
  if (!/^\d{5}(-\d{4})?$/.test(a.postal)) return { error: "bad_zip" };
  return { address: a };
}

// ── member: shaping Salesforce's answers ─────────────────────────────────────

const BINDER_STATES = ["needed", "ready", "mailed"] as const;

/**
 * The state on their record as its code, whether the record says "FL", "fl" or "Florida". Anything else is left empty for the
 * member to choose. Never the first two letters of a longer word: "Virginia" came out as VI (the Virgin Islands) and
 * "New York" as NE, ready to be saved to their record and written on the binder.
 */
function stateOnRecord(x: unknown): string {
  const s = line(x, ADDRESS_MAX).toUpperCase();
  const code = STATES.includes(s) ? s : US_STATES.find(([, name]) => name.toUpperCase() === s)?.[0];
  return code && STATES.includes(code) ? code : "";
}

/** Field by field: their name for the certificate, their class name, dates, and their own address while it can still change. */
export function shapeCertificate(raw: Record<string, unknown>): MemberCertificate {
  const c = obj(raw.certificate);
  const name = line(c.name, 120), cohort = line(c.cohort, 80);
  if (!name || !cohort) return { certificate: null, binder: null };
  const b = obj(raw.binder);
  const status = BINDER_STATES.find((s) => s === b.status);
  let binder: MemberCertificate["binder"] = null;
  if (status) {
    const a = obj(b.address);
    binder = {
      status,
      mailedOn: status === "mailed" ? ymd(b.mailedOn) : null,
      address: status === "mailed" ? null : {
        street: line(a.street, ADDRESS_MAX), street2: line(a.street2, ADDRESS_MAX), city: line(a.city, ADDRESS_MAX),
        region: stateOnRecord(a.region), postal: /^\d{5}(-\d{4})?$/.test(line(a.postal, ADDRESS_MAX)) ? line(a.postal, ADDRESS_MAX) : "",
      },
    };
  }
  return { certificate: { name, cohort, completedOn: ymd(c.completedOn), issuedOn: ymd(c.issuedOn) }, binder };
}

/** The eight plain area names the results letters use (WCF_BaselineComparison.MEASURES). Nothing else is shown. */
export const AREAS = [
  "PTSD Symptoms", "Well-Being", "Resilience", "Emotional Regulation", "Coping Stability", "Recognized Support",
  "Socialization Apprehension", "Social Regulation",
];
const PROGRESS = ["improved", "steady", "support"] as const;

export function shapeProgress(raw: Record<string, unknown>): MemberProgress {
  const items = list(raw.items).flatMap((i) => {
    const label = typeof i.wave === "string" ? CHECKIN_LABEL[i.wave] : undefined;
    const result = PROGRESS.find((r) => r === i.result);
    if (!label || !result) return [];
    const improved = result === "improved" && Array.isArray(i.improved) ? AREAS.filter((a) => (i.improved as unknown[]).includes(a)) : [];
    // "Improved" with no area it can name reads as nothing at all, so it says "holding steady" instead.
    if (result === "improved" && improved.length === 0) return [{ label, on: ymd(i.on), result: "steady" as const, improved: [], othersSteady: false }];
    return [{ label, on: ymd(i.on), result, improved, othersSteady: result === "improved" && i.othersSteady === true }];
  }).slice(0, 12);
  return { items };
}

// ── member: sample data (localhost only) ─────────────────────────────────────

/** Sample binders, so the address form can be tried. One per sample member, kept while the dev server runs. */
const sampleBinders = new Map<string, { status: "needed" | "ready" | "mailed"; address: BinderAddress }>();
function mockCertificate(contactId: string): Record<string, unknown> {
  // The second sample member hasn't finished a class.
  if (contactId.endsWith("2")) return { contactId, certificate: null, binder: null };
  const b = sampleBinders.get(contactId) ?? { status: "needed", address: { street: "100 Sample Ln", street2: "", city: "Jupiter", region: "FL", postal: "33458" } };
  return {
    contactId,
    certificate: { name: "Sample Member", cohort: "Sample Cohort (October)", completedOn: "2026-11-30", issuedOn: "2026-12-01" },
    binder: { status: b.status, mailedOn: b.status === "mailed" ? "2026-12-10" : null, address: b.address },
  };
}
function mockProgress(contactId: string): Record<string, unknown> {
  if (contactId.endsWith("2")) return { contactId, items: [] };
  return {
    contactId,
    items: [
      { wave: "30-Day", on: "2026-12-30", result: "improved", improved: ["PTSD Symptoms", "Well-Being"], othersSteady: true },
      { wave: "Course Completion", on: "2026-11-30", result: "steady", improved: [], othersSteady: false },
    ],
  };
}

// ── member: the reads and the one write ──────────────────────────────────────

export async function memberCertificate(env: Env, contactId: string, mock: boolean): Promise<MemberCertificate> {
  return shapeCertificate(mock ? mockCertificate(contactId) : await ownRecord(env, "/postclass/certificate", contactId));
}

/**
 * "Since you started" waits for a clinical reviewer to sign off on how check-ins are compared (A.J., question 14), so it is off
 * unless MEMBER_PROGRESS is "1". Off reads as nothing to compare, and Salesforce isn't asked.
 */
export async function memberProgress(env: Env, contactId: string, mock: boolean): Promise<MemberProgress> {
  if (!mock && env.MEMBER_PROGRESS !== "1") return { items: [] };
  return shapeProgress(mock ? mockProgress(contactId) : await ownRecord(env, "/postclass/progress", contactId));
}

/**
 * Save the binder address for the signed-in member. "no_binder" when there is no binder waiting for an address
 * (not issued, not needed, or already mailed). The contact comes from the session, never from the request.
 */
export async function saveBinderAddress(env: Env, contactId: string, a: BinderAddress, mock: boolean): Promise<MemberCertificate | "no_binder"> {
  const current = await memberCertificate(env, contactId, mock);
  if (!current.binder || current.binder.status === "mailed") return "no_binder";
  if (mock) {
    sampleBinders.set(contactId, { status: "ready", address: a });
    return memberCertificate(env, contactId, mock);
  }
  return shapeCertificate(mustBeFor(await servicePost(env, "/postclass/binder-address", { contact: contactId, ...a }), contactId));
}

// ── staff: /api/after-course ─────────────────────────────────────────────────

const STAFF_BINDER = ["Address Needed", "Ready to Mail", "Mailed", "Not Needed"] as const;
const RESULTS = ["Improved", "Holding steady", "Reach out"] as const;
const SF_ID = /^[a-zA-Z0-9]{15}([a-zA-Z0-9]{3})?$/;
const SAMPLE_ID = /^(003|a0X)SAMPLE[0-9]{7}$/;
const idOf = (x: unknown): string | null => (typeof x === "string" && (SF_ID.test(x) || SAMPLE_ID.test(x)) ? x : null);
const days = (x: unknown): number | null => (typeof x === "number" && Number.isInteger(x) && x >= 0 && x < 100_000 ? x : null);

function binderRows(x: unknown, kind: "needed" | "ready" | "mailed"): BinderRow[] {
  return list(x).flatMap((r) => {
    const enrollmentId = idOf(r.enrollmentId), personId = idOf(r.personId);
    if (!enrollmentId || !personId) return [];
    return [{
      enrollmentId, personId, name: line(r.name, 120) || "Unknown person", cohort: line(r.cohort, 80) || null, certificateOn: ymd(r.certificateOn),
      days: kind === "needed" ? days(r.days) : null,
      address: kind === "ready" && Array.isArray(r.address) ? r.address.map((l) => line(l, ADDRESS_MAX)).filter(Boolean).slice(0, 4) : [],
      confirmedOn: kind === "ready" ? ymd(r.confirmedOn) : null,
      mailedOn: kind === "mailed" ? ymd(r.mailedOn) : null,
    }];
  }).slice(0, 500);
}

export function cleanBinders(x: unknown): BindersData {
  const o = obj(x);
  return {
    asOf: line(o.asOf, 40), available: o.available === true, mailedDays: days(o.mailedDays) ?? 30,
    needed: binderRows(o.needed, "needed"), ready: binderRows(o.ready, "ready"), mailed: binderRows(o.mailed, "mailed"),
  };
}

export function cleanAfterCourse(x: unknown): AfterCourseData {
  const o = obj(x), cert = obj(o.certificate), cmp = obj(o.comparisons), v = obj(cert.value);
  const enrollmentId = idOf(v.enrollmentId);
  const rows = list(cmp.rows).flatMap((r) => {
    const label = typeof r.wave === "string" ? CHECKIN_LABEL[r.wave] : undefined;
    const result = RESULTS.find((s) => s === r.result);
    return label && result ? [{ label, on: ymd(r.on), result: result as ComparisonResult, emailedOn: ymd(r.emailedOn) }] : [];
  }).slice(0, 12);
  return {
    asOf: line(o.asOf, 40),
    certificate: {
      available: cert.available === true,
      value: cert.available === true && enrollmentId ? {
        enrollmentId, cohort: line(v.cohort, 80) || null, certificateOn: ymd(v.certificateOn),
        binder: (STAFF_BINDER.find((s) => s === v.binder) ?? null) as BinderStaffStatus | null, mailedOn: ymd(v.mailedOn),
      } : null,
    },
    comparisons: { available: cmp.available === true, rows },
  };
}

// Sample data for staff (localhost only): three binders, one in each list.
type SampleBinder = { id: string; personId: string; name: string; status: BinderStaffStatus; mailedOn: string | null };
const sampleStaffBinders: SampleBinder[] = [
  { id: "a0XSAMPLE0000101", personId: "003SAMPLE0000001", name: "Sample Member", status: "Address Needed", mailedOn: null },
  { id: "a0XSAMPLE0000102", personId: "003SAMPLE0000002", name: "Dana Sample", status: "Ready to Mail", mailedOn: null },
  { id: "a0XSAMPLE0000103", personId: "003SAMPLE0000003", name: "Riley Sample", status: "Mailed", mailedOn: "2026-12-15" },
];
function mockBinders(): BindersData {
  const row = (b: SampleBinder) => ({ enrollmentId: b.id, personId: b.personId, name: b.name, cohort: "Sample Cohort (October)", certificateOn: "2026-12-01" });
  return cleanBinders({
    asOf: new Date().toISOString(), available: true, mailedDays: 30,
    needed: sampleStaffBinders.filter((b) => b.status === "Address Needed").map((b) => ({ ...row(b), days: 20 })),
    ready: sampleStaffBinders.filter((b) => b.status === "Ready to Mail").map((b) => ({ ...row(b), address: ["100 Sample Ln", "Jupiter, FL 33458"], confirmedOn: "2026-12-12" })),
    mailed: sampleStaffBinders.filter((b) => b.status === "Mailed").map((b) => ({ ...row(b), mailedOn: b.mailedOn })),
  });
}
function mockMark(id: string, status: "Mailed" | "Ready to Mail"): BindersData | "not_found" | "bad_state" {
  const b = sampleStaffBinders.find((x) => x.id === id);
  if (!b) return "not_found";
  if (b.status !== status) {
    if ((status === "Mailed" && b.status !== "Ready to Mail") || (status === "Ready to Mail" && b.status !== "Mailed")) return "bad_state";
    b.status = status;
    b.mailedOn = status === "Mailed" ? new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" }) : null;
  }
  return mockBinders();
}
function mockAfterCourse(id: string): AfterCourseData {
  const b = sampleStaffBinders.find((x) => x.personId === id);
  return cleanAfterCourse({
    asOf: new Date().toISOString(),
    certificate: { available: true, value: b ? { enrollmentId: b.id, cohort: "Sample Cohort (October)", certificateOn: "2026-12-01", binder: b.status, mailedOn: b.mailedOn } : null },
    comparisons: { available: true, rows: b ? [
      { wave: "30-Day", on: "2026-12-30", result: "Improved", emailedOn: "2026-12-30" },
      { wave: "Course Completion", on: "2026-11-30", result: "Holding steady", emailedOn: "2026-11-30" },
    ] : [] },
  });
}

export const afterCourse = new Hono<{ Bindings: Env; Variables: Vars }>();
afterCourse.use("*", requireSession);

afterCourse.get("/binders", async (c) => {
  if (useMock(c.env, c.req.url)) return c.json(mockBinders());
  try {
    return c.json(cleanBinders(await apex<unknown>(c.env, c.get("session"), "GET", "/postclass/binders")));
  } catch (e) {
    return handleSfError(c, e);
  }
});

/** Mark a binder mailed, or undo that. Salesforce checks this user may edit the enrollment and that the step is allowed. */
afterCourse.post("/binders/:id", requireAppWrite, async (c) => {
  const id = c.req.param("id");
  if (!validId(c, id)) return c.json({ error: "bad_request" }, 400);
  const b = await jsonObject(c);
  const status = b?.status;
  if (!b || Object.keys(b).length !== 1 || (status !== "Mailed" && status !== "Ready to Mail")) return c.json({ error: "bad_request" }, 400);
  const s = c.get("session");
  const action = status === "Mailed" ? "binder.mailed" : "binder.undo";
  if (useMock(c.env, c.req.url)) {
    const r = mockMark(id, status);
    if (r === "not_found") return c.json({ error: "not_found" }, 404);
    if (r === "bad_state") return c.json({ error: "bad_state" }, 409);
    await audit(c.env, { sfUserId: s.sfUserId, actorName: s.displayName, action, recordId: id, outcome: "ok" });
    return c.json(r);
  }
  try {
    const data = cleanBinders(await apex<unknown>(c.env, s, "POST", "/postclass/binder", undefined, { id, status }));
    await audit(c.env, { sfUserId: s.sfUserId, actorName: s.displayName, action, recordId: id, outcome: "ok" });
    return c.json(data);
  } catch (e) {
    await audit(c.env, { sfUserId: s.sfUserId, actorName: s.displayName, action, recordId: id, outcome: "error", detail: e instanceof SalesforceError ? e.code : "error" });
    // Salesforce answers 409 when the binder isn't in a state this step can follow (someone else just changed it).
    if (e instanceof SalesforceError && e.code === "upstream" && e.message.endsWith("409")) return c.json({ error: "bad_state" }, 409);
    return handleSfError(c, e);
  }
});

afterCourse.get("/person/:id", async (c) => {
  const id = c.req.param("id");
  if (!validId(c, id)) return c.json({ error: "bad_request" }, 400);
  if (useMock(c.env, c.req.url)) return c.json(mockAfterCourse(id));
  try {
    return c.json(cleanAfterCourse(await apex<unknown>(c.env, c.get("session"), "GET", "/postclass/person", { id })));
  } catch (e) {
    return handleSfError(c, e);
  }
});
