// Sample data for the application pages (localhost only). A short made-up form, not WCF's real questions.
// Kept in memory: restarting the dev server starts it over.

import type { Answers, FormDef } from "../src/lib/form";
import { Refused, newestIn, type Applications, type AppState, type AppWindow, type Signed } from "./application-data";
import { SAMPLE_APPROVED } from "./mock";
import type { Checkout, Payments } from "./stripe";

const yesNo = [{ v: "Yes", l: "Yes" }, { v: "No", l: "No" }];
const FORM: FormDef = {
  version: "sample", title: "Sample application",
  fee: { cents: 35000, coverCents: 1079, name: "Sample fee", coverName: "Sample card fee" },
  sections: [
    { key: "start", title: "Before you start", items: [
      { type: "note", body: [{ p: "**This is a sample.** The real questions come from Salesforce." }, { list: ["A sample photo", "A sample document"] }] },
    ] },
    { key: "you", title: "About you", items: [
      { type: "text", key: "firstName", label: "First name", required: true, max: 40, auto: "given-name" },
      { type: "text", key: "lastName", label: "Last name", required: true, max: 80, auto: "family-name" },
      { type: "fixed", key: "email", label: "Email" },
      { type: "tel", key: "phone", label: "Phone", required: true, auto: "tel" },
      { type: "zip", key: "zip", label: "ZIP code", auto: "postal-code" },
      { type: "date", key: "dob", label: "Date of birth", required: true, past: true, auto: "bday" },
      { type: "select", key: "color", label: "Favorite color", options: ["Red", "Black", "White"].map((v) => ({ v, l: v })) },
    ] },
    { key: "home", title: "Your home", items: [
      { type: "choice", key: "pets", label: "Do you have pets?", required: true, options: yesNo },
      { type: "group", key: "dogs", label: "Pet", add: "Add another pet", max: 3, when: { key: "pets", is: "Yes" }, items: [
        { type: "text", key: "name", label: "Name", required: true, max: 80 }, { type: "int", key: "age", label: "Age in years", max: 30 },
      ] },
      { type: "multi", key: "rooms", label: "Which of these do you have?", options: ["Yard", "Garage", "Porch"].map((v) => ({ v, l: v })) },
      { type: "long", key: "day", label: "Describe a sample day", hint: "A few sentences is fine.", max: 2000 },
    ] },
    { key: "documents", title: "Documents", items: [
      { type: "file", key: "dd214", label: "Sample document", required: true, accept: "any", hint: "Cover any Social Security number before you upload." },
      { type: "file", key: "photo", label: "Sample photo", accept: "photo" },
    ] },
    { key: "fee", title: "Fee", items: [
      { type: "note", title: "Sample fee: $350", body: [{ p: "Nothing is charged here. Type SAMPLE to try a waiver code." }] },
      { type: "text", key: "waiverCode", label: "Fee waiver code (optional)", max: 32 },
      { type: "agree", key: "coverFee", label: "Yes, add $10.79 to cover the card fee" },
    ] },
    { key: "agreements", title: "Agreements", items: [
      { type: "note", title: "Sample release", legal: true, body: [{ p: "Sample agreement text. " }, { p: "Read more on the [WCF website](https://warriorschoice.org)." }] },
      { type: "agree", key: "certify", label: "I agree to the sample release.", required: true },
      { type: "text", key: "signedName", label: "Type your full legal name to sign", required: true, max: 150, auto: "name" },
    ] },
  ],
};

interface Kept { status: AppState["status"]; answers: Answers; files: AppState["files"]; ref: string | null; stuck: string | null; rev: string | null; at: string }
const drafts = new Map<string, Kept>();
/** A sample person with an application saved and not sent. */
export const sampleStarted = (contactId: string): boolean => ["draft", "paying"].includes(drafts.get(contactId)?.status ?? "");

export function mockApplications(contactId: string): Applications {
  const get = (): Kept => drafts.get(contactId) ?? { status: contactId === SAMPLE_APPROVED ? "submitted" : "none", answers: {}, files: [], ref: null, stuck: null, rev: null, at: new Date().toISOString() };
  const put = (change: Partial<Kept>): AppState => {
    drafts.set(contactId, { ...get(), at: new Date().toISOString(), ...change });
    return read();
  };
  const read = (): AppState => {
    const k = get();
    return {
      status: k.status, answers: k.answers, files: k.files, draftId: k.status === "none" ? null : "a0XSAMPLE000000001", paymentRef: k.ref, stuckSince: k.stuck,
      savedOn: k.status === "none" ? null : k.at, rev: k.rev, sentOn: k.status === "submitted" ? k.at : null, again: false,
      me: { firstName: "Sample", lastName: "Member", email: "sample.member@example.org", phone: "(555) 010-0100" },
    };
  };
  const open = (w: AppWindow) => {
    if (get().status === "paying") throw new Refused("paying");
    if (get().status === "submitted") throw new Refused("already");
    if (!newestIn(w, get().rev)) throw new Refused("changed");
    return { rev: `${w.tab ?? "page"}.${Date.now()}` };
  };
  const sent = () => put({ status: "submitted", answers: {}, files: [], ref: null, stuck: null });
  // Signing as "Sample Refused" shows a refusal before anything is sent or paid, "Sample Unsaved" one that names no question, and "Sample Stuck" a paid application that won't save.
  const signs = (name: string, a: Answers = get().answers) => a.signedName === name;
  const taken = (s: Signed) => {
    if (signs("Sample Refused", s.answers)) throw new Refused("cant_save", ["phone"], "Sample refusal: Mobile Phone");
    if (signs("Sample Unsaved", s.answers)) throw new Refused("cant_save", [], "Sample refusal");
  };
  return {
    form: async () => FORM,
    state: async () => read(),
    save: async (answers, w) => put({ ...open(w), status: "draft", answers }),
    addFile: async (slot, type, data, w) => {
      const mark = open(w);
      return put({ ...mark, status: "draft", files: [...get().files.filter((f) => f.slot !== slot), { slot, type, size: data.byteLength }] });
    },
    removeFile: async (slot, w) => put({ ...open(w), files: get().files.filter((f) => f.slot !== slot) }),
    discard: async (w) => { open(w); drafts.delete(contactId); return read(); },
    waiver: async (code) => (code.toUpperCase() === "SAMPLE" ? "valid" : "invalid"),
    trial: async (s) => taken(s),
    stuck: async () => put({ stuck: get().stuck ?? new Date().toISOString() }),
    refused: async () => read(),
    pay: async (s: Signed, ref) => put({ status: "paying", answers: s.answers, ref, rev: `page.${Date.now()}` }),
    unpay: async () => put({ status: "draft", ref: null }),
    submitFree: async (s) => { if (String(s.answers.waiverCode).toUpperCase() !== "SAMPLE") throw new Refused("waiver_refused"); taken(s); return sent(); },
    submitPaid: async () => { if (signs("Sample Stuck")) throw new Refused("cant_save", [], "Sample refusal"); return sent(); },
  };
}

/** A pretend card page: it goes straight back to the app, already "paid". No request leaves this machine. */
const pages = new Map<string, Checkout>();
export function mockPayments(origin: string): Payments {
  const find = (id: string): Checkout => pages.get(id) ?? { id, status: "expired", paid: false, url: null, cents: 0, usd: true, live: false, reference: null, charge: null, email: null };
  return {
    live: false,
    create: async (p) => {
      const id = `cs_test_sample${Date.now()}`;
      const page: Checkout = { id, status: "open", paid: false, url: `${origin}/member/apply?pay=back`, cents: p.lines.reduce((n, l) => n + l.cents, 0), usd: true, live: false, reference: p.reference, charge: "ch_sample", email: null };
      pages.set(id, { ...page, status: "complete", paid: true, url: null });
      return page;
    },
    get: async (id) => find(id),
    expire: async () => false,
  };
}
