// SAMPLE data for the "Where people drop off" page (DEV_MOCK=1 on localhost, and the "sample figures" button in a
// sandbox). Every figure is made up: a list of made-up people is drawn from a fixed random series, then counted with the
// same rules as WCF_AppPath in Salesforce.

import { DOG_LEGS, DOG_STEPS, KINDS, MIN_GROUP, PATH_LEGS, PATH_STEPS, WINDOWS, type WindowKey } from "../src/lib/path";
import type { PointKey } from "../src/lib/progress";
import { mayTake, type TrackKey } from "../src/lib/tracks";

/** One made-up person or application: how many days ago each step was reached (the first is when they asked). */
interface Walk { ago: (number | null)[]; step: number; stopped: boolean }
type Later = Exclude<PointKey, "latest">;

const SPAN: Record<WindowKey, number> = { all: Infinity, y1: 365, h1: 182, d90: 90 };
const AFTER: Record<Later, number> = { end: 0, d30: 30, d60: 60, m3: 91, m6: 182, m12: 365, m18: 548, m24: 730 };
/** The same made-up classes as on Participant progress, and one that hasn't begun. A class runs 42 days. */
const CLASSES: { name: string; began: number; seats: number; placed: number; left: number; done: Partial<Record<Later, number>> }[] = [
  { name: "Cohort 6 (sample, not begun)", began: -34, seats: 15, placed: 9, left: 0, done: {} },
  { name: "Cohort 5 (sample, in progress)", began: 16, seats: 15, placed: 13, left: 1, done: {} },
  { name: "Cohort 3", began: 120, seats: 15, placed: 14, left: 2, done: { end: 13, d30: 11, d60: 7 } },
  { name: "Cohort 2", began: 290, seats: 15, placed: 13, left: 3, done: { end: 12, d30: 10, d60: 9, m3: 8, m6: 6 } },
  { name: "Cohort 1", began: 470, seats: 14, placed: 12, left: 1, done: { end: 11, d30: 10, d60: 9, m3: 9, m6: 8, m12: 4 } },
];
/** Requests per kind: how many, and how long staff typically take (hours). The newest few are still waiting. */
const REQUESTS: Record<string, [n: number, hours: number, waiting: number]> = {
  "New Interest": [58, 20, 4], "Service Dog Application": [21, 52, 3], "Call Request": [17, 7, 1], "Website Inquiry": [12, 30, 2], "Partnership Inquiry": [6, 110, 4], "Volunteer Application": [3, 40, 0],
};

const ymd = (daysAgo: number) => new Date(Date.now() - daysAgo * 86_400_000).toISOString().slice(0, 10);
const enough = (n: number) => (n === 0 || n >= MIN_GROUP ? n : null);
const at = (values: number[], share: number) => [...values].sort((a, b) => a - b)[Math.round((values.length - 1) * share)];

/** A fixed series, so the sample page always looks the same. */
function series(seed: number): (from: number, to: number) => number {
  let s = seed;
  return (from, to) => { s = (s * 48271) % 2147483647; return from + Math.floor((s / 2147483647) * (to - from + 1)); };
}

function windows(everyone: Walk[], steps: readonly { key: string }[], legs: { key: string; from: number; to: number }[], waitFrom: (number | null)[]) {
  return WINDOWS.map(({ key }) => {
    const mine = everyone.filter((w) => w.ago[0]! <= SPAN[key]);
    if (mine.length < MIN_GROUP) return { window: key, total: enough(mine.length) };
    return {
      window: key, total: mine.length,
      steps: steps.map((s, i) => {
        const here = i === steps.length - 1 ? [] : mine.filter((w) => w.step === i);
        const waits = here.flatMap((w) => { const from = waitFrom[i]; const d = w.stopped || from === null ? null : w.ago[from]; return d !== null && d >= 0 ? [d] : []; });
        const say = waits.length >= MIN_GROUP;
        return {
          key: s.key, reached: mine.filter((w) => w.step >= i).length, waiting: here.filter((w) => !w.stopped).length, stopped: here.filter((w) => w.stopped).length,
          waitDays: say ? at(waits, 0.5) : null, overMonth: say ? waits.filter((d) => d > 30).length : null,
        };
      }),
      legs: legs.map((l) => {
        const days = mine.flatMap((w) => { const a = w.ago[l.from], b = w.ago[l.to]; return a != null && b != null && a >= b && b >= 0 ? [a - b] : []; });
        return days.length >= MIN_GROUP ? { key: l.key, n: days.length, low: at(days, 0.25), median: at(days, 0.5), high: at(days, 0.75) } : { key: l.key, n: enough(days.length) };
      }),
    };
  });
}

function quarters(everyone: Walk[]) {
  const now = new Date();
  return Array.from({ length: 8 }, (_, i) => {
    const day = (back: number) => new Date(Date.UTC(now.getUTCFullYear(), 3 * Math.floor(now.getUTCMonth() / 3) - 3 * back, 1)).toISOString().slice(0, 10);
    const mine = everyone.filter((w) => { const d = ymd(w.ago[0]!); return d >= day(i) && d < day(i - 1); });
    return { starts: day(i), n: enough(mine.length), ...(mine.length >= MIN_GROUP ? { reached: PATH_STEPS.map((_, s) => mine.filter((w) => w.step >= s).length) } : {}) };
  });
}

function samplePeople(rnd: ReturnType<typeof series>): Walk[] {
  const out: Walk[] = [];
  const add = (step: number, stopped: boolean, asked: number, intake: number | null = null, began: number | null = null, ended: number | null = null) =>
    out.push({ step, stopped, ago: [asked, step >= 1 ? Math.max(0, asked - rnd(0, 1)) : null, intake, began, ended] });
  for (const c of CLASSES) for (let i = 0; i < c.placed + c.left; i++) {
    const intake = Math.max(1, c.began) + rnd(6, 58), asked = intake + rnd(1, 21), over = c.began >= 42;
    if (i < c.placed) add(over ? 4 : 3, false, asked, intake, c.began, over ? c.began - 42 : null); else add(3, true, asked, intake, null);
  }
  for (let i = 0; i < 5; i++) add(0, true, rnd(40, 500));
  for (let i = 0; i < 2; i++) add(0, false, rnd(0, 3));
  for (let i = 0; i < 29; i++) add(1, true, rnd(34, 520));
  for (let i = 0; i < 8; i++) add(1, false, rnd(2, 29));
  for (let i = 0; i < 7; i++) { const asked = rnd(70, 480); add(2, true, asked, asked - rnd(1, 20)); }
  for (let i = 0; i < 6; i++) { const intake = rnd(3, 52); add(2, false, intake + rnd(1, 14), intake); }
  return out;
}

function sampleDogs(rnd: ReturnType<typeof series>): Walk[] {
  const out: Walk[] = [];
  const plan: [step: number, stopped: boolean, n: number, from: number, to: number][] = [[0, false, 6, 3, 120], [0, true, 3, 60, 400], [1, false, 7, 8, 110], [1, true, 4, 90, 420], [2, false, 3, 60, 200], [2, true, 2, 150, 430], [3, false, 2, 120, 240], [4, false, 6, 260, 500]];
  for (const [step, stopped, n, from, to] of plan) for (let i = 0; i < n; i++) {
    const started = rnd(from, to), sent = step ? Math.max(1, started - rnd(1, 24)) : null;
    out.push({ step, stopped, ago: [started, sent, null, null, step === 4 ? Math.max(1, sent! - rnd(120, 230)) : null] });
  }
  return out;
}

/** On a track: only the parts and the requests Salesforce lets that track read. */
export function samplePath(track: TrackKey | null = null): unknown {
  const rnd = series(20261223);
  const people = samplePeople(rnd), dogs = sampleDogs(rnd);

  const requests = KINDS.flatMap(({ key }) => {
    const [n, hours, waiting] = REQUESTS[key];
    return Array.from({ length: n }, (_, i) => ({ kind: key, ago: i < waiting ? rnd(0, 6) : rnd(1, 300), hours: i < waiting ? null : Math.round((hours * rnd(10, 100) * rnd(20, 100)) / 3000) }));
  });
  const may = (part: "resiliency" | "k9") => track === null || track === part;
  const kinds = (key: WindowKey) => KINDS.filter((k) => mayTake(track, k.key)).flatMap(({ key: kind }): unknown[] => {
    const mine = requests.filter((r) => r.kind === kind && r.ago <= SPAN[key]), n = mine.length;
    if (n < MIN_GROUP) return n ? [{ kind, n: null }] : [];
    const tried = mine.flatMap((r) => (r.hours === null ? [] : [r.hours])).sort((a, b) => a - b);
    const within = (from: number, to: number) => tried.filter((h) => h >= from && h < to).length;
    return [{ kind, n, buckets: [within(0, 24), within(24, 72), within(72, 168), within(168, Infinity), n - tried.length], halfHours: tried[Math.floor((n + 1) / 2) - 1] ?? null }];
  });

  const sent = CLASSES.flatMap((c) => (Object.keys(c.done) as Later[]).map((point) => ({ point, asked: c.placed, done: c.done[point]!, ago: c.began - 42 - AFTER[point] })));
  const points = (key: WindowKey) => (Object.keys(AFTER) as Later[]).flatMap((point) => {
    const mine = sent.filter((s) => s.point === point && s.ago <= SPAN[key]), sum = (k: "asked" | "done") => mine.reduce((t, s) => t + s[k], 0);
    // The newest class still has time to answer.
    return mine.length ? [{ point, asked: sum("asked"), done: sum("done"), lapsed: mine.filter((s) => s.ago > 21).reduce((t, s) => t + s.asked - s.done, 0), days: { end: 1, d30: 3, d60: 4, m3: 4, m6: 6, m12: 5, m18: 5, m24: 5 }[point] }] : [];
  });

  return {
    asOf: new Date().toISOString(), minGroup: MIN_GROUP, testPeople: false,
    path: { available: may("resiliency"), windows: windows(people, PATH_STEPS, [[0, 1], [0, 2], [2, 3], [3, 4], [0, 3]].map(([from, to], i) => ({ key: PATH_LEGS[i].key, from, to })), [0, 1, 2, null, null]), quarters: quarters(people), noForm: 7 },
    followUps: { available: true, windows: WINDOWS.map(({ key }) => ({ window: key, kinds: kinds(key) })) },
    checkIns: { available: may("resiliency"), windows: WINDOWS.map(({ key }) => ({ window: key, points: points(key) })) },
    seats: {
      available: may("resiliency"), openSeats: 6, waiting: people.filter((w) => w.step === 2 && !w.stopped).length,
      classes: CLASSES.map((c) => ({ name: c.name, starts: ymd(c.began), state: c.began < 0 ? "planned" : c.began < 42 ? "running" : "finished", capacity: c.seats, filled: c.placed, finished: c.began >= 42 ? c.placed : 0, left: c.left })),
    },
    dogs: { available: may("k9"), windows: windows(dogs, DOG_STEPS, [[0, 1], [1, 4]].map(([from, to], i) => ({ key: DOG_LEGS[i].key, from, to })), [0, 1, 1, 1, null]), unknownStage: null },
  };
}
