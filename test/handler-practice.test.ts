// Dog handlers' practice log, and dog record reminders (next due dates, the daily reminder email).
// (Asking for someone else's things is covered in member-isolation.test.ts.)
import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeEnv } from "./helpers";
import { APP, Browser, CONTACT_A, CONTACT_B, mails } from "./member-helpers";
import { CONTACT_C, DOG_A, PDF, SF, SKILLS, fake, member, receiptFields, resetFake, salesforce, sendForm, today, JPEG, placeToken } from "./handler-fake";
import worker from "../worker/index";
import { dueRemindersDaily } from "../worker/reminders";
import { addYears, daysBetween, dueReminders, dueWhat, type DueRecord } from "../src/lib/handler";
import { SKILLS_MAX, commandSlug, hasLevel, minutesText, pickedProblem, practiceWeeks, topSkills, weekStart, type PracticeLog, earlierNotes, missingProblem, type PracticeSession } from "../src/lib/practice";
import { cleanCommands } from "../worker/handler-data";
import { cleanStaffPractice } from "../worker/handler-staff";

const e = makeEnv({ DEV_MOCK: "0", APP_ORIGIN: APP, SF_MEMBER_URL: SF, SF_MEMBER_CLIENT_ID: "svc-id", SF_MEMBER_CLIENT_SECRET: "svc-secret" });

const plus = (n: number, from = today()) => new Date(Date.parse(`${from}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

async function dogRef(b: Browser): Promise<string> {
  const h = await (await b.go("/api/member/handler")).json<{ dogs: { ref: string }[] }>();
  return h.dogs[0].ref;
}
const record = (dog: string, over: Record<string, string> = {}) => ({ kind: "document", dog, category: "Vaccination record", date: plus(-345), note: "", ...over });

beforeEach(async () => {
  for (const t of ["members", "member_sessions", "member_devices", "member_codes", "member_invites", "throttle", "app_state", "audit_log", "outbox"]) await env.DB.exec(`DELETE FROM ${t}`);
  resetFake();
});
afterEach(() => vi.restoreAllMocks());

describe("next due date on a dog record", () => {
  it("is saved with the record and shown back", async () => {
    const seen = salesforce();
    const a = await member(e, CONTACT_A, "ann@example.org");
    const r = await sendForm(e, a, record(await dogRef(a), { due: plus(20), dueFor: "Rabies shot" }), PDF, "rabies.pdf");
    expect(r.status).toBe(200);
    const { upload } = await r.json<{ upload: Record<string, unknown> }>();
    expect(upload).toMatchObject({ kind: "document", dueOn: plus(20), dueFor: "Rabies shot" });
    const q = new URL(seen.find((s) => s.url.includes("/wcfmemberhandler/v1/upload"))!.url).searchParams;
    expect([q.get("contact"), q.get("due"), q.get("dueFor")]).toEqual([CONTACT_A, plus(20), "Rabies shot"]);
  });

  it("checks it: a real day after the record's date, within 10 years; never on a receipt", async () => {
    salesforce();
    const a = await member(e, CONTACT_A, "ann@example.org");
    const dog = await dogRef(a);
    const bad: Record<string, string>[] = [
      { due: "2027-02-30" }, { due: "soon" }, { due: plus(-345) }, { due: plus(-400) }, { due: plus(1, addYears(today(), 10)) },
      { due: plus(30), dueFor: "x".repeat(81) },
    ];
    for (const over of bad) expect((await sendForm(e, a, record(dog, over), PDF, "r.pdf")).status, JSON.stringify(over)).toBe(400);
    expect((await sendForm(e, a, receiptFields(dog, { due: plus(30) }), JPEG)).status).toBe(400);
    expect((await sendForm(e, a, receiptFields(dog, { dueFor: "Rabies" }), JPEG)).status).toBe(400);
    expect(fake.uploads).toHaveLength(0);
    // Blank is fine: most records aren't renewed.
    expect((await sendForm(e, a, record(dog, { due: "", dueFor: "" }), PDF, "r.pdf")).status).toBe(200);
    expect(fake.uploads[0]).toMatchObject({ dueOn: null, dueFor: null });
  });

  it("can be added, changed or cleared later", async () => {
    salesforce();
    const a = await member(e, CONTACT_A, "ann@example.org");
    await sendForm(e, a, record(await dogRef(a)), PDF, "r.pdf");
    const { uploads } = await (await a.go("/api/member/handler/uploads")).json<{ uploads: { ref: string }[] }>();
    const amend = (over: Record<string, unknown>) => a.post(`/api/member/handler/uploads/${uploads[0].ref}/amend`, { kind: "document", category: "Vaccination record", date: plus(-345), note: "", ...over });
    expect((await amend({ due: plus(20), dueFor: "Rabies" })).status).toBe(200);
    expect(fake.uploads[0]).toMatchObject({ dueOn: plus(20), dueFor: "Rabies" });
    expect((await amend({ due: plus(-400) })).status).toBe(400);
    expect((await amend({ due: "", dueFor: "" })).status).toBe(200);
    expect(fake.uploads[0]).toMatchObject({ dueOn: null, dueFor: null });
  });
});

describe("reminders on My dog and My steps", () => {
  it("shows a record due within 30 days, and a newer record of the same kind ends it", async () => {
    salesforce();
    const a = await member(e, CONTACT_A, "ann@example.org");
    const dog = await dogRef(a);
    await sendForm(e, a, record(dog, { due: plus(20), dueFor: "Rabies shot" }), PDF, "r.pdf");
    await sendForm(e, a, record(dog, { category: "License or registration", date: plus(-10), due: plus(355) }), PDF, "l.pdf");
    let h = await (await a.go("/api/member/handler")).json<{ reminders: unknown[] }>();
    expect(h.reminders).toEqual([{ dog: "Ranger", what: "Rabies shot", category: "Vaccination record", dueFor: "Rabies shot", dueOn: plus(20), days: 20 }]);
    expect(JSON.stringify(h)).not.toMatch(/leak|a0X(WK|SA)|003WK/);
    // The new rabies record, due in three years.
    await sendForm(e, a, record(dog, { date: today(), due: addYears(today(), 3), dueFor: "Rabies shot" }), PDF, "r2.pdf");
    h = await (await a.go("/api/member/handler")).json<{ reminders: unknown[] }>();
    expect(h.reminders).toEqual([]);
  });

  it("a member who isn't a handler gets no reminders key at all", async () => {
    salesforce();
    const c = await member(e, CONTACT_C, "cy@example.org");
    expect(await (await c.go("/api/member/handler")).json()).toEqual({ handler: false, dogs: [] });
  });
});

describe("reminder rules", () => {
  const rec = (o: Partial<DueRecord>): DueRecord => ({ dogKey: "d1", category: "Vaccination", date: "2025-12-01", dueOn: null, dueFor: null, sentAt: "2025-12-02T00:00:00.000Z", ...o });
  const TODAY = "2026-12-22";
  it("within 30 days or past due; soonest first", () => {
    const r = dueReminders([
      rec({ dueOn: "2027-01-21", dueFor: "Rabies" }),
      rec({ category: "License", dueOn: "2026-12-20" }),
      rec({ category: "Prescription", dueOn: "2027-01-22" }),
    ], TODAY);
    expect(r.map((x) => [x.category, x.days])).toEqual([["License", -2], ["Vaccination", 30]]);
    expect(dueWhat(r[0])).toBe("License");
    expect(dueWhat(r[1])).toBe("Rabies");
  });
  it("the newest record of the same kind for the same dog decides; other dogs and other shots are separate", () => {
    const r = dueReminders([
      rec({ dueOn: "2026-12-30", dueFor: "Rabies", date: "2025-12-30" }),
      rec({ dueOn: "2029-12-01", dueFor: "rabies ", date: "2026-12-01" }),
      rec({ dueOn: "2026-12-30", dueFor: "Distemper", date: "2025-12-30" }),
      rec({ dogKey: "d2", dueOn: "2026-12-30", dueFor: "Rabies", date: "2025-12-30" }),
      // A newer record with no due date still replaces the older one.
      rec({ category: "License", dueOn: "2026-12-25", date: "2025-12-25" }),
      rec({ category: "License", dueOn: null, date: "2026-12-21" }),
    ], TODAY);
    expect(r.map((x) => [x.dogKey, dueWhat(x)])).toEqual([["d1", "Distemper"], ["d2", "Rabies"]]);
  });
  it("dates", () => {
    expect(addYears("2024-02-29", 1)).toBe("2025-02-28");
    expect(addYears("2026-12-22", 3)).toBe("2029-12-22");
    expect(daysBetween("2026-12-22", "2027-01-21")).toBe(30);
    expect(daysBetween("2026-03-07", "2026-03-09")).toBe(2); // across the clock change
  });
});

describe("practice log", () => {
  it("says how many skills fit in one practice, instead of letting the save be refused", () => {
    const picks = (n: number) => Array.from({ length: n }, (_, i) => `Skill ${i}`);
    expect(pickedProblem([])).toMatch(/at least one skill/);
    expect(pickedProblem(picks(SKILLS_MAX))).toBeNull();
    expect(pickedProblem(picks(SKILLS_MAX + 2))).toMatch(/up to 12 skills, and you picked 14\. Untick 2,/);
  });

  it("needs the place and a note, and says which one is missing", () => {
    expect(missingProblem({ place: false, note: "Good focus", dog: "Ranger" })).toMatch(/where you trained/);
    expect(missingProblem({ place: true, note: " \n", dog: "Ranger" })).toBe("Write a note about how Ranger did.");
    expect(missingProblem({ place: true, note: "Good focus", dog: "Ranger" })).toBeNull();
  });

  it("shows the last notes about the skills picked, for that dog, each practice once", () => {
    const s = (ref: string, skills: string[], note: string | null, dog = "Ranger"): PracticeSession => ({ ref, dog, date: "2026-12-20", minutes: 10, skills, note, where: null, loggedAt: "", canRemove: false });
    const list = [s("1", ["Sit", "Heel"], "a"), s("2", ["Sit"], null), s("3", ["Sit"], "b", "Scout"), s("4", ["Sit"], "c"), s("5", ["Sit"], "d"), s("6", ["Heel", "Sit"], "e"), s("7", ["Heel"], "f")];
    const got = (picked: string[]) => earlierNotes(list, "Ranger", picked).map((x) => [x.session.ref, x.about.join()]);
    expect(got([])).toEqual([]);
    expect(got(["Sit"])).toEqual([["1", "Sit"], ["4", "Sit"]]);
    expect(got(["Sit", "Heel"])).toEqual([["1", "Sit,Heel"], ["4", "Sit"], ["6", "Heel,Sit"]]);
    expect(got(["Recall"])).toEqual([]);
  });

  it("logs a session for the session's Contact and their dog, and lists it back without ids", async () => {
    const seen = salesforce();
    const a = await member(e, CONTACT_A, "ann@example.org");
    const dog = await dogRef(a);
    const r = await a.post("/api/member/handler/practice", { dog, date: today(), minutes: 25, skills: ["Sit", "Recall"], note: "Good focus", where: await placeToken(a, today()) });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const s = r.body.session as Record<string, unknown>;
    expect(Object.keys(s).sort()).toEqual(["canRemove", "date", "dog", "loggedAt", "minutes", "note", "ref", "skills", "where"]);
    expect(s).toMatchObject({ dog: "Ranger", date: today(), minutes: 25, skills: ["Sit", "Recall"], note: "Good focus", canRemove: true });
    const sent = JSON.parse(seen.find((x) => x.url.endsWith("/wcfmemberhandler/v1/practice") && x.method === "POST")!.body!);
    expect(sent).toEqual({ contact: CONTACT_A, dog: DOG_A, date: today(), minutes: 25, skills: ["Sit", "Recall"], note: "Good focus", where: expect.objectContaining({ time: "00:00", place: "ZIP code 33458", name: null }), saveKey: null });
    const log = await (await a.go("/api/member/handler/practice")).json<{ skills: string[]; sessions: unknown[] }>();
    expect(log.skills).toEqual(SKILLS);
    expect(log.sessions).toHaveLength(1);
    expect(JSON.stringify(log)).not.toMatch(/leak|a0[XY](WK|SA)|003WK/);
    // The audit log says a session was logged, never what was in it.
    const audit = await env.DB.prepare("SELECT action, detail FROM audit_log WHERE action LIKE 'handler.practice%'").all();
    expect(audit.results).toHaveLength(1);
    expect(JSON.stringify(audit.results)).not.toMatch(/Good focus|Recall|25/);
  });

  it("checks every field and takes nothing else", async () => {
    salesforce();
    const a = await member(e, CONTACT_A, "ann@example.org");
    const dog = await dogRef(a);
    const good = { dog, date: today(), minutes: 20, skills: ["Sit"], note: "Good focus", where: await placeToken(a, today()) };
    const bad: Record<string, unknown>[] = [
      { minutes: 0 }, { minutes: 301 }, { minutes: 12.5 }, { minutes: "20" }, { skills: [] }, { skills: "Sit" }, { skills: ["Sit", "Sit"] },
      { skills: [1] }, { skills: ["x".repeat(61)] }, { skills: Array.from({ length: 13 }, (_, i) => `S${i}`) }, { date: plus(1) }, { date: plus(-31) },
      { date: "2026-02-30" }, { note: "x".repeat(501) },
      // The place and a note are always needed.
      { note: "" }, { note: "  " }, { note: undefined }, { where: undefined },
    ];
    for (const over of bad) expect((await a.post("/api/member/handler/practice", { ...good, ...over })).body, JSON.stringify(over)).toEqual({ error: "bad_details" });
    expect((await a.post("/api/member/handler/practice", { ...good, contact: CONTACT_B })).status).toBe(400);
    expect((await a.post("/api/member/handler/practice", { ...good, id: "a0YWK00000PR0001AA" })).status).toBe(400);
    expect((await a.post("/api/member/handler/practice", { ...good, dog: "x".repeat(40) })).status).toBe(400);
    expect((await a.post("/api/member/handler/practice?contact=x", good)).status).toBe(400);
    expect(fake.sessions).toHaveLength(0);
    expect((await a.post("/api/member/handler/practice", { ...good, date: plus(-30), where: await placeToken(a, plus(-30)) })).status).toBe(200);
  });

  it("never slows someone for logging every day: a night away starts the count again", async () => {
    salesforce();
    const a = await member(e, CONTACT_A, "ann@example.org");
    const where = await placeToken(a, today());
    const log = async (dog: string) => (await a.post("/api/member/handler/practice", { dog, date: today(), minutes: 10, skills: ["Sit"], note: "Good focus", where })).status;
    const dog = await dogRef(a);
    await env.DB.exec("DELETE FROM throttle");
    expect(await log(dog)).toBe(200);
    const ago = (h: number) => env.DB.exec(`UPDATE throttle SET tries = 500, updated_at = unixepoch() - ${h * 3600}, next_at = unixepoch() - ${h * 3600} WHERE key NOT LIKE 'day %'`);
    await ago(5);
    expect([await log(dog), await log(dog)]).toEqual([200, 429]);
    await ago(7);
    expect([await log(dog), await log(dog)]).toEqual([200, 200]);
  });

  it("a session can be taken back for 14 days", async () => {
    salesforce();
    const a = await member(e, CONTACT_A, "ann@example.org");
    const dog = await dogRef(a);
    const where = await placeToken(a, today());
    const one = (await a.post("/api/member/handler/practice", { dog, date: today(), minutes: 10, skills: ["Sit"], note: "Good focus", where })).body.session as { ref: string };
    const two = (await a.post("/api/member/handler/practice", { dog, date: today(), minutes: 15, skills: ["Down"], note: "Good focus", where })).body.session as { ref: string };
    expect((await a.post(`/api/member/handler/practice/${one.ref}/remove`)).status).toBe(200);
    expect(fake.sessions.map((s) => s.minutes)).toEqual([15]);
    expect((await a.post(`/api/member/handler/practice/${one.ref}/remove`)).status).toBe(404);
    fake.sessions[0].createdDate = new Date(Date.now() - 15 * 86_400_000).toISOString();
    expect(await a.post(`/api/member/handler/practice/${two.ref}/remove`)).toEqual({ status: 400, body: { error: "too_old" } });
    const log = await (await a.go("/api/member/handler/practice")).json<{ sessions: { canRemove: boolean }[] }>();
    expect(log.sessions.map((s) => s.canRemove)).toEqual([false]);
  });

  it("only handlers: someone without a dog can't log", async () => {
    salesforce();
    const c = await member(e, CONTACT_C, "cy@example.org");
    expect((await c.post("/api/member/handler/practice", { dog: "x", date: today(), minutes: 10, skills: ["Sit"], note: "" })).status).toBe(400);
    expect(fake.sessions).toHaveLength(0);
  });
});

describe("commands on the practice log", () => {
  const logOf = async (b: Browser) => (await b.go("/api/member/handler/practice")).json<PracticeLog>();

  it("the slider saves for one dog and one command, apart from any session", async () => {
    salesforce();
    const a = await member(e, CONTACT_A, "ann@example.org");
    const [dog] = (await logOf(a)).dogs;
    expect(dog).toMatchObject({ name: "Ranger", levels: {} });
    expect(await a.post("/api/member/handler/practice/level", { dog: dog.ref, skill: "Sit", percent: 60 })).toEqual({ status: 200, body: { level: { percent: 60, on: today() } } });
    expect((await a.post("/api/member/handler/practice/level", { dog: dog.ref, skill: "Sit", percent: 100 })).status).toBe(200);
    const log = await logOf(a);
    expect(log.dogs[0].levels).toEqual({ Sit: { percent: 100, on: today() } });
    expect(log.sessions).toEqual([]);
    expect(JSON.stringify(log)).not.toMatch(/leak|a0X(WK|SA)|003WK/);
    const audit = await env.DB.prepare("SELECT action, detail FROM audit_log WHERE action LIKE 'handler.practice%'").all();
    expect(audit.results).toHaveLength(2);
    expect(JSON.stringify(audit.results)).not.toMatch(/Sit|60|100/);
  });

  it("takes a whole number from 0 to 100, a command a dog is asked to do, and nothing else", async () => {
    salesforce();
    const a = await member(e, CONTACT_A, "ann@example.org");
    const good = { dog: await dogRef(a), skill: "Sit", percent: 0 };
    for (const over of [{ percent: 101 }, { percent: -1 }, { percent: 12.5 }, { percent: "50" }, { percent: null }, { skill: "" }, { skill: "Other" }, { skill: "x".repeat(61) }, { skill: 1 }]) {
      expect((await a.post("/api/member/handler/practice/level", { ...good, ...over })).body, JSON.stringify(over)).toEqual({ error: "bad_details" });
    }
    expect((await a.post("/api/member/handler/practice/level", { ...good, contact: CONTACT_B })).body).toEqual({ error: "bad_request" });
    expect((await a.post("/api/member/handler/practice/level", { ...good, skill: "Juggling" })).status).toBe(400);
    expect(fake.levels).toEqual([]);
    expect((await a.post("/api/member/handler/practice/level", good)).status).toBe(200);
  });

  it("holds back a description and a video nobody has approved, except where drafts may be seen", () => {
    const row = { skill: "Sit", module: 4, part: 2, about: "What it means.", videoId: "abcdefghijk", videoTitle: "A video", videoBy: "A trainer", approved: false };
    const video = { id: "abcdefghijk", title: "A video", by: "A trainer" };
    const base = { lesson: false, module: 4, part: 2 };
    expect(cleanCommands([row], ["Sit"], false)).toEqual({ Sit: { ...base, about: null, video: null, draft: false } });
    expect(cleanCommands([row], ["Sit"], true)).toEqual({ Sit: { ...base, about: "What it means.", video, draft: true } });
    expect(cleanCommands([{ ...row, approved: true }], ["Sit"], false)).toEqual({ Sit: { ...base, about: "What it means.", video, draft: false } });
    // Only a YouTube id, and only with its name and who made it.
    for (const bad of [{ videoId: "javascript:1" }, { videoId: "abc" }, { videoTitle: null }, { videoBy: "" }]) {
      expect(cleanCommands([{ ...row, ...bad }], ["Sit"], true).Sit.video).toBeNull();
    }
  });

  it("says which commands have a lesson, and opens one", async () => {
    salesforce();
    fake.commands = [{ skill: "Sit", lesson: true, module: 4, part: 2, note: "leak" }, { skill: "Down", lesson: false, module: 99, part: 1 }, { skill: "Juggling", lesson: true }];
    fake.lessons.Sit = JSON.stringify({ v: 1, steps: [{ slide: 1, title: "Sample", lines: [], notes: [] }] });
    const a = await member(e, CONTACT_A, "ann@example.org");
    expect((await logOf(a)).commands).toEqual({
      Sit: { lesson: true, module: 4, part: 2, about: null, video: null, draft: false },
      Down: { lesson: false, module: null, part: null, about: null, video: null, draft: false },
    });
    const sit = await (await a.go("/api/member/handler/practice/lesson/Sit")).json<{ lesson: { steps: { title: string }[] } }>();
    expect(sit.lesson.steps.map((s) => s.title)).toEqual(["Sample"]);
    expect(await (await a.go("/api/member/handler/practice/lesson/Down")).json()).toEqual({ lesson: null });
  });

  it("every command has an address of its own", () => {
    expect(["Stay or wait", "Loose-leash walking", "Sit"].map(commandSlug)).toEqual(["stay-or-wait", "loose-leash-walking", "sit"]);
    expect(new Set(SKILLS.map(commandSlug)).size).toBe(SKILLS.length);
    expect(["Sit", "Public places", "Other"].map(hasLevel)).toEqual([true, false, false]);
  });

  it("staff see the handler's newest number for each command, highest first", () => {
    const h = "003WK0000000AAAAAA", d = DOG_A, l = (skill: unknown, percent: unknown, on = "2026-12-01") => ({ handlerId: h, dogId: d, skill, percent, on, note: "leak" });
    const { rows } = cleanStaffPractice({
      handlers: [{ handlerId: h, handlerName: "Ann", dogId: d, dogName: "Ranger" }], sessions: [],
      levels: [l("Down", 40), l("Sit", 100), l("Sit", 5, "2026-11-01"), l("Heel", 140), l(null, 5), { ...l("Heel", 10), handlerId: "003WK0000000ZZZZZZ" }],
    }, 4);
    expect(rows[0].levels).toEqual([{ skill: "Sit", percent: 100, on: "2026-12-01" }, { skill: "Down", percent: 40, on: "2026-12-01" }]);
  });
});

describe("practice weeks", () => {
  it("weeks start on Monday", () => {
    expect(weekStart("2026-12-22")).toBe("2026-12-21");
    expect(weekStart("2026-12-21")).toBe("2026-12-21");
    expect(weekStart("2026-12-27")).toBe("2026-12-21");
  });
  it("adds up each week, this week first, with empty weeks as zero", () => {
    const w = practiceWeeks([
      { date: "2026-12-22", minutes: 20 }, { date: "2026-12-21", minutes: 10 }, { date: "2026-12-15", minutes: 30 },
      { date: "2026-12-23", minutes: 99 }, { date: "2026-10-01", minutes: 99 },
    ], "2026-12-22", 3);
    expect(w).toEqual([
      { start: "2026-12-21", minutes: 30, sessions: 2 },
      { start: "2026-12-14", minutes: 30, sessions: 1 },
      { start: "2026-12-07", minutes: 0, sessions: 0 },
    ]);
  });
  it("top skills and minutes", () => {
    expect(topSkills([{ skills: ["Sit", "Down"] }, { skills: ["Down"] }, { skills: ["Heel"] }], 2)).toEqual(["Down", "Sit"]);
    expect([minutesText(0), minutesText(45), minutesText(60), minutesText(125)]).toEqual(["0 min", "45 min", "1 hr", "2 hr 5 min"]);
  });
});

describe("daily reminder email", () => {
  async function handlerWithRecord(due: string, email = "ann@example.org") {
    salesforce();
    const a = await member(e, CONTACT_A, email);
    await sendForm(e, a, record(await dogRef(a), { due, dueFor: "Rabies shot" }), PDF, "r.pdf");
    return a;
  }

  it("emails 30 days before, neutrally, once a day, and logs only that it went", async () => {
    await handlerWithRecord(plus(30));
    fake.emails[CONTACT_A] = "Ann@Example.org";
    expect(await dueRemindersDaily(e)).toEqual({ sent: 1 });
    const out = await mails(e);
    expect(out).toHaveLength(1);
    expect(out[0].to).toBe("ann@example.org");
    expect(out[0].subject).toBe("You have a reminder from WCF");
    expect(out[0].text).toContain(`${APP}/member/signin`);
    expect(out[0].text).not.toMatch(/Ranger|Rabies|dog|service|program|Resiliency|K9/i);
    const audit = await env.DB.prepare("SELECT action, detail FROM audit_log WHERE action = 'handler.reminder'").all();
    expect(audit.results).toEqual([{ action: "handler.reminder", detail: "outbox" }]);
    // A second run the same day sends nothing.
    expect(await dueRemindersDaily(e)).toBeNull();
    expect(await mails(e)).toHaveLength(1);
  });

  // The fake lists only the email days, like Salesforce; on a day-20 record nobody is listed.
  it.each([[7, 1], [-1, 1], [20, 0]])("a record due in %i days: %i email", async (n, sent) => {
    await handlerWithRecord(plus(n));
    fake.emails[CONTACT_A] = "ann@example.org";
    expect(await dueRemindersDaily(e)).toEqual({ sent });
  });


  it("no email when the address in Salesforce isn't the one they sign in with, or a newer record replaced it", async () => {
    const a = await handlerWithRecord(plus(30));
    fake.emails[CONTACT_A] = "someone-else@example.org";
    expect(await dueRemindersDaily(e)).toEqual({ sent: 0 });
    await env.DB.exec("DELETE FROM app_state");
    fake.emails[CONTACT_A] = "ann@example.org";
    await sendForm(e, a, record(await dogRef(a), { date: today(), due: addYears(today(), 1), dueFor: "Rabies shot" }), PDF, "r2.pdf");
    expect(await dueRemindersDaily(e)).toEqual({ sent: 0 });
    expect(await mails(e)).toHaveLength(0);
  });

  it("no account, no email; an answer for the wrong day stops the run and it tries again later", async () => {
    salesforce();
    fake.uploads.push({
      id: "a0XWK00000UP9999AA", contact: CONTACT_B, kind: "Dog document", dogId: "a0XWK0000000DOGBBB", category: "Vaccination record", takenOn: plus(-300), amount: null, vendor: null,
      note: null, fileName: "r.pdf", fileType: "application/pdf", fileSize: 10, storageKey: null, createdDate: new Date().toISOString(), seen: false, file: null,
      autofilled: false, changed: false, dueOn: plus(30), dueFor: null,
    });
    fake.emails[CONTACT_B] = "bo@example.org";
    expect(await dueRemindersDaily(e)).toEqual({ sent: 0 });
    await env.DB.exec("DELETE FROM app_state");
    fake.dueDayLie = plus(1);
    expect(await dueRemindersDaily(e)).toBeNull();
    expect(await env.DB.prepare("SELECT COUNT(*) n FROM app_state WHERE key = 'due_reminders_day'").first<{ n: number }>()).toEqual({ n: 0 });
  });

  it("does nothing without the member service set up", async () => {
    const off = makeEnv({ DEV_MOCK: "0", APP_ORIGIN: APP, SF_MEMBER_URL: "" });
    expect(await dueRemindersDaily(off)).toBeNull();
  });

  // An email goes only on its own day (30 and 7 days before, the day after), so a morning that failed can't wait for tomorrow.
  it("a morning when Salesforce couldn't say who is due is made up for later the same day, once", async () => {
    await handlerWithRecord(plus(30));
    fake.emails[CONTACT_A] = "ann@example.org";
    const run = (cron: string, hourUtc: number) =>
      worker.scheduled({ cron, scheduledTime: Date.parse(`${today()}T${String(hourUtc).padStart(2, "0")}:07:00Z`), noRetry() {} } as ScheduledController, e);
    const reminders = async () => (await mails(e)).filter((m) => m.subject === "You have a reminder from WCF").length;
    // The hourly runs before the morning one leave the reminders alone, so the hour they go out stays the same.
    await run("7 * * * *", 5);
    expect(await reminders()).toBe(0);
    // 09:00 UTC: Salesforce's answer can't be used, as when it is down.
    fake.dueDayLie = plus(1);
    await run("0 9 * * *", 9);
    expect(await reminders()).toBe(0);
    // An hour later it is back.
    fake.dueDayLie = null;
    await run("7 * * * *", 10);
    expect(await reminders()).toBe(1);
    await run("7 * * * *", 11);
    expect(await reminders()).toBe(1);
  });
});
