import "../styles/dog-health.css";
import { useId, useState, type FormEvent } from "react";
import { ApiError } from "../lib/api";
import { DOG_NO, HEAT_NOTE_MAX, HEAT_SIGNS, heatNow, isDogNo, nextHeat, spanAround, type Span } from "../lib/dog-health";
import { addDays, monthDay, shortDate, todayEt } from "../lib/format";

/** Why a change to a dog was refused, or what `other` says about any other trouble. */
export const dogError = (other: (e: unknown) => string) => (e: unknown): string =>
  (e instanceof ApiError && isDogNo(e.code) ? DOG_NO[e.code] : e instanceof ApiError && e.code === "bad_details" ? "Check the date and what you typed, then try again." : other(e));

/** The first signs of a heat: the day, what was seen, a note. Handlers and staff use the same form. was = the heat being changed. */
export function HeatForm({ dog, was, busy, onSave, onCancel }: { dog: string; was?: { on: string; signs: string[]; note: string | null }; busy: boolean; onSave: (v: { on: string; signs: string[]; note: string }) => void; onCancel: () => void }) {
  const id = useId();
  const [on, setOn] = useState(was?.on ?? todayEt());
  const [signs, setSigns] = useState<string[]>(was?.signs ?? []);
  const [note, setNote] = useState(was?.note ?? "");
  const save = (e: FormEvent) => { e.preventDefault(); onSave({ on, signs, note }); };
  return (
    <form className="stack" onSubmit={save} aria-label={was ? `Change ${dog}'s heat from ${shortDate(was.on)}` : `Mark a heat for ${dog}`}>
      <div className="field">
        <label htmlFor={`${id}-on`}>Day of the first signs</label>
        <input id={`${id}-on`} type="date" required max={todayEt()} value={on} onChange={(e) => setOn(e.target.value)} />
      </div>
      <fieldset className="signs">
        <legend>What you saw (optional)</legend>
        {HEAT_SIGNS.map((s) => (
          <label key={s}><input type="checkbox" checked={signs.includes(s)} onChange={(e) => setSigns(e.target.checked ? [...signs, s] : signs.filter((x) => x !== s))} />{s}</label>
        ))}
      </fieldset>
      <div className="field">
        <label htmlFor={`${id}-note`}>Note (optional)</label>
        <textarea id={`${id}-note`} rows={2} maxLength={HEAT_NOTE_MAX} value={note} onChange={(e) => setNote(e.target.value)} />
      </div>
      <div className="row-actions">
        <button type="submit" className="btn-red" disabled={busy}>{busy ? "Saving…" : "Save"}</button>
        <button type="button" className="btn-line" disabled={busy} onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

const range = (s: Span) => `${shortDate(s.wideFrom)} to ${shortDate(s.wideTo)}`;
/** Where a dog is today, in one sentence. */
export function heatWords(days: string[], today = todayEt()): string {
  const h = heatNow(days, today);
  if (h.state === "none") return "No heat marked yet.";
  if (h.state === "in") return `In heat since ${shortDate(h.since)}, day ${h.dayNumber}.`;
  const { span } = h.next;
  if (h.state === "past") return `Expected around ${shortDate(span.day)}. None is marked since, so check.`;
  return `${h.state === "soon" ? "Expected about now" : "Next one expected"}: around ${shortDate(span.day)} (${range(span)}).`;
}
/** How the next date was worked out. Always beside it: it is a guess, never advice. */
export function heatWhy(days: string[]): string | null {
  const n = nextHeat(days);
  if (!n) return null;
  return n.own
    ? `Worked out from ${n.gap} days between this dog's own heats, give or take 3 weeks. It's an estimate, not a vet's advice.`
    : "Only one heat to go on, so this uses 7 months, the usual time between heats, give or take 3 weeks. Dogs vary from 4 to 13 months. It's an estimate, not a vet's advice.";
}

/** The year the strip shows: a month back, eleven ahead. */
export const stripYear = (today = todayEt()) => ({ from: addDays(today, -31), to: addDays(today, 334) });
const share = (day: string, from: string, to: string) => ((Date.parse(day) - Date.parse(from)) / (Date.parse(to) - Date.parse(from))) * 100;
function months(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = `${from.slice(0, 7)}-01`; d < to; d = `${addDays(d, 32).slice(0, 7)}-01`) if (d >= from) out.push(d);
  return out;
}

/** One dog's year: what was marked in red, what is expected in grey, two then three weeks either side. */
export function HeatStrip({ days }: { days: string[] }) {
  const today = todayEt(), { from, to } = stripYear(today), next = nextHeat(days);
  const band = (a: string, b: string, kind: string) => {
    const l = Math.max(0, share(a, from, to)), r = Math.min(100, share(b, from, to));
    return r > l ? <i key={`${kind}-${a}`} className={`band ${kind}`} style={{ left: `${l}%`, width: `${r - l}%` }} /> : null;
  };
  const both = (s: Span, kind: string) => [band(s.wideFrom, s.wideTo, `${kind} wide`), band(s.nearFrom, s.nearTo, `${kind} near`)];
  const line = (d: string, kind: string) => (d >= from && d <= to ? <i key={`${kind}-${d}`} className={kind} style={{ left: `${share(d, from, to)}%` }} /> : null);
  return (
    <div className="heat-strip" aria-hidden="true">
      {months(from, to).map((d) => line(d, "month"))}
      {next && both(next.span, "expected")}
      {next && line(next.span.day, "first")}
      {days.map((d) => both(spanAround(d), "marked"))}
      {days.map((d) => line(d, "first"))}
      {line(today, "now")}
    </div>
  );
}
export function HeatMonths() {
  const { from, to } = stripYear();
  return (
    <div className="heat-months" aria-hidden="true">
      {months(from, to).map((d, i) => <span key={d} className={i % 2 ? "odd" : undefined} style={{ left: `${share(d, from, to)}%` }}>{monthDay(d).slice(0, 3)}</span>)}
    </div>
  );
}
export function HeatKey() {
  return (
    <ul className="heat-key" aria-hidden="true">
      <li><i className="marked near" />Marked, 2 weeks either side</li>
      <li><i className="marked wide" />3 weeks either side</li>
      <li><i className="expected near" />Expected, 2 weeks either side</li>
      <li><i className="expected wide" />3 weeks either side</li>
      <li><i className="now" />Today</li>
    </ul>
  );
}
