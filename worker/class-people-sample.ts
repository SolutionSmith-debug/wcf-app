// Made-up people in a made-up class for the class dashboard, on localhost with DEV_MOCK=1. Every name, word and number is invented.

import { sampleBuddies } from "./buddies-sample";
import { sampleDay } from "./member-events";
import { mockCheckin } from "./checkin-mock";
import { mockScores } from "./mock";
import { SalesforceError } from "./salesforce";

const CLASSES = ["a0YSAMPLE000007", "a0YSAMPLE000005", "a0YSAMPLE000004", "a0YSAMPLE000006"];
/** The class dashboard opens on the one that is under way, so there is something to read. */
const FIRST = "a0YSAMPLE000005";

interface Told {
  nights: string; intake: number | null;
  asked?: [week: number, daysAgo: number, text: string, answer?: string][];
  wrote?: [week: number, daysAgo: number, kind: "Note" | "Thought" | "Answer", text: string, about?: string][];
  notes?: [daysAgo: number, tookPart: string | null, text: string | null, from?: string][];
}
const TITLES = ["Getting started on the trail", "Reading the map", "Packing light", "Weather and pace", "Rest stops", "Helping your group", "The way home"];
/** nights: P came, p part, A missed, M missed and made up, O make-up open, - still ahead. */
const TOLD: Record<string, Told> = {
  "Jordan Reyes": {
    nights: "PPPP---", intake: 34,
    asked: [[4, 2, "Is it better to stop early or push on to the next marker when I'm tired?"], [2, 16, "Where can I get a paper copy of the map?", "Ask at the start of the next class and we'll hand you one."]],
    wrote: [[4, 2, "Answer", "Slowed down at the second hill and told my buddy why.", "What did you do differently this week?"], [3, 9, "Thought", "Packing the night before made the morning a lot calmer.", "How I'll use this"], [1, 23, "Note", "Boots, water, map. Call my buddy on Sundays."]],
    notes: [[2, "Took a strong part", "Offered to go first in the group exercise."]],
  },
  "Alex Porter": { nights: "PMPP---", intake: 31, asked: [[3, 8, "Do we have to share our packing list with everyone?"]], wrote: [[3, 8, "Note", "Try the lighter pack next time."]] },
  "Casey Nolan": { nights: "PPOp---", intake: 36, notes: [[9, "Needs more support to take part", "Prefers the chat to speaking. Ask by name and give a minute."]] },
  "Drew Hale": { nights: "PPPP---", intake: 29, wrote: [[2, 15, "Thought", "The map key was hard to read on my phone.", "What was unclear"]] },
  "Jamie Lund": { nights: "PPPA---", intake: null },
};
const NOTHING: Told = { nights: "-------", intake: 12 };
const STATE: Record<string, string> = { P: "present", p: "partial", A: "absent", M: "absent", O: "absent", "-": "upcoming" };

type Seat = { id: string; name: string; team: string | null; group: string | null };
const told = (p: Seat): Told => TOLD[p.name] ?? NOTHING;
const personId = (p: Seat): string => `003SAMPLE${p.id.slice(-7)}`;
const intakeOn = (p: Seat): string | null => { const d = told(p).intake; return d === null ? null : sampleDay(-d); };
const buddiesOf = (p: Seat, all: Seat[]): string[] => (p.group ? all.filter((x) => x.group === p.group && x.id !== p.id).map((x) => x.name) : []);

/** The made-up person with a high-risk follow-up open. */
const RISK = "Casey Nolan";

export function samplePeople(id: string | null): unknown {
  const b = sampleBuddies(id ?? FIRST);
  return {
    asOf: new Date().toISOString(), classes: CLASSES.map((k) => sampleBuddies(k).cohort), cohort: b.cohort, attendance: true, scores: true,
    people: b.people.map((p) => {
      const t = told(p), n = (of: RegExp) => [...t.nights].filter((x) => of.test(x)).length;
      return {
        id: p.id, name: p.name, own: false, team: p.team, buddies: buddiesOf(p, b.people), attended: n(/P/), madeUp: n(/M/), missed: n(/[ApO]/), intakeOn: intakeOn(p),
        asked: t.asked?.length ?? 0, waiting: t.asked?.filter((q) => !q[3]).length ?? 0, wrote: t.wrote?.length ?? 0, notes: t.notes?.length ?? 0, highRisk: p.name === RISK,
      };
    }),
  };
}
function find(id: string) {
  for (const k of CLASSES) {
    const b = sampleBuddies(k), p = b.people.find((x) => x.id === id);
    if (p) return { b, p };
  }
  throw new SalesforceError("not_found", "not found");
}
export function samplePerson(id: string): unknown {
  const { b, p } = find(id), t = told(p);
  const row = (kind: number, i: number) => `a0XSAMPLE${id.slice(-3)}${kind}${String(i).padStart(3, "0")}`;
  return {
    asOf: new Date().toISOString(), id, personId: personId(p), name: p.name, team: p.team, buddies: buddiesOf(p, b.people), cohort: b.cohort, scores: true, intakeOn: intakeOn(p), more: false,
    answers: true, contact: { phone: "(555) 010-0142", email: `${p.name.split(" ")[0].toLowerCase()}@example.org`, stop: false, noEmail: p.name === "Drew Hale", noCalls: false },
    followUps: p.name === RISK ? [{ id: row(4, 0), status: "Pending Outreach", open: true, openedOn: sampleDay(-1), updatedOn: null, with: "Sample Safety Lead" }] : [],
    weeks: [...t.nights].map((x, i) => ({ week: i + 1, state: STATE[x], makeup: x === "M" ? "done" : /[OA]/.test(x) ? "open" : null })),
    questions: (t.asked ?? []).map(([n, ago, text, answer], i) => ({ id: row(1, i), n, title: TITLES[n - 1], text, on: sampleDay(-ago), answered: !!answer, answer: answer ?? null })),
    written: (t.wrote ?? []).map(([n, ago, kind, text, about], i) => ({ id: row(2, i), n, title: TITLES[n - 1], text, on: sampleDay(-ago), kind, topic: kind === "Thought" ? about : null, asked: kind === "Answer" ? about : null })),
    notes: (t.notes ?? []).map(([ago, tookPart, text, from], i) => ({ id: row(3, i), tookPart, text, by: "Sample Staff", on: sampleDay(-ago), from: from ?? null })),
  };
}
export function sampleCheckins(id: string): unknown {
  const { p } = find(id), on = intakeOn(p), rows = mockScores("003SAMPLE0000001").rows as Record<string, unknown>[];
  return { asOf: new Date().toISOString(), id, person: { id: personId(p), name: p.name }, rows: on ? rows : [] };
}
/** Made-up answers to the made-up questions of the sample check-in. */
export function sampleAnswers(id: string): unknown {
  const { p } = find(id), parts = mockCheckin(id).sections as { key: string; title: string; ask: string; choices: { value: number; label: string }[]; items: string[] }[];
  return {
    asOf: new Date().toISOString(), id, person: { id: personId(p), name: p.name },
    parts: !intakeOn(p) ? [] : parts.map((s) => ({ key: s.key, title: s.title, ask: s.ask, items: s.items.map((text, i) => {
      const c = i === 4 ? null : s.choices[(i * 2 + 1) % s.choices.length];
      return { n: i + 1, text, value: c?.value ?? null, label: c?.label ?? null };
    }) })),
  };
}
export function sampleIntake(id: string): unknown {
  const { p } = find(id), on = intakeOn(p), rows = mockScores("003SAMPLE0000001").rows as Record<string, unknown>[];
  return { asOf: new Date().toISOString(), id, person: { id: personId(p), name: p.name }, rows: on ? rows.filter((r) => r.wave === "Baseline").map((r) => ({ ...r, on })) : [] };
}
