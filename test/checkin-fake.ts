// A stand-in for the Apex class WCF_MemberCheckin, keyed by Contact, so tests can show the Worker asks only
// for the signed-in member's own check-in and refuses answers about anyone else. All wording is made up.
import { SCALES } from "../src/lib/checkin";
import { CONTACT_A, CONTACT_B, json } from "./member-helpers";

const BASE = "/services/apexrest/wcfmembercheckin/v1/";

/** The seven parts as Salesforce sends them, with made-up wording. */
export const sections = () => SCALES.map((s, i) => ({
  key: s.key, title: `Made-up part ${i + 1}`, about: i === 1 ? null : `About made-up part ${i + 1}.`, ask: "Made-up instructions.",
  choices: Array.from({ length: s.high - s.low + 1 }, (_, k) => ({ value: s.low + k, label: `Made-up choice ${k}` })),
  items: Array.from({ length: s.items }, (_, k) => `Made-up question ${k + 1}`),
}));
export const consent = () => ({
  title: "Made-up disclosure", paragraphs: ["Made-up paragraph one.", "Made-up paragraph two."], agree: "Made-up agree.",
  researchTitle: "Made-up research", research: ["Made-up research paragraph."], researchYes: "Made-up yes.", researchNo: "Made-up no.",
  veteran: "Made-up veteran question?", branch: "Made-up branch question?", phone: "Made-up phone label", privacy: "Made-up privacy line.",
  branches: ["Army", "Navy", "Law Enforcement"], needPhone: true,
});

export interface FakeForm { state: "none" | "open" | "received" | "unavailable"; wave?: string; due?: string | null; [k: string]: unknown }

export const ck = {
  forms: {} as Record<string, FakeForm>,
  /** Every draft and submit body Salesforce received, with the route. */
  saves: [] as { route: string; body: Record<string, unknown> }[],
  /** When set, every answer names this Contact instead of the one asked about. */
  lie: null as string | null,
  /** When set, draft and submit answer 400 with this error. */
  refuse: null as string | null,
  asked: [] as string[],
  /** What Salesforce answers for support on a save. */
  support: false as unknown,
};

/** A follow-up open for A (with a saved draft and things a member must never see), the intake open for B. */
export function resetCheckins(): void {
  ck.forms = {
    [CONTACT_A]: {
      state: "open", wave: "3-Month", due: "2027-03-01", intake: false, sections: sections(),
      draft: { step: 2, answers: { pcl5: [4, 3, null], gad7: [1] }, intake: null },
      score: 41, resultId: "a0ZWK0000000LEAKAA", flags: ["High Risk"], staffNote: "staff leak", draftId: "a3CWK0000000LEAKAA",
    },
    [CONTACT_B]: { state: "open", wave: "Baseline", due: null, intake: true, sections: sections(), consent: consent(), draft: null },
  };
  ck.saves = [];
  ck.lie = null;
  ck.refuse = null;
  ck.asked = [];
  ck.support = false;
}

export function checkinFake(u: URL, init?: RequestInit): Response | undefined {
  if (!u.pathname.startsWith(BASE)) return undefined;
  const route = u.pathname.slice(BASE.length);
  const method = init?.method ?? "GET";
  if (method === "GET") {
    if (route !== "form" || [...u.searchParams.keys()].join() !== "contact") return json({ error: "bad_id" }, 400);
    const id = u.searchParams.get("contact")!;
    ck.asked.push(id);
    const f = ck.forms[id];
    return f ? json({ ...f, contactId: ck.lie ?? id }) : json({ error: "not_found" }, 404);
  }
  if ((route !== "draft" && route !== "submit") || u.search) return json({ error: "bad_request" }, 400);
  const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
  const id = String(body.contact);
  ck.asked.push(id);
  const f = ck.forms[id];
  if (!f) return json({ error: "not_found" }, 404);
  if (f.state !== "open" || body.wave !== f.wave) return json({ error: "not_open" }, 409);
  if (ck.refuse) return json({ error: ck.refuse }, 400);
  ck.saves.push({ route, body });
  if (route === "submit") f.state = "received";
  return json({ contactId: ck.lie ?? id, ok: true, state: route === "submit" ? "received" : "open", support: ck.support, draftId: "a3CWK0000000LEAKAA" });
}
