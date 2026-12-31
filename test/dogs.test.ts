// The Dogs pages and "Health and travel": how the next heat is worked out, what staff get and may change, and what is refused.
import { env } from "cloudflare:test";
import { afterEach, describe, expect, it, vi } from "vitest";
import { call, cookieFrom, makeEnv } from "./helpers";
import { HANDBOOK, HANDBOOK_TYPES } from "./handler-fake";
import { json, outside } from "./member-helpers";
import { heatFrom } from "../worker/dog-health";
import { shapeDog, shapeDogLabs, shapeDogs } from "../worker/dogs";
import { shapeDogTraining } from "../worker/dog-training";
import type { DogTraining } from "../src/lib/dog-training";
import { USUAL_GAP, dogAge, heatKeys, heatNow, nextHeat, paperKeys, plusDays, type DogList, type DogProfile, type MemberDogHealth } from "../src/lib/dog-health";

const APP = "https://app.warriorschoice.org", LOCAL = "http://localhost:5173";
const ORG = "00DWK000000TEST1AA", STAFF = "005WK000000TEST1AA", SF = "https://example--sandbox.sandbox.my.salesforce.com";
const DOG = "a0XWK0000000DOGAAA", DAD = "a0XWK0000000DADAAA", MOM = "a0XWK0000000MOMAAA", HEAT = "a0XWK00000HEAT1AAA";
const E = () => makeEnv({ DEV_MOCK: "0", SF_ORG_ID: ORG });
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });

describe("when the next heat is expected", () => {
  it("two weeks, then three, either side of the usual gap while only one is marked", () => {
    const n = nextHeat(["2026-01-01"])!;
    expect([n.own, n.gap]).toEqual([false, USUAL_GAP]);
    expect(n.span).toEqual({ day: "2026-08-02", nearFrom: "2026-07-19", nearTo: "2026-08-16", wideFrom: "2026-07-12", wideTo: "2026-08-23" });
    expect(nextHeat([])).toBeNull();
  });

  it("the dog's own average once there are two, whatever order they come in, leaving out a missed one", () => {
    expect(nextHeat(["2026-07-01", "2026-01-02"])).toMatchObject({ own: true, gap: 180, span: { day: "2026-12-28" } });
    // Two years with nothing marked is not her pattern.
    expect(nextHeat(["2024-01-01", "2026-01-01"])).toMatchObject({ own: false, gap: USUAL_GAP });
    expect(nextHeat(["2024-01-01", "2026-01-01", "2026-07-20"])).toMatchObject({ own: true, gap: 200 });
  });

  it("says where a dog is today, and never calls a passed estimate a heat", () => {
    expect(heatNow([], "2026-01-01")).toEqual({ state: "none" });
    expect(heatNow(["2026-01-01"], "2026-01-01")).toMatchObject({ state: "in", dayNumber: 1 });
    expect(heatNow(["2026-01-01"], "2026-01-22")).toMatchObject({ state: "in", dayNumber: 22 });
    expect(heatNow(["2026-01-01"], "2026-01-23").state).toBe("later");
    expect(heatNow(["2026-01-01"], "2026-07-12").state).toBe("soon");
    expect(heatNow(["2026-01-01"], "2026-08-24").state).toBe("past");
  });
});

describe("a dog's age on its page", () => {
  it("turns a year older on the birthday itself, never a day late", () => {
    // Two years with no leap day in them, then five and ten with one and two.
    expect(dogAge("2024-12-24", "2026-12-23")).toBe("23 months old");
    expect(dogAge("2024-12-24", "2026-12-24")).toBe("2 years old");
    expect(dogAge("2021-12-25", "2026-12-24")).toBe("4 years old");
    expect(dogAge("2021-12-25", "2026-12-25")).toBe("5 years old");
    expect(dogAge("2016-12-25", "2026-12-25")).toBe("10 years old");
    // Born on Feb 29, the birthday is Feb 28 in other years, as addYears has it.
    expect(dogAge("2024-02-29", "2027-02-27")).toBe("2 years old");
    expect(dogAge("2024-02-29", "2027-02-28")).toBe("3 years old");
  });

  it("counts months on the calendar while the dog is under two", () => {
    expect(dogAge("2026-12-24", "2026-12-24")).toBe("0 months old");
    expect(dogAge("2026-10-31", "2026-11-30")).toBe("1 month old");
    expect(dogAge("2026-01-15", "2026-12-14")).toBe("10 months old");
    expect(dogAge("2026-01-15", "2026-12-15")).toBe("11 months old");
    // A birth date after today (a typing mistake in Salesforce) is no age at all, not a negative one.
    expect(dogAge("2027-01-15", "2026-12-15")).toBe("0 months old");
  });
});

describe("what someone sends", () => {
  it("a heat: a real day up to today, signs from the list, a short note", () => {
    const ok = { on: "2026-12-01", signs: ["Bleeding"], note: "  two\nlines " };
    expect(heatFrom(ok, "2026-12-24")).toEqual({ on: "2026-12-01", signs: ["Bleeding"], note: "two lines" });
    for (const bad of [{ on: "2026-12-25" }, { on: "2026-02-30" }, { on: "1990-01-01" }, { on: null }, { signs: ["Limping"] }, { signs: "Bleeding" }, { note: "x".repeat(501) }, { note: 5 }])
      expect(heatFrom({ ...ok, ...bad }, "2026-12-24"), JSON.stringify(bad)).toBeNull();
  });
});

const fact = (id: string, name: string, sex: string) => ({ id, name, sex, status: "Retired", breed: null, bornOn: "2020-02-02", ownerPhone: "leak" });
const dog = (over: Record<string, unknown> = {}) => ({
  ...fact(DOG, "Luna", "Female"), photo: true, chip: "985", programId: "D-1", mayChange: true, secret: "leak",
  handlers: [{ personId: "003WK000000TESTAAA", name: "Ann Example", status: "Active", on: "2026-01-01", now: true, email: "leak@example.org" }, { personId: "bad", name: "leak" }],
  heats: [{ id: HEAT, on: "2026-12-01", signs: ["Bleeding", "leak"], note: "n", seen: false, byHandler: "Ann Example", byStaff: false }],
  papers: [{ id: "a0XWK000000PAPERAA", category: "Lab result", takenOn: "2026-11-01", documentId: "069WK00000TEST1AAA", tests: [{ test: "Heartworm", result: "Negative", vet: "leak" }] }],
  dna: { testedOn: "2026-03-10", lab: "Made-up Lab", reportNumber: "R-1", breeds: [{ name: "Belgian Malinois", percent: 100, x: "leak" }], markers: [{ name: "Marker A", result: "Carrier" }, { name: "Marker B", result: "leak" }], inbreeding: 5, father: "Confirmed", mother: "leak", by: "leak" },
  familyDna: { sire: [{ name: "Marker A", result: "Clear" }], dam: null, onFile: [DAD, "leak"] },
  family: {
    litter: { name: "Litter A", bornOn: "2020-02-02" }, sire: { ...fact(DAD, "Duke", "Male"), sire: null, dam: fact(MOM, "Freya", "Female") }, dam: null,
    siblings: [{ ...fact(MOM, "Sage", "Female"), kin: "littermate" }, { ...fact(DAD, "Odd", "Male"), kin: "cousin" }], puppies: [{ ...fact(DAD, "Pip", "Male"), withId: MOM, withName: "Atlas" }], grandpuppies: [],
  },
  ...over,
});

describe("what staff get", () => {
  it("only the known fields, and no heats for a male dog", () => {
    const d = shapeDog(dog(), SF);
    expect(JSON.stringify(d)).not.toContain("leak");
    expect(d.handlers).toHaveLength(1);
    expect(d.heats[0].signs).toEqual(["Bleeding"]);
    expect(d.papers[0].fileUrl).toBe(`${SF}/lightning/r/ContentDocument/069WK00000TEST1AAA/view`);
    expect(d.family.siblings.map((s) => s.name)).toEqual(["Sage"]);
    expect(d.papers[0].tests).toEqual([{ test: "Heartworm", result: "Negative", unit: null, low: null, high: null }]);
    expect(d.dna).toEqual({ testedOn: "2026-03-10", lab: "Made-up Lab", breeds: [{ name: "Belgian Malinois", percent: 100 }], markers: [{ name: "Marker A", result: "Carrier" }], inbreeding: 5, staff: { reportNumber: "R-1", father: "Confirmed", mother: "Not tested" } });
    expect(d.familyDna).toEqual({ sire: [{ name: "Marker A", result: "Clear" }], dam: null, onFile: [DAD] });
    expect(d.family.sire?.dam?.name).toBe("Freya");
    expect(shapeDog(dog({ sex: "Male" }), SF).heats).toEqual([]);
    expect(shapeDogs({ dogs: [{ ...fact(DAD, "Duke", "Male"), heats: [{ on: "2026-01-01" }] }, { id: "bad" }] })).toMatchObject({ mayChange: false, dogs: [{ name: "Duke", heats: [] }] });
  });
});

describe("every lab paper on one list", () => {
  it("keeps the known fields and drops a row without its dog", () => {
    const row = { id: "a0XWK000000PAPERAA", dogId: DOG, dogName: "Luna", handlerName: "Ann Example", handlerEmail: "leak", takenOn: "2026-11-01", tests: [{ test: "ALT", result: "40", unit: "U/L", low: 10, high: 100 }] };
    expect(shapeDogLabs({ rows: [row, { ...row, dogId: "leak" }] }).rows).toEqual([{ id: row.id, dogId: DOG, dogName: "Luna", handlerName: "Ann Example", date: "2026-11-01", lines: row.tests }]);
  });
});

describe("a dog's training record", () => {
  const EVAL = "a0XWK00000EVAL1AAA";
  const raw = (over: Record<string, unknown> = {}) => ({
    dogId: DOG,
    evaluations: [{ id: EVAL, kind: "Temperament", result: "Fail", on: "2026-05-01", score: "leak", notes: "leak", evaluator: "leak" }, { id: "bad", kind: "leak" }],
    courses: [{ id: EVAL, kind: "Task Training", hours: 12.5, notes: "leak" }],
    handlers: [{ personId: "003WK000000TESTAAA", name: "Ann Example", email: "leak", modules: [{ n: 0, title: "Module", passedOn: "2026-02-01", points: "leak" }] }],
    levels: [{ skill: "Sit", percent: 40, on: "2026-05-01", handlerName: "Ann Example" }, { skill: "Heel", percent: 90, on: "2026-05-01" }, { skill: "leak", percent: 101, on: "2026-05-01" }],
    logged: { sessions: 2, minutes: 50, first: "2026-04-01", last: "2026-05-01" },
    sessions: [{ id: EVAL, on: "2026-05-01", minutes: 20, skills: ["Sit"], note: "Calm", handlerName: "Ann Example", lat: "leak" }],
    ...over,
  });

  it("every result, known fields only, and a link to the record", () => {
    const t = shapeDogTraining(raw(), SF);
    expect(JSON.stringify(t)).not.toContain("leak");
    expect(t.evaluations).toEqual([{ id: EVAL, kind: "Temperament", test: null, result: "Fail", conditions: null, on: "2026-05-01", until: null, url: `${SF}/lightning/r/Evaluation__c/${EVAL}/view` }]);
    expect(t.levels.map((l) => l.skill)).toEqual(["Heel", "Sit"]);
    expect(t.logged).toEqual({ sessions: 2, minutes: 50, first: "2026-04-01", last: "2026-05-01" });
  });

  it("a part Salesforce keeps back is null, never an empty list", () => {
    const t = shapeDogTraining(raw({ evaluations: null, courses: [], handlers: undefined }), SF);
    expect([t.evaluations, t.courses, t.handlers]).toEqual([null, [], null]);
  });

  it("the route answers for the dog asked for only", async () => {
    let answer: unknown = raw();
    const ck = await signIn(() => json(answer));
    const res = await call(E(), `${APP}/api/dogs/${DOG}/training`, { cookie: ck });
    expect((await res.json<DogTraining>()).sessions[0].note).toBe("Calm");
    expect(sent).toEqual([{ path: `/training?id=${DOG}`, body: null }]);
    answer = raw({ dogId: DAD });
    expect((await call(E(), `${APP}/api/dogs/${DOG}/training`, { cookie: ck })).status).toBe(502);
    expect((await call(E(), `${APP}/api/dogs/not-an-id/training`, { cookie: ck })).status).toBe(400);
    expect((await call(E(), `${APP}/api/dogs/${DOG}/training`)).status).toBe(401);
  });
});

let sent: { path: string; body: unknown }[] = [];
async function signIn(answer: () => Response) {
  sent = [];
  outside((u, init) => {
    if (u.href === "https://test.salesforce.com/services/oauth2/token")
      return json({ access_token: "access-1", refresh_token: "refresh-1", instance_url: SF, id: `https://test.salesforce.com/id/${ORG}/${STAFF}` });
    if (u.href.startsWith("https://test.salesforce.com/id/")) return json({ user_id: STAFF, organization_id: ORG, display_name: "Pat Staff", active: true });
    if (u.pathname.includes("/wcfappdogs/v1/")) {
      sent.push({ path: u.pathname.split("/v1")[1] + u.search, body: init?.body ? JSON.parse(String(init.body)) : null });
      return answer();
    }
    return json({ error: "unexpected" }, 500);
  });
  const start = await call(E(), `${APP}/auth/login`);
  const state = new URL(start.headers.get("location")!).searchParams.get("state")!;
  return cookieFrom(await call(E(), `${APP}/auth/callback?code=abc&state=${encodeURIComponent(state)}`));
}
const post = (cookie: string, path: string, b: unknown = {}, write = true) => call(E(), `${APP}/api/dogs/${path}`, { cookie, write, method: "POST", body: JSON.stringify(b) });
const logged = async () => (await env.DB.prepare("SELECT action, record_id, outcome, detail FROM audit_log WHERE action LIKE 'dog.%' ORDER BY id").all<Record<string, unknown>>()).results;

afterEach(async () => { vi.restoreAllMocks(); await env.DB.prepare("DELETE FROM audit_log").run(); });

describe("the staff routes", () => {
  it("need a sign-in, and the app's own header to change anything", async () => {
    expect((await call(E(), `${APP}/api/dogs`)).status).toBe(401);
    const ck = await signIn(() => json(dog()));
    expect((await post(ck, `heat/${HEAT}/seen`, {}, false)).status).toBe(403);
    expect(sent).toEqual([]);
  });

  it("answer for the dog asked for, with a photo ref and no other dog's record", async () => {
    let answer: unknown = dog();
    const ck = await signIn(() => json(answer));
    const d = await (await call(E(), `${APP}/api/dogs/${DOG}`, { cookie: ck })).json<DogProfile & { photo?: boolean }>();
    expect([d.id, typeof d.photoRef, d.photo]).toEqual([DOG, "string", undefined]);
    expect(d.earlierNames).toEqual([]);
    expect(shapeDog({ ...dog(), earlierNames: "2026-12-30 Rex\r\n2026-01-02 Old Name\nnot a day" }, SF).earlierNames).toEqual([{ name: "Rex", until: "2026-12-30" }, { name: "Old Name", until: "2026-01-02" }]);
    answer = { ...dog(), id: DAD };
    expect((await call(E(), `${APP}/api/dogs/${DOG}`, { cookie: ck })).status).toBe(502);
    expect((await call(E(), `${APP}/api/dogs/not-an-id`, { cookie: ck })).status).toBe(400);
  });

  it("send each change on, and log the step and the record only", async () => {
    const ck = await signIn(() => json(dog()));
    expect((await post(ck, `${DOG}/heat`, { on: today(), signs: ["Swelling"], note: "private words" })).status).toBe(200);
    expect((await post(ck, `heat/${HEAT}/seen`)).status).toBe(200);
    expect((await post(ck, `heat/${HEAT}/remove`)).status).toBe(200);
    expect((await post(ck, `${DOG}/parents`, { sire: DAD, dam: null })).status).toBe(200);
    expect(sent).toEqual([
      { path: "/heat", body: { dog: DOG, on: today(), signs: ["Swelling"], note: "private words" } },
      { path: "/heat/seen", body: { heat: HEAT } },
      { path: "/heat/remove", body: { heat: HEAT } },
      { path: "/parents", body: { dog: DOG, sire: DAD, dam: null } },
    ]);
    const rows = await logged();
    expect(rows.map((r) => [r.action, r.record_id, r.outcome])).toEqual([
      ["dog.heat_added", DOG, "ok"], ["dog.heat_seen", HEAT, "ok"], ["dog.heat_removed", HEAT, "ok"], ["dog.parents", DOG, "ok"],
    ]);
    expect(JSON.stringify(rows)).not.toMatch(/private|Swelling/);
  });

  it("the nutrition handbook: its text piece by piece, its files as downloads, and only what is really there", async () => {
    let answer: () => Response = () => json({ handbook: HANDBOOK, files: ["xlsx", "leak"], note: "leak" });
    const ck = await signIn(() => answer()), get = (p: string, cookie: string | undefined = ck) => call(E(), `${APP}/api/dogs/handbook${p}`, { cookie });
    expect((await call(E(), `${APP}/api/dogs/handbook`)).status).toBe(401);
    const r = await get("");
    expect(r.status).toBe(200);
    const text = await r.text();
    expect(JSON.parse(text)).toMatchObject({ book: { steps: [{ title: "Sample part", notes: [{ kind: "p", text: "Sample text." }] }] }, files: ["xlsx"] });
    expect(text).not.toContain("leak");
    // Not loaded yet: no text and no files, whatever else is there.
    answer = () => json({ handbook: null, files: ["pdf"] });
    expect(await (await get("")).json()).toEqual({ book: null, files: [] });
    answer = () => new Response("a workbook", { headers: { "Content-Type": HANDBOOK_TYPES.xlsx } });
    const f = await get("/xlsx");
    expect([f.status, f.headers.get("Content-Type"), f.headers.get("Content-Disposition"), await f.text()]).toEqual([200, HANDBOOK_TYPES.xlsx, 'attachment; filename="WCF-canine-feeding-tracker.xlsx"', "a workbook"]);
    // A file of another kind is not passed on, nor is a name that isn't one of the two.
    expect((await get("/pdf")).status).toBe(502);
    expect((await get("/docx")).status).toBe(404);
    answer = () => json({ error: "forbidden" }, 403);
    expect((await get("")).status).toBe(403);
    expect((await get("/pdf")).status).toBe(403);
  });

  it("a DNA report: the whole of it goes on, and the log gets the dog only", async () => {
    const ck = await signIn(() => json(dog()));
    const report = { testedOn: "2026-03-10", lab: "Made-up Lab", reportNumber: null, breeds: [{ name: "Belgian Malinois", percent: 100 }], markers: [{ name: "Marker A", result: "Carrier" }], inbreeding: null, father: "Confirmed", mother: "Not tested" };
    for (const bad of [{ testedOn: plusDays(today(), 1) }, { father: "Yes" }, { markers: [{ name: "Marker A", result: "Bad" }] }, { breeds: [], markers: [] }, { inbreeding: 101 }, { dog: DAD }])
      expect((await post(ck, `${DOG}/dna`, { ...report, ...bad })).status, JSON.stringify(bad)).toBe(400);
    expect(sent).toEqual([]);
    expect((await post(ck, `${DOG}/dna`, report)).status).toBe(200);
    expect((await post(ck, `${DOG}/dna/remove`)).status).toBe(200);
    expect(sent).toEqual([{ path: "/dna", body: { dog: DOG, ...report } }, { path: "/dna/remove", body: { dog: DOG } }]);
    const rows = await logged();
    expect(rows.map((r) => [r.action, r.record_id])).toEqual([["dog.dna", DOG], ["dog.dna_removed", DOG]]);
    expect(JSON.stringify(rows)).not.toMatch(/Malinois|Marker|Carrier|Made-up/);
  });

  it("refuse what can't be right before Salesforce hears of it", async () => {
    const ck = await signIn(() => json(dog()));
    expect((await post(ck, `${DOG}/heat`, { on: plusDays(today(), 1), signs: [], note: "" })).status).toBe(400);
    expect((await post(ck, `${DOG}/heat`, { on: today(), signs: [], note: "", seen: true })).status).toBe(400);
    expect((await post(ck, `${DOG}/parents`, { sire: DAD })).status).toBe(400);
    expect((await post(ck, `${DOG}/parents`, { sire: "x", dam: null })).status).toBe(400);
    expect(await (await post(ck, `${DOG}/parents`, { sire: DAD, dam: DAD })).json()).toEqual({ error: "same_dog" });
    expect(sent).toEqual([]);
  });

  it("pass on a reason staff can act on, and nothing else Salesforce says", async () => {
    let no = "own_family";
    const ck = await signIn(() => json({ error: no }, 400));
    expect(await (await post(ck, `${DOG}/parents`, { sire: DAD, dam: MOM })).json()).toEqual({ error: "own_family" });
    no = "some_inner_detail";
    expect(await (await post(ck, `${DOG}/parents`, { sire: DAD, dam: MOM })).json()).toEqual({ error: "rejected" });
    expect((await logged()).every((r) => r.outcome === "error")).toBe(true);
  });
});

describe("sample dogs, on localhost", () => {
  it("follow the same rules: one heat in six weeks, no dog its own ancestor", async () => {
    const e = makeEnv({ DEV_MOCK: "1" });
    const cookie = cookieFrom(await call(e, `${LOCAL}/auth/login?return=/`));
    const get = async <T>(path: string) => (await call(e, `${LOCAL}/api/dogs${path}`, { cookie })).json<T>();
    const send = (path: string, b: unknown) => call(e, `${LOCAL}/api/dogs/${path}`, { cookie, write: true, method: "POST", body: JSON.stringify(b) });
    const all = await get<DogList>("");
    const by = Object.fromEntries(all.dogs.map((d) => [d.name, d]));
    expect([by.Luna.sireId, by.Luna.damId, by.Luna.litterId]).toEqual([by.Duke.id, by.Nova.id, by.Bear.litterId]);
    expect([by.Scout.sireId, by.Scout.litterId]).toEqual([null, null]);
    const luna = await get<DogProfile>(`/${by.Luna.id}`);
    expect(luna.family.sire?.name).toBe("Duke");
    expect(luna.family.dam?.sire?.name).toBe("Titan");
    expect(luna.family.siblings.map((s) => [s.name, s.kin])).toEqual([["Bear", "littermate"], ["Sage", "littermate"], ["Rex", "half"]]);
    expect(luna.family.puppies.map((p) => [p.name, p.withName])).toEqual([["Juniper", "Atlas"], ["Cooper", "Atlas"]]);
    expect(await (await send(`${by.Luna.id}/heat`, { on: today(), signs: [], note: "" })).json()).toEqual({ error: "already_marked" });
    expect(await (await send(`${by.Duke.id}/heat`, { on: today(), signs: [], note: "" })).json()).toEqual({ error: "male_dog" });
    expect(await (await send(`${by.Luna.id}/parents`, { sire: by.Cooper.id, dam: null })).json()).toEqual({ error: "own_family" });
    expect((await send(`${by.Scout.id}/parents`, { sire: by.Atlas.id, dam: by.Willow.id })).status).toBe(200);
    expect((await get<DogProfile>(`/${by.Atlas.id}`)).family.puppies.map((p) => p.name)).toContain("Scout");
  });

  it("each heat and lab result keeps its name when the page is read again, so an open form stays open", async () => {
    const e = makeEnv({ DEV_MOCK: "1" });
    const set = (await call(e, `${LOCAL}/api/member/sample`)).headers as unknown as { getSetCookie(): string[] };
    const cookie = set.getSetCookie().map((x) => x.split(";")[0]).join("; ");
    const read = async () => (await (await call(e, `${LOCAL}/api/member/dog-health`, { cookie })).json<MemberDogHealth>()).dogs[0];
    // Every save on Health and travel answers with the page read again, as these two reads are.
    const a = await read(), b = await read();
    const labs = (d: typeof a) => d.papers.filter((p) => p.category === "Lab result");
    expect([a.heats.length > 1, labs(a).length > 0]).toEqual([true, true]);
    // The ref is sealed again each time, which is why it can't name a row.
    expect(b.heats.map((h) => h.ref)).not.toEqual(a.heats.map((h) => h.ref));
    expect(heatKeys(b.heats)).toEqual(heatKeys(a.heats));
    expect(paperKeys(labs(b))).toEqual(paperKeys(labs(a)));
    expect([new Set(heatKeys(a.heats)).size, new Set(paperKeys(a.papers)).size]).toEqual([a.heats.length, a.papers.length]);
    // Two rows nothing sets apart are still two rows.
    expect(new Set(heatKeys([a.heats[0], a.heats[0]])).size).toBe(2);
    expect(new Set(paperKeys([a.papers[0], a.papers[0]])).size).toBe(2);
  });

  it("and the sample handler marks a heat, puts it right, takes it off, and says what a lab result tested", async () => {
    const e = makeEnv({ DEV_MOCK: "1" });
    const set = (await call(e, `${LOCAL}/api/member/sample`)).headers as unknown as { getSetCookie(): string[] };
    const cookie = set.getSetCookie().map((x) => x.split(";")[0]).join("; ");
    const send = async (path: string, b: unknown) => {
      const r = await call(e, `${LOCAL}/api/member/dog-health${path}`, { cookie, write: true, method: "POST", body: JSON.stringify(b) });
      return { status: r.status, d: await r.json<MemberDogHealth & { error?: string }>() };
    };
    const first = await (await call(e, `${LOCAL}/api/member/dog-health`, { cookie })).json<MemberDogHealth>();
    expect(first.dogs.map((d) => [d.name, d.heats.map((h) => h.mine)])).toEqual([["Ranger", [true, false]]]);
    const marked = await send("/heat", { dog: first.dogs[0].ref, on: today(), signs: ["Swelling"], note: "" });
    expect(marked.d.dogs[0].heats[0]).toMatchObject({ on: today(), signs: ["Swelling"], mine: true });
    expect((await send("/heat", { dog: first.dogs[0].ref, on: today(), signs: [], note: "" })).d).toEqual({ error: "already_marked" });
    const heat = marked.d.dogs[0].heats[0].ref, fix = { heat, on: plusDays(today(), -4), signs: ["Bleeding"], note: "Earlier" };
    expect((await send("/heat/change", fix)).d.dogs[0].heats[0]).toMatchObject({ on: fix.on, signs: ["Bleeding"], note: "Earlier" });
    expect((await send("/heat/change", { ...fix, on: plusDays(today(), -180) })).d).toEqual({ error: "already_marked" });
    expect((await send("/heat/change", { ...fix, on: plusDays(today(), 1) })).d).toEqual({ error: "bad_details" });
    expect((await send("/heat/change", { ...fix, seen: true })).status).toBe(400);
    expect((await send("/heat/remove", { heat })).d.dogs[0].heats).toHaveLength(2);
    // One WCF saw long ago can still be put right.
    expect((await send("/heat/change", { ...fix, heat: first.dogs[0].heats[0].ref, on: plusDays(today(), -190) })).d.dogs[0].heats[0].on).toBe(plusDays(today(), -190));
    const lab = first.dogs[0].papers.find((p) => p.category === "Lab result")!;
    const tested = await send("/tests", { paper: lab.ref, tests: [{ test: "Giardia", result: null, unit: null, low: null, high: null }] });
    expect(tested.d.dogs[0].papers.find((p) => p.category === "Lab result")!.tests).toEqual([{ test: "Giardia", result: null, unit: null, low: null, high: null }]);
    expect((await send("/tests", { paper: lab.ref, tests: [{ test: "Giardia", result: null, unit: null, low: null, high: null, normal: "x" }] })).status).toBe(400);
  });
});
