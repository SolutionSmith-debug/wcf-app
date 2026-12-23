// SAMPLE data for the Participant progress page (DEV_MOCK=1 on localhost only). Every figure is made up: a small made-up
// class list is drawn from a fixed random series, then added up with the same rules as WCF_AppProgress in Salesforce.

import { AREAS, MIN_GROUP, POINTS, type AreaKey, type PointKey } from "../src/lib/progress";

type Later = Exclude<PointKey, "latest">;
const ymd = (daysAgo: number) => new Date(Date.now() - daysAgo * 86_400_000).toISOString().slice(0, 10);

/** People in each made-up class, how many did each check-in, and how much the course moved them (1 = typical). */
const CLASSES: { id: string; name: string; startedAgo: number; finished: boolean; people: number; dogs: number; done: Partial<Record<Later, number>>; pull: number }[] = [
  { id: "a0YSAMPLE000005", name: "Cohort 5 (sample, in progress)", startedAgo: 16, finished: false, people: 13, dogs: 0, done: {}, pull: 0 },
  { id: "a0YSAMPLE000003", name: "Cohort 3", startedAgo: 120, finished: true, people: 14, dogs: 1, done: { end: 13, d30: 11, d60: 7 }, pull: 0.72 },
  { id: "a0YSAMPLE000002", name: "Cohort 2", startedAgo: 290, finished: true, people: 13, dogs: 5, done: { end: 12, d30: 10, d60: 9, m3: 8, m6: 6 }, pull: 1.2 },
  { id: "a0YSAMPLE000001", name: "Cohort 1", startedAgo: 470, finished: true, people: 12, dogs: 6, done: { end: 11, d30: 10, d60: 9, m3: 9, m6: 8, m12: 4 }, pull: 1 },
];
/** Where people start (average, spread) and how far the course moves them. */
const START: Record<AreaKey, [mean: number, spread: number, move: number]> = {
  pcl5: [46, 12, -15], who5: [36, 13, 17], cdrisc: [23, 5, 5], ders: [52, 10, -9], cope: [0.1, 0.5, 0.5], mspss: [4.2, 0.9, 0.4], gad2: [3.6, 1.2, -1.1], gad7: [12, 3.5, -4],
};
const HOLD: Record<Later, number> = { end: 0.7, d30: 1, d60: 0.82, m3: 0.95, m6: 1.1, m12: 1, m18: 1, m24: 1 };

/** A fixed series, so the sample page always looks the same. */
function series(seed: number): () => number {
  let s = seed;
  return () => { s = (s * 48271) % 2147483647; return s / 2147483647; };
}

interface Sum { n: number; start: number; now: number; better: number }

export function sampleProgress(): unknown {
  const rnd = series(20261223);
  const bell = () => (rnd() + rnd() + rnd() + rnd() - 2) * 1.7;
  const sums = new Map<string, Sum>();
  const later = new Map<string, number>();
  const sum = (k: string) => sums.get(k) ?? sums.set(k, { n: 0, start: 0, now: 0, better: 0 }).get(k)!;

  for (const c of CLASSES) for (let i = 0; i < c.people; i++) {
    const dog = i < c.dogs, person = bell();
    const did = (Object.keys(c.done) as Later[]).filter((p) => i < c.done[p]!);
    const groups = ["all", c.id, dog ? "dog" : "nodog"];
    if (did.length) for (const g of groups) later.set(g, (later.get(g) ?? 0) + 1);
    for (const a of AREAS) {
      const [mean, spread, move] = START[a.key];
      const fit = (v: number) => Number(Math.min(a.max, Math.max(a.min, v)).toFixed(a.digits));
      const start = fit(mean + spread * (0.6 * person * (a.higherIsBetter ? -1 : 1) + 0.6 * bell()));
      const pull = a.key === "mspss" && c.id === "a0YSAMPLE000003" ? -0.5 : c.pull;   // one figure that went the wrong way
      did.forEach((p, k) => {
        const now = fit(start + move * pull * HOLD[p] * (dog ? 1.25 : 0.95) + Math.abs(move) * 0.9 * bell());
        for (const g of groups) for (const at of k === did.length - 1 ? [p, "latest"] : [p]) {
          const s = sum(`${g}|${a.key}|${at}`);
          s.n++; s.start += start; s.now += now;
          if (a.higherIsBetter ? now > start : now < start) s.better++;
        }
      });
    }
  }

  const cells: unknown[] = [];
  for (const a of AREAS) for (const p of POINTS) {
    const n = (g: string) => sums.get(`${g}|${a.key}|${p.key}`)?.n ?? 0;
    const give = new Set(CLASSES.map((c) => c.id).filter((id) => n(id) >= MIN_GROUP));
    let hidden = CLASSES.reduce((t, c) => t + (give.has(c.id) ? 0 : n(c.id)), 0);
    while (hidden > 0 && hidden < MIN_GROUP && give.size) {
      const small = [...give].reduce((x, y) => (n(y) < n(x) ? y : x));
      give.delete(small); hidden += n(small);
    }
    if (n("all") >= MIN_GROUP) give.add("all");
    if (n("dog") >= MIN_GROUP && n("nodog") >= MIN_GROUP) give.add("dog").add("nodog");
    for (const g of ["all", "dog", "nodog", ...CLASSES.map((c) => c.id)]) {
      const s = sums.get(`${g}|${a.key}|${p.key}`);
      if (!s) continue;
      cells.push(give.has(g)
        ? { group: g, area: a.key, point: p.key, few: false, n: s.n, start: Number((s.start / s.n).toFixed(a.digits)), now: Number((s.now / s.n).toFixed(a.digits)), better: s.better }
        : { group: g, area: a.key, point: p.key, few: true });
    }
  }

  const people = (f: (c: (typeof CLASSES)[number]) => number) => CLASSES.reduce((t, c) => t + f(c), 0);
  const group = (id: string, kind: string, name: string, started: number, more = {}) => ({ id, kind, name, starts: null, finished: false, started, later: later.get(id) ?? 0, ...more });
  const turnout = CLASSES.flatMap((c) => (Object.keys(c.done) as Later[]).map((p) => ({ group: c.id, point: p, sent: c.people, done: c.done[p]! })));
  const total = (p: Later, k: "sent" | "done") => turnout.filter((t) => t.point === p).reduce((n, t) => n + t[k], 0);
  return {
    asOf: new Date().toISOString(), minGroup: MIN_GROUP, testPeople: false,
    groups: [
      group("all", "all", "Everyone", people((c) => c.people)),
      ...CLASSES.map((c) => group(c.id, "cohort", c.name, c.people, { starts: ymd(c.startedAgo), finished: c.finished })),
      group("dog", "dog", "With a service dog", people((c) => c.dogs)),
      group("nodog", "nodog", "Resiliency Program only", people((c) => c.people - c.dogs)),
    ],
    cells,
    turnout: [...[...new Set(turnout.map((t) => t.point))].map((p) => ({ group: "all", point: p, sent: total(p, "sent"), done: total(p, "done") })), ...turnout],
  };
}
