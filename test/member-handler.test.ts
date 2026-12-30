// Dog handlers' uploads: what they can send, what is checked, and what comes back.
// (Asking for someone else's things is covered in member-isolation.test.ts.)
import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { call, makeEnv } from "./helpers";
import { APP, Browser, CONTACT_A, CONTACT_B } from "./member-helpers";
import { CONTACT_C, DOG_A, DOG_B, SF, JPEG, MP4, PDF, cookie, fake, member, putPart, receiptFields, resetFake, salesforce, sendForm, today, placeToken } from "./handler-fake";
import { askLater, settleUnsure } from "../worker/storage-unsure";
import { receiptTotals } from "../worker/handler-data";
import { expensePdf } from "../worker/expense-pdf";
import { PHOTO_TYPES, VIDEO_TYPES, expensePeriod, mediaLook, pickDog, pickedRef, renamed, uploadKeys, type HandlerInfo, type HandlerUpload } from "../src/lib/handler";
import { fileHeaders, parseRange, sniff } from "../worker/media";
import { cleanStaffUploads } from "../worker/handler-staff";
import { guessReceipt } from "../src/lib/receipt-read";

const e = makeEnv({ DEV_MOCK: "0", APP_ORIGIN: APP, SF_MEMBER_URL: SF, SF_MEMBER_CLIENT_ID: "svc-id", SF_MEMBER_CLIENT_SECRET: "svc-secret" });

/** The words on a PDF's pages, in order. */
const words = (pdf: Uint8Array) => [...new TextDecoder("latin1").decode(pdf).matchAll(/<([0-9a-f]*)> Tj/g)]
  .map((m) => new TextDecoder("latin1").decode(new Uint8Array((m[1].match(/../g) ?? []).map((h) => parseInt(h, 16))))).join(" ");

async function dogRef(b: Browser): Promise<string> {
  const h = await (await b.go("/api/member/handler")).json<{ dogs: { ref: string }[] }>();
  return h.dogs[0].ref;
}

beforeEach(async () => {
  for (const t of ["members", "member_sessions", "member_devices", "member_codes", "member_invites", "throttle", "app_state", "audit_log", "media_objects", "media_reserved", "media_ops"]) await env.DB.exec(`DELETE FROM ${t}`);
  resetFake();
  const listed = await e.MEDIA!.list();
  if (listed.objects.length) await e.MEDIA!.delete(listed.objects.map((o) => o.key));
});
afterEach(() => vi.restoreAllMocks());

describe("who is a handler", () => {
  it("a handler gets their dogs as sealed refs, never Salesforce ids or extra fields", async () => {
    salesforce();
    const a = await member(e, CONTACT_A, "ann@example.org");
    const h = await (await a.go("/api/member/handler")).json<{ handler: boolean; dogs: { ref: string; name: string }[] }>();
    expect(h.handler).toBe(true);
    expect(h.dogs.map((d) => Object.keys(d).sort())).toEqual([["name", "photo", "ref"]]);
    expect(h.dogs[0].name).toBe("Ranger");
    expect(JSON.stringify(h)).not.toMatch(/a0X(WK|SA)|leak|003WK/);
  });

  it("a member without an open placement is not a handler", async () => {
    salesforce();
    const c = await member(e, CONTACT_C, "cy@example.org");
    expect(await (await c.go("/api/member/handler")).json()).toEqual({ handler: false, dogs: [] });
  });

  it("needs a member sign-in, and no query string", async () => {
    salesforce();
    expect((await new Browser(e).go("/api/member/handler")).status).toBe(401);
    const a = await member(e, CONTACT_A, "ann@example.org");
    expect((await a.go("/api/member/handler?contact=x")).status).toBe(400);
    expect((await a.go("/api/member/handler/uploads?all=1")).status).toBe(400);
  });
});

describe("receipts and dog records", () => {
  it("a receipt goes to Salesforce with its file, its details and the session's Contact", async () => {
    const seen = salesforce();
    const a = await member(e, CONTACT_A, "ann@example.org");
    const r = await sendForm(e, a, receiptFields(await dogRef(a)), JPEG);
    expect(r.status).toBe(200);
    const { upload } = await r.json<{ upload: Record<string, unknown> }>();
    expect(Object.keys(upload).sort()).toEqual(["amount", "canRemove", "category", "date", "dog", "dueFor", "dueOn", "fileName", "fileType", "kind", "note", "ref", "sentAt", "size", "vendor"]);
    expect(upload).toMatchObject({ dueOn: null, dueFor: null });
    expect(upload).toMatchObject({ kind: "receipt", amount: 64.99, category: "Food", vendor: "Sample Pet Supply", fileType: "image/jpeg", canRemove: true });
    expect(JSON.stringify(upload)).not.toMatch(/leak|Pat Staff|a0X(WK|SA)|003WK/);
    const sent = fake.uploads[0];
    expect(sent).toMatchObject({ contact: CONTACT_A, dogId: DOG_A, kind: "Receipt", amount: 64.99, autofilled: true, changed: false });
    expect([...sent.file!]).toEqual([...JPEG]);
    const call1 = seen.find((s) => s.url.includes("/wcfmemberhandler/v1/upload"))!;
    expect(new URL(call1.url).searchParams.get("contact")).toBe(CONTACT_A);
    // The audit log keeps what happened, never what the handler wrote.
    const log = await env.DB.prepare("SELECT action, detail FROM audit_log WHERE action LIKE 'handler.%'").all();
    expect(JSON.stringify(log.results)).not.toMatch(/Big bag|Sample Pet|64/);
  });

  it("checks what a file really is, and its size", async () => {
    salesforce();
    const a = await member(e, CONTACT_A, "ann@example.org");
    const dog = await dogRef(a);
    expect(await (await sendForm(e, a, receiptFields(dog), new TextEncoder().encode("<html><script>alert(1)</script>"), "receipt.jpg")).json()).toEqual({ error: "bad_file" });
    expect((await sendForm(e, a, receiptFields(dog), PDF, "receipt.pdf")).status).toBe(200);
    expect((await sendForm(e, a, receiptFields(dog), MP4(400), "receipt.jpg")).status).toBe(400);
    expect((await sendForm(e, a, receiptFields(dog), null)).status).toBe(400);
    const big = new Uint8Array(4_600_000);
    big.set(JPEG);
    expect((await sendForm(e, a, receiptFields(dog), big)).status).toBe(413);
    expect(fake.uploads).toHaveLength(1);
  });

  it("checks the details", async () => {
    salesforce();
    const a = await member(e, CONTACT_A, "ann@example.org");
    const dog = await dogRef(a);
    const future = new Date(Date.now() + 10 * 86_400_000).toISOString().slice(0, 10);
    const bad: Record<string, string>[] = [
      { amount: "-5" }, { amount: "0" }, { amount: "abc" }, { amount: "100001" }, { date: future }, { date: "2026-02-30" }, { category: "Snacks" },
      { category: "Vet visit" }, { vendor: "x".repeat(81) }, { note: "x".repeat(501) }, { kind: "photo" },
    ];
    for (const over of bad) {
      expect((await sendForm(e, a, receiptFields(dog, over), JPEG)).status, JSON.stringify(over)).toBe(400);
    }
    // A record has no amount or store.
    const rec = { kind: "document", dog, category: "Vet visit", date: today(), note: "" };
    expect((await sendForm(e, a, { ...rec, amount: "5" }, PDF, "visit.pdf")).status).toBe(400);
    expect((await sendForm(e, a, rec, PDF, "visit.pdf")).status).toBe(200);
    expect(fake.uploads.map((u) => u.kind)).toEqual(["Dog document"]);
  });

  it("needs the app header (no cross-site posts)", async () => {
    salesforce();
    const a = await member(e, CONTACT_A, "ann@example.org");
    const form = new FormData();
    form.set("kind", "receipt");
    const r = await call(e, `${APP}/api/member/handler/file`, { method: "POST", cookie: cookie(a), body: form });
    expect(r.status).toBe(403);
  });

  it("files come back locked down: never run as a page", async () => {
    salesforce();
    const a = await member(e, CONTACT_A, "ann@example.org");
    await sendForm(e, a, { kind: "document", dog: await dogRef(a), category: "Vet visit", date: today() }, PDF, "visit.pdf");
    const { uploads } = await (await a.go("/api/member/handler/uploads")).json<{ uploads: { ref: string }[] }>();
    const r = await a.go(`/api/member/handler/uploads/${uploads[0].ref}/file`);
    expect(r.status).toBe(200);
    expect(r.headers.get("Content-Security-Policy")).toBe("default-src 'none'; sandbox");
    expect(r.headers.get("Content-Disposition")).toMatch(/^attachment/);
    expect(r.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(new Uint8Array(await r.arrayBuffer())).toEqual(PDF);
  });

  it("running totals: this year, this month, by category, earlier years", () => {
    const at = Date.parse("2026-12-21T17:00:00Z");
    const t = receiptTotals([
      { year: 2026, month: 12, category: "Food", amount: 64.99, count: 1 },
      { year: 2026, month: 11, category: "Food", amount: 10.01, count: 2 },
      { year: 2026, month: 12, category: "Vet care", amount: 120, count: 1 },
      { year: 2026, month: 12, category: "Made up", amount: 5, count: 1 },
      { year: 2025, month: 3, category: "Gear", amount: 30, count: 1 },
      { year: "x", amount: 99 },
    ], at);
    expect(t).toEqual({
      year: 2026, yearTotal: 200, yearCount: 5, monthTotal: 189.99,
      byCategory: [{ category: "Vet care", total: 120, count: 1 }, { category: "Food", total: 75, count: 3 }, { category: "Other", total: 5, count: 1 }],
      years: [
        { year: 2026, total: 200, count: 5, quarters: [{ total: 0, count: 0 }, { total: 0, count: 0 }, { total: 0, count: 0 }, { total: 200, count: 5 }] },
        { year: 2025, total: 30, count: 1, quarters: [{ total: 30, count: 1 }, { total: 0, count: 0 }, { total: 0, count: 0 }, { total: 0, count: 0 }] },
      ],
    });
  });
});

describe("a handler with two dogs", () => {
  it("the dog the picker shows is the dog a receipt is filed under, also after the dogs are read again", async () => {
    salesforce();
    fake.dogs[CONTACT_A] = [{ id: DOG_A, name: "Ranger" }, { id: "a0XWK0000000DOGCCC", name: "Scout" }];
    const a = await member(e, CONTACT_A, "ann@example.org");
    const dogs = async () => (await (await a.go("/api/member/handler")).json<HandlerInfo>()).dogs;
    const first = await dogs(), pick = pickDog(first, first[1].ref);
    expect(pick).toMatchObject({ name: "Scout" });
    // My dog reads the dogs again after every upload, and each read seals new refs.
    const again = await dogs();
    expect(again.map((d) => d.ref)).not.toEqual(first.map((d) => d.ref));
    const value = pickedRef(again, pick);
    // What a "Which dog" picker shows when its value is none of its choices: the first one.
    const shown = again.find((d) => d.ref === value) ?? again[0];
    expect((await sendForm(e, a, receiptFields(value), JPEG)).status).toBe(200);
    const filed = fake.dogs[CONTACT_A].find((d) => d.id === fake.uploads[0].dogId)?.name;
    expect([shown.name, filed]).toEqual(["Scout", "Scout"]);
    // Nothing picked is the first dog. A dog that is gone is never swapped for another: Salesforce is asked about it and says no.
    expect(pickedRef(again, null)).toBe(again[0].ref);
    expect(pickedRef([again[0]], pick)).toBe(first[1].ref);
    // The dogs in another order: the name finds the dog.
    expect(pickedRef([again[1], again[0]], pick)).toBe(again[1].ref);
  });
});

describe("a dog's name", () => {
  const log = async () => (await env.DB.prepare("SELECT action, record_id, outcome, detail FROM audit_log WHERE action = 'handler.dog_name' ORDER BY id").all()).results;
  const info = async (b: Browser) => (await b.go("/api/member/handler")).json<HandlerInfo>();

  it("its handler changes it, and the log never gets the name", async () => {
    salesforce();
    const a = await member(e, CONTACT_A, "ann@example.org");
    const { ref } = (await info(a)).dogs[0];
    const r = await a.post(`/api/member/handler/dog/${ref}/name`, { name: "  Zoë-Mae  O’Dell " });
    expect([r.status, r.body]).toEqual([200, { name: "Zoë-Mae O’Dell" }]);
    expect((await info(a)).dogs[0].name).toBe("Zoë-Mae O’Dell");
    expect(await log()).toEqual([{ action: "handler.dog_name", record_id: CONTACT_A, outcome: "ok", detail: null }]);
  });

  it("nobody else's dog, no bad name, and not the name of their other dog", async () => {
    salesforce();
    fake.dogs[CONTACT_A].push({ id: "a0XWK0000000DOGCCC", name: "Comet" });
    const a = await member(e, CONTACT_A, "ann@example.org"), b = await member(e, CONTACT_B, "bo@example.org");
    const mine = (await info(a)).dogs[0].ref, theirs = (await info(b)).dogs[0].ref;
    const send = async (ref: string, body: Record<string, unknown>) => { const r = await a.post(`/api/member/handler/dog/${ref}/name`, body); return [r.status, r.body.error]; };
    fake.asked = [];
    expect(await send(theirs, { name: "Taken" })).toEqual([400, "bad_dog"]);
    expect(await send(DOG_B, { name: "Taken" })).toEqual([400, "bad_dog"]);
    expect(await send(mine, { name: "Rex", contact: CONTACT_B })).toEqual([400, "bad_request"]);
    for (const name of [undefined, "", "  ", "123", 5, "Rex\nBad", "evil.com", "a/b", "<b>Rex</b>", "x".repeat(41)]) expect(await send(mine, { name }), String(name)).toEqual([400, "bad_dog_name"]);
    expect(fake.asked).toEqual([]);
    expect(await send(mine, { name: "Comet" })).toEqual([400, "same_name"]);
    // A dog that has gone to someone else since the page opened.
    fake.dogs[CONTACT_A].shift();
    expect(await send(mine, { name: "Rex" })).toEqual([400, "not_your_dog"]);
    expect(fake.dogs[CONTACT_B][0].name).toBe("Scout");
  });

  it("an answer about someone else is refused", async () => {
    salesforce();
    const a = await member(e, CONTACT_A, "ann@example.org");
    const { ref } = (await info(a)).dogs[0];
    fake.lie = CONTACT_B;
    expect((await a.post(`/api/member/handler/dog/${ref}/name`, { name: "Rex" })).status).toBe(502);
  });

  it("the page shows it at once: same ref, and its reminders with it", () => {
    const due = (dog: string) => ({ dog, what: "Rabies", category: "Vaccination record", dueFor: "Rabies", dueOn: "2027-01-01", days: 5 });
    const now = renamed({ handler: true, dogs: [{ ref: "a", name: "Ranger", photo: true }, { ref: "b", name: "Scout", photo: false }], reminders: [due("Ranger"), due("Scout")] }, "a", "Rex");
    expect(now.dogs).toEqual([{ ref: "a", name: "Rex", photo: true }, { ref: "b", name: "Scout", photo: false }]);
    expect(now.reminders!.map((r) => r.dog)).toEqual(["Rex", "Scout"]);
  });
});

describe("the expense report for their taxes", () => {
  const at = "/api/member/handler/expenses";
  const spent = (date: string, amount: string, over: Record<string, string> = {}) => ({ date, amount, note: "", ...over });
  async function withReceipts(rows: Record<string, string>[]) {
    const seen = salesforce();
    const a = await member(e, CONTACT_A, "ann@example.org");
    const dog = await dogRef(a);
    for (const r of rows) expect((await sendForm(e, a, receiptFields(dog, r), JPEG)).status).toBe(200);
    return { a, seen };
  }

  it("covers a calendar year or a quarter, and takes no other name", () => {
    expect(expensePeriod("2024")).toEqual({ key: "2024", year: 2024, quarter: null, from: "2024-01-01", to: "2024-12-31" });
    expect(["1", "2", "3", "4"].map((q) => expensePeriod(`2025-q${q}`)).map((p) => [p!.from, p!.to])).toEqual([
      ["2025-01-01", "2025-03-31"], ["2025-04-01", "2025-06-30"], ["2025-07-01", "2025-09-30"], ["2025-10-01", "2025-12-31"],
    ]);
    for (const k of ["", "1999", "2025-q5", "2025-Q1", "2025-01", "../2025"]) expect(expensePeriod(k)).toBeNull();
  });

  it("lists only the receipts dated in the period, with totals to the cent", async () => {
    const { a, seen } = await withReceipts([
      spent("2025-03-31", "10.10"), spent("2025-04-01", "20.20", { category: "Vet care", vendor: "Sample Clinic", note: "Yearly exam" }),
      spent("2025-06-30", "0.30", { vendor: "" }), spent("2024-12-31", "500"),
    ]);
    const r = await a.go(`${at}/2025.pdf`);
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toBe("application/pdf");
    expect(r.headers.get("cache-control")).toContain("no-store");
    expect(r.headers.get("content-disposition")).toBe('attachment; filename="WCF-Service-Dog-Expenses-2025.pdf"');
    const year = words(new Uint8Array(await r.arrayBuffer()));
    for (const s of ["Service dog expenses, 2025", `Person ${CONTACT_A}`, "$30.60", "Sample Clinic", "Vet care: Yearly exam", "Not entered", "January to March"]) expect(year).toContain(s);
    expect(year).not.toMatch(/500\.00|staff leak/);
    const q2 = words(new Uint8Array(await (await a.go(`${at}/2025-q2.pdf`)).arrayBuffer()));
    expect(q2).toContain("Service dog expenses, April to June 2025");
    expect(q2).toContain("$20.50");
    expect(q2).not.toContain("$10.10");
    const asked = seen.filter((s) => s.url.includes("/v1/expenses")).map((s) => Object.fromEntries(new URL(s.url).searchParams));
    expect(asked).toEqual([{ contact: CONTACT_A, from: "2025-01-01", to: "2025-12-31" }, { contact: CONTACT_A, from: "2025-04-01", to: "2025-06-30" }]);
  });

  it("makes no report when there is nothing in it, or Salesforce couldn't send every receipt", async () => {
    const { a } = await withReceipts([spent("2025-03-31", "10.10")]);
    expect((await a.go(`${at}/2025-q3.pdf`)).status).toBe(404);
    for (const f of ["2025", "2025-q9.pdf", "all.pdf"]) expect((await a.go(`${at}/${f}`)).status, f).toBe(404);
    expect((await a.go(`${at}/2025.pdf?contact=x`)).status).toBe(400);
    fake.moreExpenses = true;
    expect((await a.go(`${at}/2025.pdf`)).status).toBe(502);
  });

  it("says so when the period isn't over, and runs onto more pages without losing a receipt", () => {
    const items = Array.from({ length: 120 }, (_, i) => ({ date: "2026-05-04", vendor: `Store ${i}.`, category: "Food", note: i % 9 ? null : "A long note ".repeat(40), dog: "Ranger", amount: 0.1 }));
    const running = words(expensePdf({ name: "Ann Example", items, period: expensePeriod("2026")!, made: "2026-06-01" }));
    expect(running).toContain("over yet");
    for (const i of items) expect(running).toContain(i.vendor);
    expect(running).toContain("$12.00");
    expect(words(expensePdf({ name: "Ann Example", items, period: expensePeriod("2026")!, made: "2027-01-01" }))).not.toContain("over yet");
  });
});

describe("training photos and videos", () => {
  it("a video goes up in pieces, is checked, recorded with its storage key, and plays back in ranges", async () => {
    salesforce();
    const a = await member(e, CONTACT_A, "ann@example.org");
    const PART = 8 * 1024 * 1024;
    const video = MP4(PART + 1000);
    const start = await a.post("/api/member/handler/media/start", { kind: "video", dog: await dogRef(a), date: today(), note: "Settle", name: "settle.mp4", type: "video/mp4", size: video.length });
    expect(start.status).toBe(200);
    expect(start.body.partSize).toBe(PART);
    const token = start.body.token as string;
    const e1 = await (await putPart(e, a, token, 1, video.slice(0, PART))).json<{ etag: string }>();
    const e2 = await (await putPart(e, a, token, 2, video.slice(PART))).json<{ etag: string }>();
    expect((await putPart(e, a, token, 3, video.slice(0, 10))).status).toBe(400);
    const done = await a.post("/api/member/handler/media/finish", { token, parts: [{ n: 1, etag: e1.etag }, { n: 2, etag: e2.etag }] });
    expect(done.status, JSON.stringify(done.body)).toBe(200);
    expect(done.body.upload).toMatchObject({ kind: "video", fileType: "video/mp4", size: video.length, note: "Settle" });
    const sent = fake.uploads[0];
    expect(sent).toMatchObject({ contact: CONTACT_A, kind: "Training video", fileSize: video.length, file: null });
    expect(sent.storageKey).toMatch(/^handler\/[0-9a-f-]{36}$/);
    expect((await e.MEDIA!.head(sent.storageKey!))?.size).toBe(video.length);

    const ref = (done.body.upload as { ref: string }).ref;
    const r = await a.go(`/api/member/handler/uploads/${ref}/file`, { headers: { Range: "bytes=4-11" } });
    expect(r.status).toBe(206);
    expect(r.headers.get("Content-Range")).toBe(`bytes 4-11/${video.length}`);
    expect(new TextDecoder().decode(await r.arrayBuffer())).toBe("ftypisom");
    expect(r.headers.get("Content-Security-Policy")).toBe("default-src 'none'; sandbox");
    expect((await a.go(`/api/member/handler/uploads/${ref}/file`, { headers: { Range: `bytes=${video.length}-` } })).status).toBe(416);
  });

  describe("when the answer from Salesforce is lost", () => {
    const finish = async (a: Browser) => {
      const video = MP4(500), start = await a.post("/api/member/handler/media/start", { kind: "video", dog: await dogRef(a), date: today(), name: "x.mp4", type: "video/mp4", size: video.length });
      const token = start.body.token as string, { etag } = await (await putPart(e, a, token, 1, video)).json<{ etag: string }>();
      return () => a.post("/api/member/handler/media/finish", { token, parts: [{ n: 1, etag }] });
    };
    const unsure = async () => (await e.DB.prepare("SELECT key FROM app_state WHERE key LIKE 'media_unsure:%'").all()).results.length;

    it("asks once more, and the video is there once", async () => {
      salesforce();
      const go = await finish(await member(e, CONTACT_A, "ann@example.org"));
      fake.lost = 1;
      expect((await go()).status).toBe(200);
      expect(fake.uploads).toHaveLength(1);
      expect(await e.MEDIA!.head(fake.uploads[0].storageKey!)).not.toBeNull();
    });

    it("never deletes the video of a record that was made, and finishing again gives that record", async () => {
      salesforce();
      const go = await finish(await member(e, CONTACT_A, "ann@example.org"));
      fake.lost = 2;
      expect((await go()).status).toBe(502);
      expect(await e.MEDIA!.head(fake.uploads[0].storageKey!)).not.toBeNull();
      expect((await go()).status).toBe(200);
      expect(fake.uploads).toHaveLength(1);
    });

    it("the daily run deletes only a file that no record names, a day later", async () => {
      salesforce();
      const go = await finish(await member(e, CONTACT_A, "ann@example.org"));
      fake.lost = 2;
      await go();
      const key = fake.uploads[0].storageKey!, old = () => e.DB.prepare("UPDATE app_state SET updated_at = 1 WHERE key LIKE 'media_unsure:%'").run();
      await settleUnsure(e);
      expect(await unsure()).toBe(1);   // not a day old yet
      await old();
      await settleUnsure(e);
      expect([await unsure(), (await e.MEDIA!.head(key)) !== null]).toEqual([0, true]);
      await askLater(e, key);
      await old();
      fake.uploads.length = 0;
      await settleUnsure(e);
      expect([await unsure(), await e.MEDIA!.head(key)]).toEqual([0, null]);
    });
  });

  it("a practice or a receipt sent again with its key is there once, and without one it is a new record", async () => {
    salesforce();
    const a = await member(e, CONTACT_A, "ann@example.org"), dog = await dogRef(a), key = "press-0000000000000001", where = await placeToken(a, today());
    const log = (k?: string) => a.go("/api/member/handler/practice", { method: "POST", write: true, body: { dog, date: today(), minutes: 10, skills: ["Sit"], note: "Good focus", where }, headers: k ? { "X-WCF-Save": k } : {} });
    fake.lost = 1;
    expect([(await log(key)).status, (await log(key)).status, fake.sessions.length]).toEqual([502, 200, 1]);
    expect([(await log()).status, (await log("odd key!")).status, fake.sessions.length]).toEqual([200, 200, 3]);
    const receipt = async () => (await sendForm(e, a, receiptFields(dog), JPEG, "r.jpg", key)).status;
    fake.lost = 1;
    expect([await receipt(), await receipt(), fake.uploads.length]).toEqual([502, 200, 1]);
  });

  it("slows someone who keeps sending pieces, and a slowed piece costs nothing", async () => {
    salesforce();
    const a = await member(e, CONTACT_A, "ann@example.org"), video = MP4(1000);
    const start = await a.post("/api/member/handler/media/start", { kind: "video", dog: await dogRef(a), date: today(), name: "x.mp4", type: "video/mp4", size: video.length });
    const token = start.body.token as string, writes = async () => (await env.DB.prepare("SELECT COALESCE(SUM(class_a), 0) AS n FROM media_ops").first<{ n: number }>())!.n;
    await env.DB.exec("DELETE FROM throttle");
    const first = await putPart(e, a, token, 1, video), { etag } = await first.json<{ etag: string }>();
    expect(first.status).toBe(200);
    // As if 1,199 had been sent: one more is free, then it slows.
    await env.DB.exec("UPDATE throttle SET tries = 1199 WHERE key NOT LIKE 'day %'");
    expect((await putPart(e, a, token, 1, video)).status).toBe(200);
    const before = await writes();
    expect((await putPart(e, a, token, 1, video)).status).toBe(429);
    expect((await a.post("/api/member/handler/media/finish", { token, parts: [{ n: 1, etag }] })).status).toBe(429);
    expect(await writes()).toBe(before);
    // A night away starts the count again, and the upload is still there to finish.
    await env.DB.exec("UPDATE throttle SET updated_at = updated_at - 25000, next_at = next_at - 25000 WHERE key NOT LIKE 'day %'");
    const again = await (await putPart(e, a, token, 1, video)).json<{ etag: string }>();
    expect((await a.post("/api/member/handler/media/finish", { token, parts: [{ n: 1, etag: again.etag }] })).status).toBe(200);
  });

  it("a file that isn't really a video is thrown away", async () => {
    salesforce();
    const a = await member(e, CONTACT_A, "ann@example.org");
    const fakeVideo = new TextEncoder().encode("<script>alert(1)</script>".padEnd(500, " "));
    const start = await a.post("/api/member/handler/media/start", { kind: "video", dog: await dogRef(a), date: today(), name: "x.mp4", type: "video/mp4", size: fakeVideo.length });
    const token = start.body.token as string;
    const { etag } = await (await putPart(e, a, token, 1, fakeVideo)).json<{ etag: string }>();
    const done = await a.post("/api/member/handler/media/finish", { token, parts: [{ n: 1, etag }] });
    expect(done).toEqual({ status: 400, body: { error: "bad_file" } });
    expect((await e.MEDIA!.list()).objects).toHaveLength(0);
    expect(fake.uploads).toHaveLength(0);
  });

  it("refuses wrong types, sizes and pieces", async () => {
    salesforce();
    const a = await member(e, CONTACT_A, "ann@example.org");
    const dog = await dogRef(a);
    const base = { kind: "video", dog, date: today(), name: "x.mp4", type: "video/mp4", size: 1000 };
    expect((await a.post("/api/member/handler/media/start", { ...base, type: "text/html" })).status).toBe(400);
    expect((await a.post("/api/member/handler/media/start", { ...base, size: 501 * 1024 * 1024 })).status).toBe(413);
    expect((await a.post("/api/member/handler/media/start", { ...base, kind: "photo", type: "image/jpeg", size: 21 * 1024 * 1024 })).status).toBe(413);
    expect((await a.post("/api/member/handler/media/start", { ...base, dog: "x".repeat(60) })).status).toBe(400);
    const { token } = (await a.post("/api/member/handler/media/start", base)).body as { token: string };
    expect((await putPart(e, a, token, 0, MP4(20))).status).toBe(400);
    expect((await putPart(e, a, "not-a-token-at-all-really", 1, MP4(20))).status).toBe(400);
    expect((await a.post("/api/member/handler/media/finish", { token, parts: [] })).status).toBe(400);
    expect((await a.post("/api/member/handler/media/abort", { token })).status).toBe(200);
  });
});

describe("correcting and taking back", () => {
  it("What you've sent says how many older things Salesforce left out of the list", async () => {
    salesforce();
    const a = await member(e, CONTACT_A, "ann@example.org");
    const read = async () => (await a.go("/api/member/handler/uploads")).json<{ missing: number }>();
    expect((await read()).missing).toBe(0);
    salesforce((u) => (u.pathname.endsWith("/wcfmemberhandler/v1/uploads") ? Response.json({ contactId: CONTACT_A, dogs: [], uploads: [], totals: [], missing: 12 }) : undefined));
    expect((await read()).missing).toBe(12);
  });

  it("a receipt can be corrected; a photo can't", async () => {
    salesforce();
    const a = await member(e, CONTACT_A, "ann@example.org");
    await sendForm(e, a, receiptFields(await dogRef(a)), JPEG);
    const { uploads } = await (await a.go("/api/member/handler/uploads")).json<{ uploads: { ref: string }[] }>();
    const fixed = await a.post(`/api/member/handler/uploads/${uploads[0].ref}/amend`, { kind: "receipt", category: "Medicine", date: today(), amount: 70.25, vendor: "Clinic", note: "" });
    expect(fixed.status).toBe(200);
    expect(fake.uploads[0]).toMatchObject({ category: "Medicine", amount: 70.25, vendor: "Clinic" });
    expect((await a.post(`/api/member/handler/uploads/${uploads[0].ref}/amend`, { kind: "receipt", category: "Medicine", date: today(), amount: -1 })).status).toBe(400);
  });

  it("each row of What you've sent keeps its name when the list is read again, so an open Fix details form stays open", async () => {
    salesforce();
    const a = await member(e, CONTACT_A, "ann@example.org"), dog = await dogRef(a);
    // The same receipt sent twice in the same second: nothing on the page sets the two rows apart.
    await sendForm(e, a, receiptFields(dog), JPEG);
    await sendForm(e, a, receiptFields(dog), JPEG);
    const read = async () => (await (await a.go("/api/member/handler/uploads")).json<{ uploads: HandlerUpload[] }>()).uploads;
    const one = await read(), two = await read();
    expect(one).toHaveLength(2);
    // A ref is sealed again on every read, so it can't be what names a row: React starts a row over when its name changes.
    expect(two.map((u) => u.ref)).not.toEqual(one.map((u) => u.ref));
    expect(new Set(uploadKeys(one)).size).toBe(2);
    expect(uploadKeys(two)).toEqual(uploadKeys(one));
    // Something else sent leaves the other rows' names alone.
    await sendForm(e, a, receiptFields(dog, { amount: "3.00" }), JPEG, "other.jpg");
    const three = await read();
    expect(new Set(uploadKeys(three)).size).toBe(3);
    for (const k of uploadKeys(one)) expect(uploadKeys(three)).toContain(k);
  });

  it("taking back a video deletes it from storage too, but not once staff have seen it", async () => {
    salesforce();
    const a = await member(e, CONTACT_A, "ann@example.org");
    const dog = await dogRef(a);
    const send = async () => {
      const v = MP4(300);
      const { token } = (await a.post("/api/member/handler/media/start", { kind: "video", dog, date: today(), name: "v.mp4", type: "video/mp4", size: v.length })).body as { token: string };
      const { etag } = await (await putPart(e, a, token, 1, v)).json<{ etag: string }>();
      return ((await a.post("/api/member/handler/media/finish", { token, parts: [{ n: 1, etag }] })).body.upload as { ref: string }).ref;
    };
    const first = await send(), second = await send();
    const key1 = fake.uploads[0].storageKey!;
    expect((await a.post(`/api/member/handler/uploads/${first}/remove`)).status).toBe(200);
    expect(await e.MEDIA!.head(key1)).toBeNull();
    fake.uploads[0].seen = true;
    expect(await a.post(`/api/member/handler/uploads/${second}/remove`)).toEqual({ status: 400, body: { error: "already_seen" } });
    expect(await e.MEDIA!.head(fake.uploads[0].storageKey!)).not.toBeNull();
  });
});

describe("reading receipts (fixed rules, no AI)", () => {
  const TODAY = "2026-12-21";
  it("finds the total, date, store and category on a store receipt", () => {
    const text = `PETSMART\n1234 Main St\nSpringfield, IL 62701\n(217) 555-0100\n12/19/2026 3:41 PM\nBLUE BUFFALO ADULT 30LB  64.99\nLEASH 6FT   12.99\nSUBTOTAL  77.98\nTAX  5.46\nTOTAL  $83.44\nVISA  83.44\nCHANGE 0.00\nYOU SAVED 4.00`;
    expect(guessReceipt(text, TODAY)).toEqual({ amount: 83.44, date: "2026-12-19", vendor: "PetSmart", category: "Food" });
  });
  it("a vet invoice: amount due on the next line, a written-out date, a clinic name", () => {
    const text = `Riverside Animal Clinic\nInvoice #10293\nDecember 2, 2026\nExam fee 65.00\nRabies vaccine 28.00\nAmount Due\n$93.00`;
    expect(guessReceipt(text, TODAY)).toEqual({ amount: 93, date: "2026-12-02", vendor: "Riverside Animal Clinic", category: "Vet care" });
  });
  it("an online order", () => {
    const text = `chewy\nOrder Placed: Nov 28, 2026\nOrder Total: $1,204.50\nNexGard Chewables 6ct`;
    expect(guessReceipt(text, TODAY)).toEqual({ amount: 1204.5, date: "2026-11-28", vendor: "Chewy", category: "Medicine" });
  });
  it("leaves out what it can't find, and dates from the future or long ago", () => {
    expect(guessReceipt("", TODAY)).toEqual({});
    expect(guessReceipt("Thank you\n01/05/2027\n03/03/2019", TODAY).date).toBeUndefined();
    expect(guessReceipt("TOTAL 12.21.2026", TODAY).amount).toBeUndefined();
  });
});

describe("file helpers", () => {
  it("knows files by their first bytes", () => {
    expect(sniff(JPEG)).toBe("image/jpeg");
    expect(sniff(PDF)).toBe("application/pdf");
    expect(sniff(MP4(20))).toBe("video/mp4");
    expect(sniff(new TextEncoder().encode("GIF89a........"))).toBeNull();
  });
  it("reads Range headers", () => {
    expect(parseRange("bytes=0-9", 100)).toEqual({ offset: 0, length: 10 });
    expect(parseRange("bytes=90-", 100)).toEqual({ offset: 90, length: 10 });
    expect(parseRange("bytes=-5", 100)).toEqual({ offset: 95, length: 5 });
    expect(parseRange("bytes=0-1000", 100)).toEqual({ offset: 0, length: 100 });
    expect(parseRange("bytes=100-", 100)).toBe("bad");
    expect(parseRange("bytes=1-2,4-5", 100)).toBe("bad");
    expect(parseRange(undefined, 100)).toBeNull();
  });
  it("the staff list passes on how many uploads Salesforce left out of it", () => {
    const answer = (more: Record<string, unknown>) => cleanStaffUploads({ items: [], totals: [], year: 2026, ...more }, SF);
    expect(answer({ missing: 37 }).missing).toBe(37);
    expect([answer({}).missing, answer({ missing: "9" }).missing, answer({ missing: -4 }).missing]).toEqual([0, 0, 0]);
  });
  // A HEIC photo is kept as it came when the handler's browser couldn't redraw it, and most browsers can't draw one.
  it("staff are handed a photo as a file exactly when the Worker sends it as one, never a picture that can't be drawn", () => {
    const drawn = (type: string) => fileHeaders(type, "training-photo").get("Content-Disposition")!.startsWith("inline");
    expect([...PHOTO_TYPES, ...VIDEO_TYPES].map((t) => [t, mediaLook(t) !== "file"])).toEqual([...PHOTO_TYPES, ...VIDEO_TYPES].map((t) => [t, drawn(t)]));
    expect([mediaLook("image/jpeg"), mediaLook("video/quicktime")]).toEqual(["picture", "video"]);
  });
});
