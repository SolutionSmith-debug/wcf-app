import { json } from "./member-helpers";
import type { Answers, FormDef } from "../src/lib/form";

export const SF = "https://example--sandbox.sandbox.my.salesforce.com";
export const DRAFT_ID = "a0XWK0000000DRAFT1";

/** A small made-up form with one of everything that matters. */
export const FORM: FormDef = {
  version: "t1", title: "Test form", fee: { cents: 35000, coverCents: 1079, name: "Test fee", coverName: "Test card fee" },
  sections: [
    { key: "a", title: "A", items: [
      { type: "note", body: [{ p: "Hello" }] },
      { type: "text", key: "name", label: "Name", required: true, max: 10 },
      { type: "choice", key: "pets", label: "Pets", required: true, options: [{ v: "Yes", l: "Yes" }, { v: "No", l: "No" }] },
      { type: "choice", key: "bites", label: "Bites", options: [{ v: "Yes", l: "Yes" }, { v: "No", l: "No" }], when: { key: "pets", is: "Yes" } },
      { type: "long", key: "why", label: "Why", required: true, when: { key: "bites", is: ["Yes"] } },
      { type: "group", key: "dogs", label: "Dog", add: "Add", max: 2, when: { key: "pets", is: "Yes" }, items: [{ type: "text", key: "name", label: "Name", required: true }] },
      { type: "multi", key: "tasks", label: "Tasks", options: [{ v: "x", l: "X" }, { v: "y", l: "Y" }] },
      { type: "date", key: "dob", label: "Birthday", past: true },
      { type: "int", key: "weight", label: "Weight", max: 600 },
    ] },
    { key: "b", title: "B", items: [
      { type: "file", key: "dd214", label: "DD-214", required: true, accept: "any" },
      { type: "file", key: "photo", label: "Photo", accept: "photo" },
      { type: "file", key: "petFile", label: "Pet paper", accept: "any", when: { key: "pets", is: "Yes" } },
      { type: "text", key: "waiverCode", label: "Code", max: 32 },
      { type: "agree", key: "coverFee", label: "Cover" },
      { type: "agree", key: "certify", label: "Agree", required: true },
      { type: "text", key: "signedName", label: "Sign", required: true },
    ] },
  ],
};
export const GOOD: Answers = { name: "Ann", pets: "No", certify: true, signedName: "Ann Example" };
export const PDF = new TextEncoder().encode("%PDF-1.7 test");
export const JPG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);

interface Draft { status: "none" | "draft" | "paying" | "submitted"; answers: Record<string, unknown>; files: { slot: string; size: number; type: string }[]; ref: string | null; rev?: string | null; stuck?: string | null; why?: unknown; sent?: unknown; again?: boolean }
/** Stands in for WCF_MemberApplication, keyed by Contact like the real one. */
export class FakeSalesforce {
  drafts = new Map<string, Draft>();
  calls: { op: string; contact: string | null; body: Record<string, unknown> | null }[] = [];
  /** Answer about this Contact whoever was asked for. */
  lie: string | null = null;
  waiver = "valid";
  /** Salesforce won't take the application: the answer it gives when it is tried, and when it is sent. */
  refuses: Record<string, unknown> | null = null;
  /** The trial can't see everything: refuse only once it is paid. */
  refusesTrial = true;
  saves = 0;
  of(contact: string): Draft {
    let d = this.drafts.get(contact);
    if (!d) this.drafts.set(contact, (d = { status: "none", answers: {}, files: [], ref: null }));
    return d;
  }
  answer(u: URL, init?: RequestInit): Response | undefined {
    if (u.href === `${SF}/services/oauth2/token`) return json({ access_token: "svc-1" });
    const op = /^\/services\/apexrest\/wcfmemberapply\/v1\/(\w+)$/.exec(u.pathname)?.[1];
    if (!op) return undefined;
    const body = typeof init?.body === "string" ? (JSON.parse(init.body) as Record<string, unknown>) : null;
    const contact = (body?.contact as string | undefined) ?? u.searchParams.get("contact");
    this.calls.push({ op, contact, body });
    if (op === "form") return json(FORM);
    if (op === "paying") return json({ items: [...this.drafts].filter(([, d]) => d.status === "paying").map(([contactId, d]) => ({ contactId, ref: d.ref })), stuck: [...this.drafts.values()].flatMap((d) => (d.status === "paying" && d.stuck ? [d.stuck] : [])), refused: [...this.drafts.values()].flatMap((d) => (d.status === "draft" && d.stuck ? [d.stuck] : [])) });
    if (!contact) return json({ error: "bad_id" }, 400);
    const d = this.of(contact);
    if (op === "waiver") return json({ contactId: this.lie ?? contact, waiver: this.waiver });
    // The same rule as WCF_MemberApplication.Window.
    const change = ["save", "file", "remove", "discard"].includes(op);
    const tab = (body?.tab as string | null | undefined) ?? u.searchParams.get("tab"), seen = (body?.seen as string | null | undefined) ?? u.searchParams.get("seen");
    if (change && (d.status === "paying" || d.status === "submitted")) return json({ error: d.status === "paying" ? "paying" : "already" }, 409);
    if (change && tab && (d.rev ?? null) !== seen && !d.rev?.startsWith(`${tab}.`)) return json({ error: "changed" }, 409);
    if ((op === "pay" || op === "submit") && body && "rev" in body && body.rev !== (d.rev ?? null)) return json({ error: "changed" }, 409);
    if (change || op === "pay") d.rev = `${tab ?? "page"}.${++this.saves}`;
    if (op === "save") {
      Object.assign(d, { status: "draft", answers: body!.answers });
    }
    if (op === "file") Object.assign(d, { status: "draft", files: [...d.files.filter((f) => f.slot !== u.searchParams.get("slot")), { slot: u.searchParams.get("slot"), type: u.searchParams.get("type"), size: (init!.body as Uint8Array).byteLength }] });
    if (op === "remove") d.files = d.files.filter((f) => f.slot !== body!.slot);
    if (op === "discard") this.drafts.delete(contact);
    if (op === "pay") Object.assign(d, { status: "paying", answers: body!.answers, ref: body!.ref, stuck: null });
    if (op === "unpay" && d.ref === body!.ref) Object.assign(d, { status: "draft", ref: null });
    if (op === "try" && this.refuses && this.refusesTrial) return json(this.refuses, 409);
    if (op === "stuck" && d.status === "paying" && d.ref === body!.ref) Object.assign(d, { stuck: d.stuck ?? new Date().toISOString(), why: body!.why });
    if (op === "refused" && d.status === "draft") Object.assign(d, { stuck: d.stuck ?? new Date().toISOString(), why: body!.why });
    if (op === "submit") {
      if (this.refuses) return json(this.refuses, 409);
      const pay = body!.payment as { ref: string } | undefined;
      if (pay ? pay.ref !== d.ref : this.waiver !== "valid") return json({ error: pay ? "payment_mismatch" : "waiver_refused" }, 409);
      Object.assign(d, { status: "submitted", sent: body, answers: {}, files: [], ref: null, stuck: null });
    }
    return json(this.state(contact));
  }
  state(contact: string) {
    const d = this.of(contact), open = d.status === "draft" || d.status === "paying";
    return {
      contactId: this.lie ?? contact, status: d.status, answers: open ? { ...d.answers, _sign: { ip: "leak" } } : {}, files: open ? d.files : [], draftId: open ? DRAFT_ID : null,
      paymentRef: d.status === "paying" ? d.ref : null, stuckSince: d.status === "paying" ? d.stuck ?? null : null, savedOn: open ? "2026-12-21T20:00:00Z" : null, rev: open ? d.rev ?? null : null, sentOn: d.status === "submitted" ? "2026-12-21T21:00:00Z" : null, again: d.status !== "submitted" && d.again === true,
      stage: "staff leak", me: { firstName: contact, lastName: "Example", email: "ann@example.org", phone: null, notes: "staff leak" },
    };
  }
}

/** Stands in for Stripe Checkout. */
export class FakeStripe {
  sessions = new Map<string, Record<string, unknown>>();
  seen: { method: string; path: string; form: URLSearchParams | null; key: string | null; auth: string | null }[] = [];
  answer(u: URL, init?: RequestInit): Response | undefined {
    if (u.hostname !== "api.stripe.com") return undefined;
    const h = new Headers(init?.headers), form = typeof init?.body === "string" ? new URLSearchParams(init.body) : null;
    this.seen.push({ method: init?.method ?? "GET", path: u.pathname, form, key: h.get("Idempotency-Key"), auth: h.get("Authorization") });
    const [, id, expire] = /^\/v1\/checkout\/sessions(?:\/(\w+))?(\/expire)?$/.exec(u.pathname) ?? [];
    if (!id) {
      const made = `cs_test_${String(this.sessions.size + 1).padStart(12, "0")}`;
      const cents = [0, 1].reduce((n, i) => n + Number(form!.get(`line_items[${i}][price_data][unit_amount]`) ?? 0), 0);
      this.sessions.set(made, { id: made, status: "open", payment_status: "unpaid", url: `https://checkout.stripe.com/c/pay/${made}`, amount_total: cents, currency: "usd", livemode: false, client_reference_id: form!.get("client_reference_id") });
      return json(this.sessions.get(made));
    }
    const s = this.sessions.get(id);
    if (!s) return json({ error: { type: "invalid_request_error" } }, 404);
    if (expire) {
      if (s.status !== "open") return json({ error: { type: "invalid_request_error" } }, 400);
      Object.assign(s, { status: "expired", url: null });
    }
    return json(s);
  }
  pay(id: string, over: Record<string, unknown> = {}) {
    Object.assign(this.sessions.get(id)!, { status: "complete", payment_status: "paid", url: null, payment_intent: { latest_charge: "ch_1" }, customer_details: { email: "payer@example.org" } }, over);
  }
}
