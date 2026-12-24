import type { IntakeData, PersonRow } from "./types";

/** The steps between the interest form and a class. key is what the address holds (/people?stage=…). */
export const STAGES = [
  { key: "new", block: "interested", label: "Not invited yet", now: "Interest form in, not invited yet", next: "invite them to the intake" },
  { key: "invited", block: "invited", label: "Invited to intake", now: "Invited to intake, not done yet", next: "they do the intake check-in" },
  { key: "done", block: "assessed", label: "Intake done", now: "Intake done, not on the class list yet", next: "put them on the list for a class" },
  { key: "waiting", block: "awaitingCohort", label: "Waiting for a class", now: "Waiting for a class", next: "a seat in a class" },
] as const;
export type StageKey = (typeof STAGES)[number]["key"];
export const stageOf = (x: string | null): StageKey | null => STAGES.find((s) => s.key === x)?.key ?? null;
/** Salesforce sends this many of one stage at most (WCF_AppViews.MAX_ROWS). */
const MOST = 300;

export interface StageRow extends PersonRow { stage: StageKey }
export interface StageCount { key: StageKey; label: string; count: number; more: boolean }

/** Everyone between the interest form and a class, each person once, longest wait first. Someone with no date on file comes last. */
export function stageList(d: IntakeData): { rows: StageRow[]; counts: StageCount[]; closed: string[] } {
  const seen = new Set<string>();
  const rows: StageRow[] = [], counts: StageCount[] = [], closed: string[] = [];
  for (const s of STAGES) {
    const b = d[s.block];
    if (!b) continue;   // a Salesforce that doesn't send this stage yet
    if (!b.available) { closed.push(s.label); continue; }
    const mine = b.rows.filter((r) => !r.personId || !seen.has(r.personId));
    for (const r of mine) { if (r.personId) seen.add(r.personId); rows.push({ ...r, stage: s.key }); }
    counts.push({ key: s.key, label: s.label, count: mine.length, more: b.rows.length >= MOST });
  }
  rows.sort((a, b) => (a.date ?? "9999").localeCompare(b.date ?? "9999"));
  return { rows, counts, closed };
}

export interface RecentRow { personId: string; name: string; form: string | null; intake: string | null }
/** Interest forms and intakes of the last days, one line a person, newest first. */
export function recentList(d: IntakeData): RecentRow[] {
  const by = new Map<string, RecentRow>();
  const add = (r: PersonRow, what: "form" | "intake") => {
    const key = r.personId || `${what}:${r.name}`;
    const row = by.get(key) ?? { personId: r.personId, name: r.name, form: null, intake: null };
    row[what] ??= r.date;
    by.set(key, row);
  };
  for (const r of d.newInterest.rows) add(r, "form");
  for (const r of d.newIntake.rows) add(r, "intake");
  const last = (r: RecentRow) => [r.form ?? "", r.intake ?? ""].sort()[1];
  return [...by.values()].sort((a, b) => last(b).localeCompare(last(a)));
}
